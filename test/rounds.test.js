const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../code');

let id = 1;
function node(type, name, [x, y, width, height], children, extra) {
  const n = { id: String(id++), type, name, visible: true, parent: null, absoluteBoundingBox: { x, y, width, height }, getPluginData: () => '', ...extra };
  if (children) { n.children = children; children.forEach((c) => { c.parent = n; }); }
  return n;
}
const text = (name, characters, box) => node('TEXT', name, box, null, { characters });

test('version in the page name', () => {
  assert.equal(R.versionOf('Launch – V3'), 3);
  assert.equal(R.versionOf('Preview 2'), null);
  assert.equal(R.nextPageName('Launch – V3', []), 'Launch – V4');
  assert.equal(R.nextPageName('v9 landing', []), 'v10 landing');
  assert.equal(R.nextPageName('Landing', []), 'Landing v2');
  assert.equal(R.nextPageName('Landing v1', ['Landing v2']), 'Landing v2 (2)');
});

test('replies join the thread they belong to, oldest first', () => {
  const c = (id, parent_id, created_at, message) => ({ id, parent_id, created_at, message, user: { handle: 'Ana' }, client_meta: null, resolved_at: null });
  const threads = R.toThreads([c('3', '1', '2026-01-03', 'second'), c('2', '1', '2026-01-02', 'first'), c('1', '', '2026-01-01', 'Bigger title'), c('9', 'deleted', '2026-01-04', 'orphan')]);
  assert.equal(threads.length, 1);
  assert.deepEqual(threads[0].replies.map((r) => r.text), ['first', 'second']);
});

test('pin of a region is its centre', () => {
  assert.deepEqual(R.pinPoint({ node_offset: { x: 10, y: 20 }, region_width: 40, region_height: 10 }, { x: 100, y: 100 }), { x: 130, y: 125 });
  assert.equal(R.pinPoint({ x: 1, y: 2 }, { x: 0, y: 0 }), null);
});

const card = () => node('FRAME', 'Card', [0, 0, 600, 800], [
  node('RECTANGLE', 'Photo', [0, 0, 600, 300]),
  text('Title', 'Free shipping all week', [40, 340, 400, 40]),
  text('Legal', 'See the SLA for details', [40, 420, 400, 20]),
]);

test('a comment beside the text still finds it', () => {
  const at = (x, y, message) => R.layerAt(card(), { x, y }, R.cluesIn(message)).node.name;
  assert.equal(at(100, 350, 'Bigger'), 'Title');
  assert.equal(at(100, 390, 'Remove the SLA mention'), 'Legal');
  assert.equal(at(300, 100, 'Another picture'), 'Photo');
  assert.equal(at(560, 700, 'Too empty'), 'Card');
});

test('follows the same layer in the copy, and stops where the copy changed', () => {
  const a = card(), b = card();
  assert.equal(R.follow(a, b, [1]), b.children[1]);
  b.children.splice(0, 1);
  assert.equal(R.follow(a, b, [1]), b);
});

test('numbers are per piece and stay the same when new requests arrive', () => {
  const items = [{ pieceId: 'a', number: 0 }, { pieceId: 'b', number: 0 }, { pieceId: 'a', number: 0 }];
  R.numberItems(items);
  assert.deepEqual(items.map((i) => i.number), [1, 1, 2]);
  items.unshift({ pieceId: 'a', number: 0 });
  R.numberItems(items);
  assert.deepEqual(items.map((i) => i.number), [3, 1, 1, 2]);
});

test('only comments of the reviewed page are used', async () => {
  const piece = card(), other = card();
  const page = node('PAGE', 'v1', [0, 0, 0, 0], [piece]); node('PAGE', 'Archive', [0, 0, 0, 0], [other]);
  global.figma = { getNodeByIdAsync: async (key) => [piece, other].find((n) => n.id === key) || null };
  const thread = (node_id) => ({ text: 'Bigger', meta: { node_id, node_offset: { x: 100, y: 350 } } });
  const found = await R.locate([thread(piece.id), thread(other.id), thread('gone'), { text: 'x', meta: null }], page, R.piecesIn(page));
  assert.equal(found.length, 1);
  assert.equal(found[0].layer.node.name, 'Title');
  delete global.figma;
});

test('file key from a link, including branches', () => {
  assert.equal(R.fileKeyFrom('https://www.figma.com/design/AbC123/Launch?node-id=1-2'), 'AbC123');
  assert.equal(R.fileKeyFrom('https://www.figma.com/design/AbC123/branch/XyZ9/Launch'), 'XyZ9');
  assert.equal(R.fileKeyFrom('https://example.com'), null);
});
