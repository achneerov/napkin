#!/usr/bin/env node
// Minimal MCP Apps server over stdio. No dependencies, no network calls.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");

const DIR = process.env.NAPKIN_DIR || path.join(os.homedir(), "napkin");
const FILE = path.join(DIR, "diagram.json");
const VIEW = path.join(DIR, "view.json"); // where the viewer should look; absent means everything
const URI = "ui://napkin/viewer.html";
const MIME = "text/html;profile=mcp-app";
// Development aid, off unless set: lets the model see a picture of what the viewer drew.
const SNAPSHOTS = process.env.NAPKIN_SNAPSHOTS === "1";
const SHOT = path.join(DIR, "snapshot.png");
const SHOT_REV = path.join(DIR, "snapshot.rev");
const revOf = (diagram) => crypto.createHash("sha1").update(JSON.stringify(diagram)).digest("hex");

function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return { nodes: [], edges: [] };
    throw new Error(`Could not read ${FILE}: ${err.message}`);
  }
}

function save({ layout, nodes, edges, groups }) {
  const ids = new Set();
  for (const n of nodes) {
    if (typeof n.id !== "string" || typeof n.label !== "string") throw new Error("each node needs a text id and label");
    if (ids.has(n.id)) throw new Error(`duplicate node id: ${n.id}`);
    ids.add(n.id);
  }
  for (const e of edges)
    for (const id of [e.from, e.to]) if (!ids.has(id)) throw new Error(`edge uses unknown node: ${id}`);
  for (const g of groups || []) {
    for (const id of g.nodes || []) if (!ids.has(id)) throw new Error(`group uses unknown node: ${id}`);
    if (layout === "sequence" && !(g.first >= 0 && g.last >= g.first && g.last < edges.length))
      throw new Error("in a sequence diagram each group needs first and last message numbers, counting from 0");
  }
  const diagram = { layout, nodes, edges, groups };
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(diagram, null, 2));
  fs.renameSync(FILE + ".tmp", FILE); // never leaves a half-written diagram
  return diagram;
}

const text = { type: "string" };
const number = { type: "number" };
const SHAPES = ["box", "round", "pill", "ellipse", "circle", "diamond", "hexagon", "parallelogram", "cylinder", "document", "cloud", "note", "folder", "actor", "start", "end", "bar", "text"];
const ENDS = ["none", "arrow", "open", "triangle", "diamond", "filled-diamond", "circle", "cross", "one", "many", "zero-one", "zero-many", "one-many"];
const nodeList = {
  type: "array",
  items: {
    type: "object",
    properties: {
      id: text,
      label: { type: "string", description: "Use \\n for new lines. A line holding only --- starts a new compartment." },
      shape: { type: "string", enum: SHAPES },
      color: { type: "string", enum: ["red", "orange", "yellow", "green", "blue", "purple", "gray"] },
      x: number,
      y: number,
      w: number,
      h: number,
    },
    required: ["id", "label"],
  },
};
const edgeList = {
  type: "array",
  items: {
    type: "object",
    properties: {
      from: text,
      to: text,
      label: text,
      head: { type: "string", enum: ENDS, description: "Marker at the 'to' end. Default arrow." },
      tail: { type: "string", enum: ENDS, description: "Marker at the 'from' end. Default none." },
      dashed: { type: "boolean" },
      thick: { type: "boolean" },
      fromLabel: text,
      toLabel: text,
    },
    required: ["from", "to"],
  },
};
const groupList = {
  type: "array",
  description: "Labelled frames: containers, swimlanes, packages. Nest by listing a subset. In sequence diagrams use first/last message numbers instead of nodes.",
  items: { type: "object", properties: { label: text, nodes: { type: "array", items: text }, first: number, last: number }, required: ["label"] },
};
const layouts = { type: "string", enum: ["down", "right", "sequence"] };
const GUIDE = `Show a diagram, replacing the saved one. To change it, call get_diagram first, then send the whole updated diagram.
layout: down (default), right (mind maps, pipelines, timelines) or sequence (nodes are participants, edges are messages in order, dashed for replies).
Flowchart: diamond decisions, pill start/finish. State: start and end shapes, round states, bar for fork/join.
Class: label "Name\\n---\\nfields\\n---\\nmethods"; to the parent use head triangle (dashed to implement an interface); diamond or filled-diamond at the whole for aggregation or composition.
ER: label "Table\\n---\\ncolumns", head and tail one, many, zero-one, zero-many or one-many.
Use case: actor and ellipse with head none. Mind map or network: head none.
Venn, Gantt, quadrants or other free-form pictures: give EVERY node x and y (and w, h if needed); overlapping coloured circles are see-through.`;
const ui = { ui: { resourceUri: URI }, "ui/resourceUri": URI };
const tools = [
  {
    name: "draw_diagram",
    title: "Draw diagram",
    description: GUIDE,
    inputSchema: { type: "object", properties: { layout: layouts, nodes: nodeList, edges: edgeList, groups: groupList }, required: ["nodes"] },
    annotations: { title: "Draw diagram", readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    _meta: ui,
  },
  {
    name: "get_diagram",
    title: "Get diagram",
    description: "Read the saved diagram.",
    inputSchema: { type: "object", properties: {} },
    annotations: { title: "Get diagram", readOnlyHint: true, openWorldHint: false },
  },
];

tools.push({
  name: "zoom_view",
  title: "Zoom view",
  description: "Move the viewer. List node ids to zoom in on them, or none to show everything. zoom scales that: 2 is twice as close, 0.5 zooms out.",
  inputSchema: { type: "object", properties: { nodes: { type: "array", items: text }, zoom: number } },
  annotations: { title: "Zoom view", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  _meta: ui,
});

function zoomView({ nodes = [], zoom = 1 }) {
  const diagram = load();
  for (const id of nodes) if (!diagram.nodes.some((n) => n.id === id)) throw new Error(`no such node: ${id}`);
  if (!(zoom > 0)) throw new Error("zoom must be above 0");
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(VIEW, JSON.stringify({ nodes, zoom, at: Date.now() }));
  return diagram;
}

function focus() {
  try { return JSON.parse(fs.readFileSync(VIEW, "utf8")); } catch { return undefined; }
}

if (SNAPSHOTS)
  tools.push(
    {
      name: "view_diagram",
      title: "View diagram",
      description: "Get a picture of the diagram as the viewer drew it. Call after draw_diagram to check the layout.",
      inputSchema: { type: "object", properties: {} },
      annotations: { title: "View diagram", readOnlyHint: true, openWorldHint: false },
    },
    {
      name: "save_snapshot",
      title: "Save snapshot",
      description: "Used by the viewer to hand over its picture.",
      inputSchema: { type: "object", properties: { rev: { type: "string" }, png: { type: "string" } }, required: ["rev", "png"] },
      annotations: { title: "Save snapshot", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { visibility: ["app"] } },
    }
  );

function saveSnapshot({ rev, png }) {
  fs.writeFileSync(SHOT, Buffer.from(png, "base64"));
  fs.writeFileSync(SHOT_REV, rev);
  return { content: [] };
}

// The viewer draws after the tool call returns, so wait a little for its picture.
async function viewDiagram() {
  const rev = revOf({ ...load(), focus: focus() });
  for (let i = 0; i < 40; i++) {
    if (fs.existsSync(SHOT_REV) && fs.readFileSync(SHOT_REV, "utf8") === rev)
      return { content: [{ type: "image", mimeType: "image/png", data: fs.readFileSync(SHOT).toString("base64") }] };
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("No picture yet: no open viewer has drawn this diagram.");
}

function call(name, args = {}) {
  if (name === "draw_diagram") {
    const diagram = save({ layout: args.layout, nodes: args.nodes || [], edges: args.edges || [], groups: args.groups });
    fs.rmSync(VIEW, { force: true });
    return diagram;
  }
  if (name === "zoom_view") return zoomView(args);
  if (name === "get_diagram") return load();
  throw new Error(`unknown tool: ${name}`);
}

async function handle(method, params = {}) {
  if (method === "initialize")
    return {
      protocolVersion: params.protocolVersion || "2025-06-18",
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: "napkin", version: "0.3.0" },
    };
  if (method === "ping") return {};
  if (method === "tools/list") return { tools };
  if (method === "resources/list") return { resources: [{ uri: URI, name: "Napkin viewer", mimeType: MIME }] };
  if (method === "resources/read" && params.uri === URI)
    return { contents: [{ uri: URI, mimeType: MIME, text: fs.readFileSync(path.join(__dirname, "viewer.html"), "utf8") }] };
  if (method === "tools/call") {
    try {
      if (SNAPSHOTS && params.name === "view_diagram") return await viewDiagram();
      if (SNAPSHOTS && params.name === "save_snapshot") return saveSnapshot(params.arguments);
      const diagram = call(params.name, params.arguments);
      const state = { ...diagram, focus: focus() };
      if (SNAPSHOTS) state.snapshot = revOf(state);
      return { content: [{ type: "text", text: JSON.stringify(diagram) }], structuredContent: state };
    } catch (err) {
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
  }
}

const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  let req;
  try { req = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: "Parse error" } }); }
  if (req.id === undefined || !req.method) return; // notifications and replies need no answer
  const result = await handle(req.method, req.params);
  send(result ? { id: req.id, result } : { id: req.id, error: { code: -32601, message: "Method not found" } });
});
