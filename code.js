// Review Rounds: reads the comments on a page and builds the page for the next version,
// with a copy of every piece and a checklist of what was asked on each one.
// It only reads comments. It never replies, resolves or touches the reviewed page.
// Figma loads a single file and has no module system, so the exports at the bottom only exist for the tests.

const MARK = 'review-rounds';
const INK = '#1b1b1b', MUTED = '#6b6b6b', PAPER = '#ffffff', RULE = '#e4e4e4', OPEN = '#e8442e', DONE = '#1f7a4d';
const LIST_WIDTH = 440, GAP = 80;

// ---------- versions ----------

const VERSION = /(^|[^a-z0-9])(v\s?)(\d+)(?![a-z0-9])/i;

function versionOf(name) { const m = VERSION.exec(name); return m ? Number(m[3]) : null; }

function nextPageName(name, taken) {
  const next = versionOf(name) === null ? name + ' v2' : name.replace(VERSION, (_, before, v, n) => before + v + (Number(n) + 1));
  let candidate = next;
  for (let i = 2; taken.includes(candidate); i++) candidate = `${next} (${i})`;
  return candidate;
}

// ---------- comments ----------

// The API returns a flat list. Replies point to the comment that started the thread.
function toThreads(comments) {
  const byDate = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const threads = new Map();
  for (const c of byDate) {
    if (!c.parent_id) threads.set(c.id, { id: c.id, author: c.user.handle, text: c.message, meta: c.client_meta, resolved: Boolean(c.resolved_at), replies: [] });
  }
  for (const c of byDate) if (threads.has(c.parent_id)) threads.get(c.parent_id).replies.push({ author: c.user.handle, text: c.message });
  return [...threads.values()];
}

// A comment is pinned to a node plus an offset, and may cover a region. Returns the centre on the canvas.
function pinPoint(meta, box) {
  if (!meta || !meta.node_offset || !box) return null;
  return {
    x: box.x + meta.node_offset.x + (meta.region_width || 0) / 2,
    y: box.y + meta.node_offset.y + (meta.region_height || 0) / 2,
  };
}

// ---------- which layer is the comment about ----------

const STOP_WORDS = new Set('about above after again also because been before below could does from have here into just like make more most need only other over please should some such than that their them then there these they this those very what when where which will with would your change text button image para isso essa esse mais como trocar aqui muito'.split(' '));

// Words worth looking for in the artwork: acronyms and anything with four letters or more.
function cluesIn(text) {
  const words = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[A-Za-z0-9]+/g) || [];
  return new Set(words.filter((w) => /^[A-Z]{2,}$/.test(w) || (w.length > 3 && !STOP_WORDS.has(w.toLowerCase()))).map((w) => w.toLowerCase()));
}

function mentions(text, clues) {
  const words = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
  return words.some((w) => clues.has(w));
}

function distance(box, p) {
  return Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.width), Math.max(box.y - p.y, 0, p.y - box.y - box.height));
}

function layersOf(piece) {
  const out = [];
  (function walk(node, path) {
    if (node.visible === false || !node.absoluteBoundingBox) return;
    out.push({ node, path, box: node.absoluteBoundingBox });
    (node.children || []).forEach((child, i) => walk(child, path.concat(i)));
  })(piece, []);
  return out;
}

// People click near the thing, not always on it. The closest text wins, and a text that contains
// a word from the comment is allowed to be further away. Without text around, take the smallest layer under the pin.
function layerAt(piece, point, clues) {
  const [root, ...layers] = layersOf(piece);
  let best = null, bestScore = Infinity;
  for (const layer of layers) {
    if (layer.node.type !== 'TEXT') continue;
    const away = distance(layer.box, point) / root.box.width, match = mentions(layer.node.characters, clues);
    if (away > (match ? 0.15 : 0.03)) continue;
    const score = away - (match ? 0.2 : 0);
    if (score < bestScore) { best = layer; bestScore = score; }
  }
  if (best) return best;
  const area = (l) => l.box.width * l.box.height;
  const under = layers.filter((l) => distance(l.box, point) === 0 && area(l) < 0.6 * area(root)).sort((a, b) => area(a) - area(b));
  return under[0] || root;
}

// The copy has the same tree as the original, so the position in the tree finds the same layer.
// If someone edited the copy in the meantime, stop at the last layer that still matches.
function follow(original, copy, path) {
  let a = original, b = copy;
  for (const i of path) {
    const nextA = a.children && a.children[i], nextB = b.children && b.children[i];
    if (!nextA || !nextB || nextA.name !== nextB.name || nextA.type !== nextB.type) break;
    a = nextA; b = nextB;
  }
  return b;
}

function pageOf(node) { let n = node; while (n && n.type !== 'PAGE') n = n.parent; return n; }

function pieceAround(node, pieces) {
  for (let n = node; n; n = n.parent) if (pieces.includes(n)) return n;
  return null;
}

function piecesIn(page) {
  const out = [];
  (function walk(nodes) {
    for (const n of nodes) {
      if (n.visible === false || n.getPluginData(MARK)) continue;
      if (n.type === 'SECTION') walk(n.children);
      else if (['FRAME', 'COMPONENT', 'INSTANCE', 'GROUP'].includes(n.type)) out.push(n);
    }
  })(page.children);
  return out;
}

async function locate(threads, page, pieces) {
  const found = [];
  for (const thread of threads) {
    const node = thread.meta && thread.meta.node_id ? await figma.getNodeByIdAsync(thread.meta.node_id) : null;
    if (!node || pageOf(node) !== page) continue;
    const point = pinPoint(thread.meta, node.absoluteBoundingBox);
    const piece = pieceAround(node, pieces) || (point && pieces.find((p) => distance(p.absoluteBoundingBox, point) === 0)) || null;
    const layer = piece && point ? layerAt(piece, point, cluesIn(thread.text)) : null;
    found.push({ thread, piece, layer });
  }
  return found;
}

// ---------- drawing ----------

const REGULAR = { family: 'Inter', style: 'Regular' }, BOLD = { family: 'Inter', style: 'Semi Bold' };

function paint(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [{ type: 'SOLID', color: { r: (v >> 16) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 } }];
}

function label(characters, size, font, color) {
  const t = figma.createText();
  t.fontName = font; t.fontSize = size; t.characters = characters; t.fills = paint(color);
  return t;
}

function stack(direction, name, gap) {
  const f = figma.createFrame();
  f.name = name; f.layoutMode = direction; f.itemSpacing = gap; f.fills = [];
  f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'AUTO';
  return f;
}

function fillWidth(node) { node.layoutSizingHorizontal = 'FILL'; if (node.type === 'TEXT') node.textAutoResize = 'HEIGHT'; return node; }

function badge(item) {
  const b = stack('HORIZONTAL', 'Number', 0);
  b.primaryAxisSizingMode = 'FIXED'; b.counterAxisSizingMode = 'FIXED'; b.resize(24, 24);
  b.primaryAxisAlignItems = 'CENTER'; b.counterAxisAlignItems = 'CENTER';
  b.cornerRadius = 12; b.fills = paint(item.done ? DONE : OPEN);
  b.appendChild(label(item.done ? '✓' : String(item.number), 12, BOLD, PAPER));
  return b;
}

function drawChecklist(title, items) {
  const list = stack('VERTICAL', 'Checklist', 0);
  list.counterAxisSizingMode = 'FIXED'; list.resize(LIST_WIDTH, 100); list.primaryAxisSizingMode = 'AUTO';
  list.fills = paint(PAPER); list.strokes = paint(RULE); list.setPluginData(MARK, 'list');
  const head = stack('HORIZONTAL', 'Title', 12);
  head.paddingLeft = head.paddingRight = 20; head.paddingTop = head.paddingBottom = 16;
  list.appendChild(head); fillWidth(head);
  const name = label(title, 15, BOLD, INK);
  head.appendChild(name); fillWidth(name);
  head.appendChild(label(`${items.filter((i) => i.done).length}/${items.length}`, 15, REGULAR, MUTED));
  for (const item of items) {
    const row = stack('HORIZONTAL', `Request ${item.number}`, 12);
    row.paddingLeft = row.paddingRight = 20; row.paddingTop = row.paddingBottom = 14;
    row.strokes = paint(RULE); row.strokeTopWeight = 1; row.strokeBottomWeight = row.strokeLeftWeight = row.strokeRightWeight = 0;
    if (item.done) row.opacity = 0.5;
    row.appendChild(badge(item));
    const body = stack('VERTICAL', 'Text', 4);
    row.appendChild(body); list.appendChild(row); fillWidth(row); fillWidth(body);
    const lines = [label(item.text, 14, REGULAR, INK)].concat(item.replies.map((r) => label(`${r.author}: ${r.text}`, 12, REGULAR, MUTED)));
    lines.push(label(item.layer ? `${item.author}, on "${item.layer}"` : item.author, 12, REGULAR, MUTED));
    for (const line of lines) { body.appendChild(line); fillWidth(line); }
  }
  return list;
}

async function draw(page, round) {
  await Promise.all([figma.loadFontAsync(REGULAR), figma.loadFontAsync(BOLD)]);
  const kept = new Map();
  for (const n of page.findAll((x) => x.getPluginData(MARK) !== '')) {
    if (n.getPluginData(MARK) === 'list') kept.set(n.getPluginData('piece'), { x: n.x, y: n.y });   // people move the lists around
    n.remove();
  }
  for (const piece of round.pieces.concat({ id: '', name: 'General requests' })) {
    const items = round.items.filter((i) => i.pieceId === piece.id);
    if (!items.length) continue;
    const list = drawChecklist(piece.name, items);
    page.appendChild(list); list.setPluginData('piece', piece.id);
    const node = piece.id ? await figma.getNodeByIdAsync(piece.id) : null;
    const box = node && node.absoluteBoundingBox;
    Object.assign(list, kept.get(piece.id) || (box ? { x: box.x + box.width + GAP / 2, y: box.y } : { x: -LIST_WIDTH - GAP, y: 0 }));
  }
  const used = new Map();
  for (const item of round.items) {
    const node = item.layerId ? await figma.getNodeByIdAsync(item.layerId) : null;
    if (!node || !node.absoluteBoundingBox) continue;
    const shift = used.get(item.layerId) || 0;                 // several requests on one layer sit side by side
    used.set(item.layerId, shift + 1);
    const pin = badge(item);
    page.appendChild(pin);
    pin.name = `Pin ${item.number}`; pin.locked = true; pin.setPluginData(MARK, 'pin');
    pin.x = node.absoluteBoundingBox.x - 12 + shift * 26; pin.y = node.absoluteBoundingBox.y - 12;
  }
}

// ---------- rounds ----------

function readRound(page) {
  try {
    const round = JSON.parse(page.getPluginData('round') || 'null');
    return round && round.pageId === page.id ? round : null;     // a duplicated page carries the data of the original
  } catch (e) { return null; }
}
function saveRound(page, round) { page.setPluginData('round', JSON.stringify(round)); }

function toItem({ thread, piece, layer }, round) {
  const copied = piece && round.pieces.find((p) => p.from === piece.id);
  return { id: thread.id, author: thread.author, text: thread.text, replies: thread.replies, done: false, number: 0,
    pieceId: copied ? copied.id : '', layer: layer ? layer.node.name : '', layerId: null };
}

// Every piece has its own count. Numbers never change once given: people say "number 3" out loud.
function numberItems(items) {
  const last = {};
  for (const i of items) last[i.pieceId] = Math.max(last[i.pieceId] || 0, i.number);
  for (const i of items) if (!i.number) i.number = last[i.pieceId] += 1;
}

async function addRequests(round, located) {
  for (const entry of located) {
    const known = round.items.find((i) => i.id === entry.thread.id);
    if (known) { known.replies = entry.thread.replies; continue; }
    const item = toItem(entry, round);
    const copy = item.pieceId ? await figma.getNodeByIdAsync(item.pieceId) : null;
    if (copy && entry.layer) item.layerId = follow(entry.piece, copy, entry.layer.path).id;
    round.items.push(item);
  }
  numberItems(round.items);
}

async function startRound(source, threads) {
  const pieces = piecesIn(source);
  if (!pieces.length) throw new Error('There are no frames on this page.');
  const located = await locate(threads, source, pieces);
  if (!located.length) throw new Error('There are no open comments pinned to this page.');
  const pages = figma.root.children;
  const page = figma.createPage();
  try {
    page.name = nextPageName(source.name, pages.map((p) => p.name));
    figma.root.insertChild(figma.root.children.indexOf(source) + 1, page);
    const round = { pageId: page.id, sourceId: source.id, pieces: [], items: [] };
    let x = 0;
    for (const piece of pieces) {
      const copy = piece.clone();
      page.appendChild(copy);
      copy.x = x; copy.y = 0;
      x += copy.width + GAP + (located.some((l) => l.piece === piece) ? LIST_WIDTH + GAP : 0);
      round.pieces.push({ from: piece.id, id: copy.id, name: piece.name });
    }
    await addRequests(round, located);
    await draw(page, round);
    saveRound(page, round);
    return page;
  } catch (error) {
    page.remove();
    throw error;
  }
}

async function refreshRound(page, threads) {
  const round = readRound(page), source = await figma.getNodeByIdAsync(round.sourceId);
  if (!source) throw new Error('The page this round came from was deleted.');
  await source.loadAsync();
  const before = round.items.length;
  await addRequests(round, await locate(threads, source, piecesIn(source)));
  await draw(page, round);
  saveRound(page, round);
  return round.items.length - before;
}

// ---------- plugin ----------

async function fetchComments(token, fileKey) {
  let response;
  try { response = await fetch(`https://api.figma.com/v1/files/${fileKey}/comments`, { headers: { 'X-Figma-Token': token } }); }
  catch (e) { throw new Error('Could not reach Figma. Check your connection and try again.'); }
  if (response.status === 403 || response.status === 401) throw new Error('Figma refused the token. It may have expired, or it lacks the file_comments:read scope.');
  if (response.status === 404) throw new Error('The token cannot see this file. Check the link and which account created the token.');
  if (response.status === 429) throw new Error('Figma asked for a pause. Try again in a minute.');
  if (!response.ok) throw new Error(`Figma answered with error ${response.status}.`);
  return (await response.json()).comments;
}

function fileKeyFrom(link) {
  const m = /figma\.com\/(?:design|file|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/.exec(link || '');
  return m ? m[2] || m[1] : null;
}

// Public plugins do not receive figma.fileKey, so the link is asked once per file and kept on this computer.
async function connection() {
  const links = (await figma.clientStorage.getAsync('files')) || {};
  return { token: await figma.clientStorage.getAsync('token'), fileKey: figma.fileKey || links[figma.root.name] || null };
}

async function showState() {
  const { token, fileKey } = await connection(), round = readRound(figma.currentPage);
  figma.ui.postMessage({ type: 'state', page: figma.currentPage.name, needsToken: !token, needsLink: !fileKey, next: nextPageName(figma.currentPage.name, []), round });
}

async function openThreads() {
  const { token, fileKey } = await connection();
  return toThreads(await fetchComments(token, fileKey)).filter((t) => !t.resolved);
}

const actions = {
  async connect({ token, link }) {
    if (token) await figma.clientStorage.setAsync('token', token.trim());
    if (!link) return;
    const key = fileKeyFrom(link);
    if (!key) throw new Error('That does not look like a Figma file link.');
    await figma.clientStorage.setAsync('files', Object.assign((await figma.clientStorage.getAsync('files')) || {}, { [figma.root.name]: key }));
  },
  async disconnect() { await figma.clientStorage.deleteAsync('token'); },
  async start() {
    const page = await startRound(figma.currentPage, await openThreads());
    await figma.setCurrentPageAsync(page);
    figma.viewport.scrollAndZoomIntoView(page.children);
  },
  async refresh() {
    const added = await refreshRound(figma.currentPage, await openThreads());
    figma.notify(added ? `${added} new ${added === 1 ? 'request' : 'requests'}` : 'No new comments');
  },
  async toggle({ id }) {
    const round = readRound(figma.currentPage), item = round.items.find((i) => i.id === id);
    item.done = !item.done;
    await draw(figma.currentPage, round);
    saveRound(figma.currentPage, round);
    figma.commitUndo();
  },
  async focus({ id }) {
    const item = readRound(figma.currentPage).items.find((i) => i.id === id);
    const node = await figma.getNodeByIdAsync(item.layerId || item.pieceId);
    if (node) { figma.currentPage.selection = [node]; figma.viewport.scrollAndZoomIntoView([node]); }
  },
  async ready() {},
};

if (typeof figma !== 'undefined' && figma.showUI) {
  figma.showUI(__html__, { width: 380, height: 560, themeColors: true });
  let queue = Promise.resolve();                               // two quick clicks must not draw at the same time
  figma.ui.onmessage = (message) => {
    queue = queue.then(() => actions[message.type](message))
      .catch((error) => figma.ui.postMessage({ type: 'error', message: error.message }))
      .then(showState);
  };
  figma.on('currentpagechange', showState);
}

if (typeof module !== 'undefined') module.exports = { versionOf, nextPageName, toThreads, pinPoint, cluesIn, layerAt, follow, fileKeyFrom, numberItems, locate, piecesIn };
