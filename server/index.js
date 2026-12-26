#!/usr/bin/env node
'use strict';
// Napkin: a local MCP server (stdio, newline-delimited JSON-RPC). No dependencies, no network.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const readline = require('readline');

const DIR = process.env.NAPKIN_DIR || path.join(os.homedir(), 'napkin');
const FILE = path.join(DIR, 'diagram.json');
const SNAP = path.join(DIR, 'snapshot.png');
const SNAP_REV = path.join(DIR, 'snapshot.rev');
const SNAPSHOTS = ['1', 'true'].includes(String(process.env.NAPKIN_SNAPSHOTS).toLowerCase());
const URI = 'ui://napkin/viewer.html';
const MIME = 'text/html;profile=mcp-app';

const LAYOUTS = ['down', 'right', 'sequence', 'free'];
const SHAPES = ['box', 'pill', 'diamond', 'ellipse', 'circle', 'cylinder', 'actor', 'note', 'cloud', 'hexagon', 'parallelogram', 'class', 'dot', 'ring', 'text'];
const COLORS = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple'];
const STYLES = ['solid', 'dashed', 'thick'];
const ENDS = ['none', 'arrow', 'triangle', 'diamond', 'diamond-filled', 'circle', 'cross', 'one', 'many'];

// ---------- diagram model ----------

const fail = (msg) => { throw new Error(msg); };

function oneOf(value, allowed, what) {
  if (value !== undefined && !allowed.includes(value)) fail(`${what}: "${value}" is not one of ${allowed.join(', ')}`);
}

// Returns a clean copy of the diagram, or throws with a message the model can act on.
function validate(d) {
  const list = (v, what) => (v === undefined ? [] : Array.isArray(v) ? v : fail(`${what} must be an array`));
  const obj = (v, what) => (v && typeof v === 'object' && !Array.isArray(v) ? v : fail(`${what} must be an object`));
  const str = (v, what) => (v === undefined || typeof v === 'string' ? v : fail(`${what} must be a string`));
  const id = (v, what) => (typeof v === 'string' && v ? v : fail(`${what} needs a non-empty string id`));
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

  oneOf(d.layout, LAYOUTS, 'layout');
  const out = { layout: d.layout || 'down' };
  if (str(d.title, 'title')) out.title = d.title;

  const ids = new Map();
  const claim = (key, kind) => {
    if (ids.has(key)) fail(`duplicate id "${key}" (ids are shared by nodes and groups)`);
    ids.set(key, kind);
  };

  out.groups = list(d.groups, 'groups').map((g, i) => {
    obj(g, `groups[${i}]`);
    claim(id(g.id, `groups[${i}]`), 'group');
    str(g.label, `group "${g.id}" label`);
    oneOf(g.color, COLORS, `group "${g.id}" color`);
    return pick(g, ['id', 'label', 'color', 'group']);
  });

  out.nodes = list(d.nodes, 'nodes').map((n, i) => {
    obj(n, `nodes[${i}]`);
    claim(id(n.id, `nodes[${i}]`), 'node');
    str(n.label, `node "${n.id}" label`);
    oneOf(n.shape, SHAPES, `node "${n.id}" shape`);
    oneOf(n.color, COLORS, `node "${n.id}" color`);
    for (const k of ['x', 'y', 'w', 'h']) {
      if (n[k] !== undefined && !Number.isFinite(n[k])) fail(`node "${n.id}" ${k} must be a number`);
    }
    if (out.layout === 'free' && (n.x === undefined || n.y === undefined)) fail(`node "${n.id}" needs x and y in a free layout`);
    return pick(n, ['id', 'label', 'shape', 'color', 'group', 'x', 'y', 'w', 'h']);
  });

  const parent = new Map(out.groups.map((g) => [g.id, g.group]));
  for (const item of [...out.groups, ...out.nodes]) {
    if (item.group !== undefined && ids.get(item.group) !== 'group') fail(`"${item.id}" is in unknown group "${item.group}"`);
  }
  for (const g of out.groups) {
    const seen = new Set();
    for (let at = g.id; at !== undefined; at = parent.get(at)) {
      if (seen.has(at)) fail(`group "${g.id}" is nested inside itself`);
      seen.add(at);
    }
  }

  out.edges = list(d.edges, 'edges').map((e, i) => {
    obj(e, `edges[${i}]`);
    for (const end of ['from', 'to']) {
      if (!ids.has(e[end])) fail(`edges[${i}].${end}: unknown id "${e[end]}"`);
    }
    str(e.label, `edges[${i}] label`);
    oneOf(e.style, STYLES, `edges[${i}] style`);
    oneOf(e.head, ENDS, `edges[${i}] head`);
    oneOf(e.tail, ENDS, `edges[${i}] tail`);
    const edge = pick(e, ['from', 'to', 'label', 'style', 'head', 'tail']);
    if (e.dashed && !edge.style) edge.style = 'dashed';
    return edge;
  });
  return out;
}

function load() {
  let text;
  try {
    text = fs.readFileSync(FILE, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return validate({});
    throw err;
  }
  try {
    return validate(JSON.parse(text));
  } catch (err) {
    return fail(`the saved diagram ${FILE} is unreadable (${err.message}). draw_diagram will replace it.`);
  }
}

function writeAtomic(file, data) {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

const revOf = (d) => crypto.createHash('sha1').update(JSON.stringify(d)).digest('hex');

function save(input) {
  const d = validate(input);
  writeAtomic(FILE, JSON.stringify(d, null, 2));
  return d;
}

const edgeKey = (e) => `${e.from}\u0000${e.to}`;

function edit(args) {
  const d = load();
  const remove = new Set(args.remove || []);
  const known = new Set([...d.nodes, ...d.groups].map((x) => x.id));
  for (const id of remove) if (!known.has(id)) fail(`remove: unknown id "${id}"`);

  const merge = (current, changes, key, what) => {
    const out = current.slice();
    for (const c of changes || []) {
      const i = out.findIndex((x) => key(x) === key(c));
      if (i < 0) out.push(c);
      else out[i] = { ...out[i], ...c };
    }
    if (changes !== undefined && !Array.isArray(changes)) fail(`${what} must be an array`);
    return out;
  };

  // Removing a group keeps its members and lifts them into the group above.
  const groupParent = new Map(d.groups.map((g) => [g.id, g.group]));
  const lift = (x) => {
    let g = x.group;
    while (g !== undefined && remove.has(g)) g = groupParent.get(g);
    const { group, ...rest } = x;
    return g === undefined ? rest : { ...rest, group: g };
  };
  d.nodes = d.nodes.filter((n) => !remove.has(n.id)).map(lift);
  d.groups = d.groups.filter((g) => !remove.has(g.id)).map(lift);
  d.edges = d.edges.filter((e) => !remove.has(e.from) && !remove.has(e.to));

  for (const r of args.removeEdges || []) {
    const before = d.edges.length;
    d.edges = d.edges.filter((e) => edgeKey(e) !== edgeKey(r));
    if (d.edges.length === before) fail(`removeEdges: there is no edge ${r.from} -> ${r.to}`);
  }

  return save({
    title: args.title !== undefined ? args.title : d.title,
    layout: args.layout || d.layout,
    groups: merge(d.groups, args.groups, (x) => x.id, 'groups'),
    nodes: merge(d.nodes, args.nodes, (x) => x.id, 'nodes'),
    edges: merge(d.edges, args.edges, edgeKey, 'edges'),
  });
}

// ---------- tools ----------

const str = { type: 'string' };
const items = (properties, required) => ({ type: 'array', items: { type: 'object', properties, required } });
const nodeSchema = items({
  id: str,
  label: { type: 'string', description: 'Use \\n for more lines. In a class shape, a line "---" starts a new compartment.' },
  shape: { type: 'string', enum: SHAPES },
  color: { type: 'string', enum: COLORS },
  group: { type: 'string', description: 'id of the group this belongs to' },
  x: { type: 'number', description: 'free layout only: left' },
  y: { type: 'number', description: 'free layout only: top' },
  w: { type: 'number', description: 'free layout only: width' },
  h: { type: 'number', description: 'free layout only: height' },
}, ['id']);
const edgeSchema = items({
  from: str,
  to: str,
  label: str,
  style: { type: 'string', enum: STYLES },
  head: { type: 'string', enum: ENDS, description: 'end at "to" (default arrow). triangle = inheritance, one/many = ER' },
  tail: { type: 'string', enum: ENDS, description: 'end at "from" (default none). diamond-filled = composition' },
}, ['from', 'to']);
const groupSchema = items({ id: str, label: str, color: { type: 'string', enum: COLORS }, group: { type: 'string', description: 'parent group id' } }, ['id']);
const diagramProps = {
  title: str,
  layout: { type: 'string', enum: LAYOUTS, description: 'down/right: automatic. sequence: nodes are participants, edges are messages in order. free: you give x and y (Venn, quadrants, Gantt).' },
  nodes: nodeSchema,
  edges: edgeSchema,
  groups: groupSchema,
};

const ui = { ui: { resourceUri: URI }, 'ui/resourceUri': URI };
const appOnly = { ui: { visibility: ['app'] } };
const schema = (properties, required = []) => ({ type: 'object', properties, required });

const TOOLS = [
  {
    name: 'draw_diagram',
    description: 'Draw a new diagram and show it, replacing the current one. Layout is automatic unless layout is "free".',
    inputSchema: schema(diagramProps, ['nodes']),
    _meta: ui,
    run: (a) => shown(save(a), 'Drawn'),
  },
  {
    name: 'edit_diagram',
    description: 'Change the current diagram and show it. Nodes and groups are added or updated by id, edges by from+to; only the fields you give change.',
    inputSchema: schema({ ...diagramProps, remove: { type: 'array', items: str, description: 'node or group ids to remove' }, removeEdges: items({ from: str, to: str }, ['from', 'to']) }),
    _meta: ui,
    run: (a) => shown(edit(a), 'Updated'),
  },
  {
    name: 'get_diagram',
    description: 'Read the current diagram. Do this before editing one you have not just drawn.',
    inputSchema: schema({}),
    annotations: { readOnlyHint: true },
    run: () => ({ content: [text(JSON.stringify(load()))] }),
  },
  {
    name: 'zoom_view',
    description: 'Show the diagram zoomed to some nodes or groups. Give no ids to see everything.',
    inputSchema: schema({ ids: { type: 'array', items: str } }),
    annotations: { readOnlyHint: true },
    _meta: ui,
    run: (a) => {
      const d = load();
      const focus = a.ids || [];
      const known = new Set([...d.nodes, ...d.groups].map((x) => x.id));
      for (const id of focus) if (!known.has(id)) fail(`unknown id "${id}"`);
      return shown(d, focus.length ? `Zoomed to ${focus.join(', ')}` : 'Showing everything', focus);
    },
  },
  {
    name: 'get_state',
    description: 'Used by the viewer to stay current.',
    inputSchema: schema({ rev: str }),
    _meta: appOnly,
    run: (a) => {
      const d = load();
      const rev = revOf(d);
      return { content: [text(rev)], structuredContent: rev === a.rev ? { rev } : { rev, diagram: d, snapshots: SNAPSHOTS } };
    },
  },
];

if (SNAPSHOTS) {
  TOOLS.push(
    {
      name: 'view_diagram',
      description: 'See a picture of the diagram as the viewer drew it (development aid).',
      inputSchema: schema({}),
      annotations: { readOnlyHint: true },
      run: () => {
        const rev = revOf(load());
        if (!fs.existsSync(SNAP) || !fs.existsSync(SNAP_REV) || fs.readFileSync(SNAP_REV, 'utf8') !== rev) {
          fail('there is no picture of the current diagram yet. It is saved once the viewer has drawn it; try again shortly.');
        }
        return { content: [{ type: 'image', mimeType: 'image/png', data: fs.readFileSync(SNAP).toString('base64') }] };
      },
    },
    {
      name: 'save_snapshot',
      description: 'Used by the viewer to store a picture of the drawing.',
      inputSchema: schema({ png: str, rev: str }, ['png', 'rev']),
      _meta: appOnly,
      run: (a) => {
        writeAtomic(SNAP, Buffer.from(a.png, 'base64'));
        writeAtomic(SNAP_REV, a.rev);
        return { content: [text('saved')] };
      },
    },
  );
}

function text(t) {
  return { type: 'text', text: t };
}

function shown(d, verb, focus = []) {
  return {
    content: [text(`${verb}: ${d.nodes.length} nodes, ${d.edges.length} edges, ${d.groups.length} groups.`)],
    structuredContent: { diagram: d, rev: revOf(d), focus, snapshots: SNAPSHOTS },
  };
}

// ---------- protocol ----------

const METHODS = {
  initialize: (p) => ({
    protocolVersion: p.protocolVersion || '2025-06-18',
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: 'napkin', version: '0.1.0' },
  }),
  ping: () => ({}),
  'tools/list': () => ({ tools: TOOLS.map(({ run, ...t }) => t) }),
  'tools/call': (p) => {
    const tool = TOOLS.find((t) => t.name === p.name);
    if (!tool) return { content: [text(`unknown tool "${p.name}"`)], isError: true };
    try {
      return tool.run(p.arguments || {});
    } catch (err) {
      return { content: [text(`Error: ${err.message}. The saved diagram was not changed.`)], isError: true };
    }
  },
  'resources/list': () => ({ resources: [{ uri: URI, name: 'Napkin viewer', mimeType: MIME }] }),
  'resources/templates/list': () => ({ resourceTemplates: [] }),
  'resources/read': (p) => {
    if (p.uri !== URI) fail(`unknown resource ${p.uri}`);
    return { contents: [{ uri: URI, mimeType: MIME, text: fs.readFileSync(path.join(__dirname, 'viewer.html'), 'utf8'), _meta: { ui: { prefersBorder: true } } }] };
  },
};

const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'parse error' } });
  }
  if (msg.id === undefined || !msg.method) return; // notifications and responses need no reply
  const handler = METHODS[msg.method];
  if (!handler) return send({ id: msg.id, error: { code: -32601, message: `unknown method ${msg.method}` } });
  try {
    send({ id: msg.id, result: handler(msg.params || {}) });
  } catch (err) {
    send({ id: msg.id, error: { code: -32603, message: err.message } });
  }
});
