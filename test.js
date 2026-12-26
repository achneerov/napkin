'use strict';
// Drives the server over stdio, the way Claude does. Run: node test.js
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'napkin-'));
const run = (...calls) => spawnSync(process.execPath, [path.join(__dirname, 'server/index.js')], {
  env: { ...process.env, NAPKIN_DIR: dir, NAPKIN_SNAPSHOTS: '' },
  input: calls.map(([name, args], id) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })).join('\n') + '\n',
  encoding: 'utf8',
}).stdout.trim().split('\n').map((l) => JSON.parse(l).result);
const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'diagram.json'), 'utf8'));

run(['draw_diagram', { nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', dashed: true }] }]);
assert.strictEqual(saved().edges[0].style, 'dashed');

run(['edit_diagram', { nodes: [{ id: 'db', shape: 'cylinder' }, { id: 'a', color: 'blue' }], edges: [{ from: 'b', to: 'db' }] }]);
assert.deepStrictEqual(saved().nodes.map((n) => n.id), ['a', 'b', 'db']);
assert.strictEqual(saved().nodes[0].color, 'blue');

const before = JSON.stringify(saved());
for (const bad of [
  ['draw_diagram', { nodes: [{ id: 'x' }], edges: [{ from: 'x', to: 'nope' }] }],
  ['draw_diagram', { nodes: [{ id: 'x' }, { id: 'x' }] }],
  ['edit_diagram', { remove: ['nope'] }],
  ['edit_diagram', { groups: [{ id: 'g', group: 'g' }] }],
  ['zoom_view', { ids: ['nope'] }],
]) {
  assert.ok(run(bad)[0].isError, JSON.stringify(bad));
  assert.strictEqual(JSON.stringify(saved()), before);
}

run(['edit_diagram', { remove: ['b'] }]);
assert.strictEqual(saved().edges.length, 0);
assert.deepStrictEqual(run(['zoom_view', { ids: ['db'] }])[0].structuredContent.focus, ['db']);

fs.rmSync(dir, { recursive: true });
console.log('ok');
