#!/usr/bin/env node
// Minimal MCP server over stdio. No dependencies, no network calls.
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const W = 180, H = 56, GAP_X = 40, GAP_Y = 80, PAD = 20;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const tool = {
  name: "draw_diagram",
  title: "Draw diagram",
  description: "Draw a top-down box-and-arrow diagram and save it as a new SVG file in the current folder.",
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: "object",
    properties: {
      nodes: { type: "array", items: { type: "string" }, description: "Box labels, each unique." },
      edges: {
        type: "array",
        description: "Arrows between labels.",
        items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } }, required: ["from", "to"] },
      },
    },
    required: ["nodes"],
  },
};

function render(nodes, edges = []) {
  if (!Array.isArray(nodes) || !nodes.length) throw new Error("nodes must be a non-empty list");
  if (new Set(nodes).size !== nodes.length) throw new Error("node labels must be unique");
  for (const e of edges)
    for (const n of [e.from, e.to]) if (!nodes.includes(n)) throw new Error(`edge uses unknown node: ${n}`);

  // Each box sits one row below its deepest parent. The pass limit stops cycles from looping.
  const level = new Map(nodes.map((n) => [n, 0]));
  for (let pass = 1; pass < nodes.length; pass++)
    for (const e of edges)
      level.set(e.to, Math.min(nodes.length - 1, Math.max(level.get(e.to), level.get(e.from) + 1)));

  const rows = [];
  for (const n of nodes) (rows[level.get(n)] ||= []).push(n);
  const used = rows.filter(Boolean);
  const width = Math.max(...used.map((r) => r.length)) * (W + GAP_X) - GAP_X + PAD * 2;
  const height = used.length * (H + GAP_Y) - GAP_Y + PAD * 2;

  const pos = new Map();
  used.forEach((row, y) => {
    const left = (width - (row.length * (W + GAP_X) - GAP_X)) / 2;
    row.forEach((n, x) => pos.set(n, { x: left + x * (W + GAP_X), y: PAD + y * (H + GAP_Y) }));
  });

  const lines = edges.map(({ from, to }) => {
    const a = pos.get(from), b = pos.get(to);
    const down = b.y >= a.y;
    return `<line x1="${a.x + W / 2}" y1="${a.y + (down ? H : 0)}" x2="${b.x + W / 2}" y2="${b.y + (down ? 0 : H)}" stroke="#333" marker-end="url(#a)"/>`;
  });
  const boxes = nodes.map((n) => {
    const p = pos.get(n);
    return `<rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="6" fill="#fff" stroke="#333"/><text x="${p.x + W / 2}" y="${p.y + H / 2 + 5}" text-anchor="middle">${esc(n)}</text>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif" font-size="14">
<rect width="100%" height="100%" fill="#fff"/>
<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="#333"/></marker></defs>
${[...lines, ...boxes].join("\n")}
</svg>
`;
}

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: "Parse error" } }); }
  const { id, method, params } = req;
  if (id === undefined) return; // notifications need no reply

  if (method === "initialize")
    return send({ id, result: { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "napkin", version: "0.1.0" } } });
  if (method === "ping") return send({ id, result: {} });
  if (method === "tools/list") return send({ id, result: { tools: [tool] } });
  if (method === "tools/call" && params?.name === tool.name) {
    try {
      const svg = render(params.arguments?.nodes, params.arguments?.edges);
      const file = path.resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd(), `napkin-${Date.now()}.svg`);
      fs.writeFileSync(file, svg, { flag: "wx" });
      return send({ id, result: { content: [{ type: "text", text: `Saved ${file}` }] } });
    } catch (err) {
      return send({ id, result: { content: [{ type: "text", text: err.message }], isError: true } });
    }
  }
  send({ id, error: { code: -32601, message: "Method not found" } });
});
