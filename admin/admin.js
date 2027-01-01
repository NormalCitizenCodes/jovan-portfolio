// Gallery admin: edits photos.json and the image files, then saves them to GitHub as one change.
// The site rebuilds itself from there. There is no server: the key stays in this browser and goes only to GitHub.
import { file, layOut, makeShot } from '../photography/collage.js';

const REPO = 'NormalCitizenCodes/jovan-portfolio';
const BRANCH = 'main';
const DIR = 'photography/';
const SIZES = { s: 640, m: 1200 }; // the large copy is 2400 on its long side, or 1600 wide for tall photos

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const copy = x => structuredClone(x);
const allPhotos = d => d.categories.flatMap(c => c.photos);

let key = localStorage.getItem('gallery-key') || sessionStorage.getItem('gallery-key') || '';
let head = '';            // the GitHub version this page started from
let base, data;           // the published list, and the one being edited
let undo = [];
const fresh = new Map();  // new photos not published yet: id -> { s, m, l } files and their preview addresses
let chosen = null;        // what the panel is editing: { photo } or { set }
let busy = false;

/* ---------- GitHub ---------- */
async function api(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
  } catch { throw new Error('Couldn’t reach GitHub. Check your internet and try again.'); }
  if (r.ok) return r.json();
  if (r.status === 401) throw Object.assign(new Error('GitHub didn’t accept that key. It may be mistyped or expired.'), { key: true });
  if (r.status === 429 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new Error('GitHub is asking to slow down. Try again in a few minutes.');
  if (r.status === 403 || r.status === 404) throw new Error('That key isn’t allowed to change jovan-portfolio. Check that it has this repository and Contents set to read and write.');
  throw new Error(`GitHub couldn’t do that (${r.status}). Nothing on your site changed.`);
}
const latest = async () => (await api(`git/ref/heads/${BRANCH}`)).object.sha;
async function listAt(sha) {
  const { content } = await api(`contents/${DIR}photos.json?ref=${sha}`);
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g, '')), c => c.charCodeAt(0))));
}
const base64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = no;
  r.readAsDataURL(blob);
});

async function publish() {
  const mine = copy(data);
  const now = await latest();
  if (now !== head && JSON.stringify(await listAt(now)) !== JSON.stringify(base)) {
    throw new Error('The gallery was changed somewhere else since you opened this page. Reload to get the newest version, then make your changes again.');
  }
  const used = new Set(allPhotos(mine).map(p => p.id));
  const add = allPhotos(mine).filter(p => fresh.has(p.id));
  const tree = [];
  let n = 0;
  for (const p of add) {
    say(`Uploading photo ${++n} of ${add.length}…`);
    for (const size of ['s', 'm', 'l']) {
      const { sha } = await api('git/blobs', 'POST', { content: await base64(fresh.get(p.id)[size].blob), encoding: 'base64' });
      tree.push({ path: DIR + file(p, size), mode: '100644', type: 'blob', sha });
    }
  }
  say('Saving…');
  for (const p of allPhotos(base)) if (!used.has(p.id)) for (const size of ['s', 'm', 'l']) tree.push({ path: DIR + file(p, size), mode: '100644', type: 'blob', sha: null });
  tree.push({ path: DIR + 'photos.json', mode: '100644', type: 'blob', content: JSON.stringify(mine, null, 1) });
  const parent = await api(`git/commits/${now}`);
  const made = await api('git/trees', 'POST', { base_tree: parent.tree.sha, tree });
  const commit = await api('git/commits', 'POST', { message: `Update gallery: ${changes()}`, tree: made.sha, parents: [now] });
  await api(`git/refs/heads/${BRANCH}`, 'PATCH', { sha: commit.sha });
  head = commit.sha;
  base = mine;
  undo = [];
}

// GitHub takes a minute or so to rebuild the site; watch for the new list to appear
async function watchLive() {
  const want = JSON.stringify(base);
  for (let i = 0; i < 40 && want === JSON.stringify(base); i++) {
    await new Promise(r => setTimeout(r, 8000));
    try {
      if (JSON.stringify(await (await fetch(`../photography/photos.json?${Date.now()}`, { cache: 'no-store' })).json()) !== want) continue;
      if (!changes()) say('Your changes are live.');
      return;
    } catch { /* try again */ }
  }
}

/* ---------- Photos from the phone or computer ---------- */
const toBlob = (canvas, type, q) => new Promise(ok => canvas.toBlob(ok, type, q));
function shrink(source, w, h) {
  const canvas = el('canvas', { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return canvas;
}
// Makes the three sizes. Drawing a photo afresh also drops its hidden details, such as where it was taken
async function prepare(f) {
  const img = new Image();
  const src = URL.createObjectURL(f);
  img.src = src;
  try { await img.decode(); } catch { throw new Error(`Couldn’t open ${f.name}. Save it as a JPG and try again.`); }
  finally { URL.revokeObjectURL(src); }
  const r = img.naturalWidth / img.naturalHeight;
  const w = Math.min(img.naturalWidth, r > 1 ? 2400 : 1600);
  const large = shrink(img, w, Math.round(w / r));
  const medium = shrink(large, Math.min(w, SIZES.m), Math.round(Math.min(w, SIZES.m) / r));
  const small = shrink(medium, Math.min(w, SIZES.s), Math.round(Math.min(w, SIZES.s) / r));
  const dot = shrink(shrink(small, 32, 32), 1, 1).getContext('2d').getImageData(0, 0, 1, 1).data;
  const files = {};
  let x = 'webp';
  for (const [size, canvas, q] of [['l', large, .86], ['m', medium, .82], ['s', small, .8]]) {
    let blob = await toBlob(canvas, `image/${x}`, q);
    // iPhones can’t save WebP, so they use JPG
    if (blob.type !== `image/${x}`) { x = 'jpeg'; blob = await toBlob(canvas, 'image/jpeg', q); }
    files[size] = { blob, url: URL.createObjectURL(blob) };
  }
  const id = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  fresh.set(id, files);
  const p = { id, w: large.width, h: large.height, c: '#' + [...dot].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join(''), alt: '' };
  if (x !== 'webp') p.x = 'jpg';
  return p;
}
function choose(many) {
  return new Promise(ok => {
    const pick = $('pick');
    pick.multiple = many;
    pick.value = '';
    pick.onchange = () => ok([...pick.files]);
    pick.oncancel = () => ok([]);
    pick.click();
  });
}
async function prepareAll(files) {
  const good = [], bad = [];
  busy = true;
  drawSave();
  for (const [i, f] of files.entries()) {
    say(files.length > 1 ? `Preparing photo ${i + 1} of ${files.length}…` : 'Preparing photo…');
    try { good.push(await prepare(f)); } catch (e) { bad.push(e.message); }
  }
  busy = false;
  return { good, problem: bad.join(' ') };
}

/* ---------- Editing ---------- */
function edit(change) {
  undo.push(copy(data));
  change();
  draw();
}
// Typed text is saved without redrawing, so the button pressed next still gets its press
function type(change) {
  undo.push(copy(data));
  change();
  drawSave();
}
const setOf = id => data.categories.find(c => c.photos.some(p => p.id === id));
const find = id => allPhotos(data).find(p => p.id === id);

async function addTo(set) {
  const { good, problem } = await prepareAll(await choose(true));
  if (good.length) edit(() => data.categories.find(c => c.id === set.id).photos.push(...good));
  else drawSave();
  if (problem) say(problem);
}
async function replace(id) {
  const [f] = await choose(false);
  if (!f) return;
  const { good: [p], problem } = await prepareAll([f]);
  if (p) {
    chosen = { photo: p.id };
    edit(() => { const list = setOf(id).photos; list[list.findIndex(q => q.id === id)] = p; });
  } else drawSave();
  if (problem) say(problem);
}
function move(list, item, to) {
  list.splice(list.indexOf(item), 1);
  list.splice(to, 0, item);
}

// A short account of what is waiting to be published, or '' if nothing is
function changes() {
  if (!data || JSON.stringify(data) === JSON.stringify(base)) return '';
  const before = new Set(allPhotos(base).map(p => p.id)), after = new Set(allPhotos(data).map(p => p.id));
  const added = [...after].filter(i => !before.has(i)).length, removed = [...before].filter(i => !after.has(i)).length;
  return [added && `${added} added`, removed && `${removed} removed`].filter(Boolean).join(', ') || 'order or details changed';
}

/* ---------- Drawing the page ---------- */
const say = text => { $('save').hidden = false; $('save').querySelector('p').textContent = text; };
function drawSave() {
  const text = changes();
  $('undo').disabled = busy || !undo.length;
  $('publish').disabled = busy || !text;
  $('save').hidden = !text && !undo.length && !busy;
  if (!busy) $('save').querySelector('p').textContent = text && `Not published: ${text}`;
  document.body.inert = false;
  $('work').inert = $('panel').inert = busy;
}
const wide = matchMedia('(min-width:821px)');
const address = p => size => fresh.get(p.id)?.[size].url || `../photography/${file(p, size)}`;
function shotOf(p, set) {
  const shot = makeShot(p, set.name, address(p));
  const img = shot.firstChild;
  // A photo published moments ago may not be on the site yet; GitHub already has it
  img.onerror = () => { img.onerror = null; img.srcset = ''; img.src = `https://raw.githubusercontent.com/${REPO}/${head}/${DIR}${file(p, 's')}`; };
  shot.dataset.id = p.id;
  shot.setAttribute('aria-label', `Edit: ${img.alt}`);
  shot.classList.toggle('new', fresh.has(p.id) && !allPhotos(base).some(q => q.id === p.id));
  shot.classList.toggle('on', chosen?.photo === p.id);
  shot.onclick = () => { chosen = { photo: p.id }; draw(); };
  return shot;
}
function draw() {
  const y = scrollY;
  $('sets').replaceChildren(...data.categories.map(set => {
    const wall = el('div', { className: 'shots' });
    if (set.photos.length) layOut(wall, set.photos, p => shotOf(p, set), !wide.matches);
    else wall.append(el('p', { className: 'none', textContent: 'No photos yet, so visitors won’t see this category.' }));
    return el('section', { className: 'set' },
      el('header', {}, el('h2', { textContent: set.name }),
        el('button', { type: 'button', className: 'plain', textContent: 'Edit', ariaLabel: `Edit category ${set.name}`, onclick: () => { chosen = { set: set.id }; draw(); } }),
        el('button', { type: 'button', className: 'plain', textContent: 'Add photos', ariaLabel: `Add photos to ${set.name}`, onclick: () => addTo(set) })),
      wall);
  }));
  scrollTo({ top: y, behavior: 'instant' });
  drawPanel();
  drawSave();
}
const button = (text, onclick, disabled, className = 'plain') => el('button', { type: 'button', textContent: text, onclick, disabled, className });
function panel(title, ...kids) {
  const close = button('Done', () => { chosen = null; draw(); });
  $('panel').replaceChildren(el('div', { className: 'in' }, el('div', { className: 'head' }, el('h3', { textContent: title }), close), ...kids));
  $('panel').hidden = false;
}
function drawPanel() {
  $('panel').hidden = true;
  if (chosen?.photo) {
    const p = find(chosen.photo);
    if (!p) { chosen = null; return; }
    const set = setOf(p.id), list = set.photos, i = list.indexOf(p);
    const words = el('input', { type: 'text', value: p.alt, maxLength: 200, placeholder: 'For example: Bride laughing by the sea' });
    words.onchange = () => type(() => { p.alt = words.value.trim(); });
    const where = el('select', {}, ...data.categories.map(c => el('option', { value: c.id, textContent: c.name, selected: c === set })));
    where.onchange = () => { edit(() => { list.splice(list.indexOf(p), 1); data.categories.find(c => c.id === where.value).photos.push(p); }); show(p.id); };
    panel(`${set.name}, ${i + 1} of ${list.length}`,
      el('div', { className: 'keys' },
        button('Make first', () => { edit(() => move(list, p, 0)); show(p.id); }, i === 0),
        button('Earlier', () => { edit(() => move(list, p, i - 1)); show(p.id); }, i === 0),
        button('Later', () => { edit(() => move(list, p, i + 1)); show(p.id); }, i === list.length - 1)),
      el('label', { textContent: 'Category' }, where),
      el('label', { textContent: 'What’s in the photo (read aloud to blind visitors)' }, words),
      el('div', { className: 'keys' },
        button('Replace photo', () => replace(p.id)),
        button('Remove photo', () => { chosen = null; edit(() => list.splice(i, 1)); }, false, 'plain gone')));
  } else if (chosen?.set) {
    const set = data.categories.find(c => c.id === chosen.set), i = data.categories.indexOf(set);
    if (!set) { chosen = null; return; }
    const name = el('input', { type: 'text', value: set.name, maxLength: 24 });
    name.onchange = () => {
      const v = name.value.trim();
      if (!v) { name.value = set.name; return; }
      type(() => { set.name = v; });
      $('sets').children[data.categories.indexOf(set)].querySelector('h2').textContent = v;
    };
    panel('Category', el('label', { textContent: 'Name' }, name),
      el('div', { className: 'keys' },
        button('Move up', () => edit(() => move(data.categories, set, i - 1)), i === 0),
        button('Move down', () => edit(() => move(data.categories, set, i + 1)), i === data.categories.length - 1)),
      el('div', { className: 'keys' },
        button(set.photos.length ? `Remove category and its ${set.photos.length} photo${set.photos.length > 1 ? 's' : ''}` : 'Remove category', () => { chosen = null; edit(() => data.categories.splice(i, 1)); }, false, 'plain gone')));
  }
}
const show = id => document.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });

$('new-set').onclick = () => {
  const taken = new Set(data.categories.map(c => c.id));
  let n = 1;
  while (taken.has(`set-${n}`)) n++;
  chosen = { set: `set-${n}` };
  edit(() => data.categories.push({ id: `set-${n}`, name: 'New category', photos: [] }));
  const name = $('panel').querySelector('input');
  name.focus();
  name.select();
};
$('undo').onclick = () => { data = undo.pop(); chosen = null; draw(); };
$('publish').onclick = async () => {
  chosen = null;
  busy = true;
  draw();
  say('Saving…');
  try {
    await publish();
    busy = false;
    draw();
    say('Published. It shows on your site in a minute or two.');
    watchLive();
  } catch (e) {
    busy = false;
    drawSave();
    say(e.message);
  }
};
wide.addEventListener('change', () => { if (data) draw(); });
addEventListener('beforeunload', e => { if (changes()) e.preventDefault(); });

/* ---------- Signing in ---------- */
async function enter() {
  head = await latest();
  base = await listAt(head);
  data = copy(base);
  $('door').hidden = true;
  $('work').hidden = $('out').hidden = false;
  draw();
}
const forget = () => { key = ''; localStorage.removeItem('gallery-key'); sessionStorage.removeItem('gallery-key'); };
const tell = text => { $('signin').querySelector('.say').textContent = text; };
$('signin').onsubmit = async e => {
  e.preventDefault();
  key = $('key').value.trim();
  tell('Checking…');
  try {
    await enter();
    ($('stay').checked ? localStorage : sessionStorage).setItem('gallery-key', key);
    $('key').value = '';
    tell('');
  } catch (err) { key = ''; tell(err.message); }
};
$('out').onclick = () => {
  if (changes() && !confirm('You have changes that aren’t published. Sign out and lose them?')) return;
  base = data;
  forget();
  location.reload();
};
if (key) enter().catch(e => { if (e.key) forget(); $('door').hidden = false; tell(e.message); });
else $('door').hidden = false;
