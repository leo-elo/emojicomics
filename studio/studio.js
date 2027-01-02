// Emoji Comics control panel © 2027 Leonardo Flores. Everything it does goes through GitHub, with a key that only the password opens.
import * as L from './lib.mjs';
import { filmOf } from './film.mjs';
import { wordsIn, NAMES } from './words.mjs';
const $ = id => document.getElementById(id);
const el = (tag, o = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
const btn = (text, onclick, cls = '', o = {}) => el('button', { type: 'button', textContent: text, className: cls, onclick, ...o });
const field = (name, input, extra) => { if (!input.id) input.id = 'f' + Math.random().toString(36).slice(2); return el('label', { className: 'field' }, el('span', {}, name, extra || ''), input); };
const check = (name, on, change, o = {}) => el('label', { className: 'check' }, el('input', { type: 'checkbox', checked: on, onchange: e => change(e.target.checked), ...o }), name);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname), API = LOCAL ? new URLSearchParams(location.search).get('api') || undefined : undefined;   // for tests

let key = '', site, desk, state, series, tab = 'Schedule', pictures = new Map(), busy = 0;

// ---- Messages, and doing one thing at a time ----
let sayTimer;
function say(text, bad, stay) { const p = $('say'); clearTimeout(sayTimer); p.hidden = !text; p.textContent = text; p.classList.toggle('bad', !!bad); p.classList.toggle('busy', !!stay); if (text && !bad && !stay) sayTimer = setTimeout(() => say(''), 5000); }
async function run(text, work, done) {
  if (busy) return false;
  busy = 1; say(text, false, true); document.body.style.cursor = 'progress';
  try { await work(); say(done || ''); return true; } catch (e) { console.error(e); say(e.message, true); return false; } finally { busy = 0; document.body.style.cursor = ''; }
}
const write = s => JSON.stringify(s, null, 1) + '\n';
// a queue that was empty, or paused with everything, starts from its next time, not from one that passed
function slotsFrom(was, now) {
  const full = (s, q) => s.items.some(i => i.when === 'queue' && i.queue === q.id);
  for (const q of now.queues) if (full(now, q) && !full(was, q) || was.paused && !now.paused) q.last = new Date(Math.max(Date.now(), Date.parse(q.last) || 0)).toISOString();
}
// tells the timer that the plan changed. If it can't, the job still looks by itself a few times a day
const tick = () => site.call('/actions/workflows/timer.yml/dispatches', { method: 'POST', body: { ref: 'main' } }).catch(e => console.error(e));
// changes the plan. fn gets the newest one, which may have changed elsewhere, and can return files to save with it
async function plan(fn) { let now; await desk.edit('Control panel', async snap => { now = await snap.json('queue.json'); const was = structuredClone(now), files = await fn(now) || {}; slotsFrom(was, now); L.nameAll(now, series); return { ...files, 'queue.json': write(now) }; }); state = now; tick(); }
const change = (fn, done = 'Saved') => run('Saving…', async () => { await plan(fn); draw(); }, done);

// ---- Staying signed in, on a browser where that was chosen ----
// The GitHub key is kept in this browser only, encrypted, until Lock is clicked or the password changes (lock: the locked key it came from)
const kept = (mode, fn) => new Promise((yes, no) => {
  const o = indexedDB.open('emojicomics-studio', 1);
  o.onupgradeneeded = () => o.result.createObjectStore('kept'); o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction('kept', mode), r = fn(t.objectStore('kept')); t.oncomplete = () => { o.result.close(); yes(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
});
const forget = () => kept('readwrite', s => s.clear()).catch(e => console.error(e));
async function keep(box) {
  const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(key));
  await kept('readwrite', s => s.put({ k, iv, data, lock: box.data }, 'key'));
}
async function remembered(box) {
  try {
    const r = await kept('readonly', s => s.get('key'));
    if (!r) return '';
    if (r.lock !== box.data) { await forget(); return ''; }
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: r.iv }, r.k, r.data));
  } catch (e) { console.error(e); return ''; }
}

// ---- Entering ----
async function start() {
  let box = null, r;
  try { r = await fetch('lock.json', { cache: 'no-store' }); if (r.ok) box = await r.json(); else if (r.status !== 404) throw 0; } catch (e) { $('lock').replaceChildren(el('h1', { textContent: 'Emoji Comics' }), el('p', { textContent: 'The control panel could not load. Try again in a moment.' })); $('lock').hidden = false; return; }
  const p = el('p', { className: 'bad-text', role: 'alert' });
  if (box && (key = await remembered(box))) {
    try { await enter(); return; } catch (e) { p.textContent = e.message; key = ''; site = desk = undefined; if (e.status === 401) await forget(); }
  }
  $('lock').hidden = false;
  if (box) {
    let stay = false;
    const pass = el('input', { type: 'password', autocomplete: 'current-password', required: true }), go = el('button', { className: 'main', textContent: 'Enter' });
    $('lock').replaceChildren(el('h1', { textContent: 'Emoji Comics' }), el('form', { onsubmit: async e => {
      e.preventDefault(); go.disabled = true; p.textContent = '';
      try { key = await L.unseal(box, pass.value); } catch { p.textContent = 'That is not the password.'; go.disabled = false; return; }
      try { await enter(); pass.value = ''; if (stay) await keep(box).catch(e => { console.error(e); say('This browser could not remember you.', true); }); else await forget(); } catch (e) { p.textContent = e.message; }
      go.disabled = false;
    } }, el('input', { type: 'text', autocomplete: 'username', value: 'emojicomics', hidden: true, readOnly: true }), field('Password', pass), check('Keep me signed in on this browser', false, v => { stay = v; }), go, p), el('p', { className: 'soft' }, btn('Use a new GitHub key', () => setup(p), 'small')));
    pass.focus();
  } else setup(p);
}
const tokenPage = `https://github.com/settings/personal-access-tokens/new?name=Emoji+Comics+control+panel&description=Publishes+emojicomics.net&contents=write&actions=write`;
const weak = (a, b) => a.length < 10 || !/\p{Lu}/u.test(a) || !/\d/.test(a) ? 'Use at least 10 characters, with at least one capital letter and one number.' : new Set(a).size < 6 ? 'That password is too easy to guess.' : a !== b ? 'The two passwords are not the same.' : '';
function setup(p) {
  const k = el('input', { type: 'password', autocomplete: 'off', required: true }), a = el('input', { type: 'password', autocomplete: 'new-password', required: true }), b = el('input', { type: 'password', autocomplete: 'new-password', required: true }), go = el('button', { className: 'main', textContent: 'Set up' });
  p.textContent = '';
  $('lock').replaceChildren(el('h1', { textContent: 'Emoji Comics' }), el('p', {}, 'Make a ', el('a', { href: tokenPage, target: '_blank', rel: 'noopener', textContent: 'GitHub key' }), ` that can change only two repositories: ${L.PUBLIC} and ${L.PRIVATE}. Then choose the password of this control panel.`), el('form', { onsubmit: async e => {
    e.preventDefault(); p.textContent = weak(a.value, b.value); if (p.textContent) return;
    go.disabled = true; key = k.value.trim();
    try { await connect(); const box = await L.seal(key, a.value); await site.edit('Control panel: password', async () => ({ 'studio/lock.json': JSON.stringify(box) + '\n' })); await enter(); k.value = a.value = b.value = ''; }
    catch (e) { p.textContent = e.message; }
    go.disabled = false;
  } }, el('input', { type: 'text', autocomplete: 'username', value: 'emojicomics', hidden: true, readOnly: true }), field('GitHub key', k), field('New password (10 characters or more, with a capital letter and a number)', a), field('The password again', b), go, p));
}
async function connect() {
  site = new L.Repo(L.PUBLIC, key, API); desk = new L.Repo(L.PRIVATE, key, API);
  await site.head();
  await desk.edit('Control panel: start', async snap => { try { await snap.bytes('queue.json'); return null; } catch (e) { if (e.status !== 404) throw e; return { 'queue.json': write(L.fresh()) }; } });
}
async function load() {
  const [a, b] = await Promise.all([site.now(), desk.now()]);
  [series, state] = [L.readSeries(await a.text('index.html')), await b.json('queue.json')];
}
async function enter() { if (!site) { site = new L.Repo(L.PUBLIC, key, API); desk = new L.Repo(L.PRIVATE, key, API); } await load(); $('lock').hidden = true; $('app').hidden = false; draw(); }
$('out').onclick = async () => { await forget(); location.reload(); };   // nothing of the key is left in this browser

// ---- Pictures of a comic: for the website and its links (1200 × 630), for Bluesky, and for Instagram ----
const readDoc = html => { const m = /<!-- (?:Emojicomics|Emoji Comics Builder) settings[^\n]*\n([\s\S]*?)\n-->/.exec(html); if (!m || !/<svg/.test(html)) throw new Error('This file was not saved with Emoji Comics Builder'); return JSON.parse(m[1]); };
async function paint(html) {
  const d = readDoc(html), svg = html.slice(html.indexOf('<svg'), html.indexOf('</svg>') + 6).replace(/<style>[\s\S]*?<\/style>/g, '').replace(/animation:[^";]*/g, '').replace('<svg ', `<svg width="${d.w * 2}" height="${d.h * 2}" `);
  const img = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  img.src = url; await img.decode();
  const make = async (w, h, type) => {
    const c = el('canvas', { width: w, height: h }), x = c.getContext('2d'), k = Math.min(w / d.w, h / d.h);
    x.fillStyle = d.gc || '#000'; x.fillRect(0, 0, w, h); x.drawImage(img, (w - d.w * k) / 2, (h - d.h * k) / 2, d.w * k, d.h * k);
    const b = await new Promise(r => c.toBlob(r, type, 0.95)); if (!b) throw new Error('The picture could not be made');
    return new Uint8Array(await b.arrayBuffer());
  };
  const shape = d.w / d.h, insta = Math.min(1.91, Math.max(0.8, shape)), big = 1600 / Math.max(d.w, d.h), size = [Math.round(d.w * big), Math.round(d.h * big)];
  const out = { card: await make(1200, 630, 'image/png'), full: await make(...size, 'image/png'), jpg: await make(1440, Math.ceil(1440 / insta), 'image/jpeg'), size };
  URL.revokeObjectURL(url); return out;
}
// the videos of a comic that moves: vertical, for reels, with its cover, and as drawn. Gives what the plan says about them, and their files
const moves = html => html.slice(html.indexOf('<svg'), html.indexOf('</svg>')).includes('animation:');
async function videos(id, html, secs, tell = say) {
  const f = L.videoFiles(id), go = (tall, from) => filmOf(html, { tall, secs, tick: q => tell(`Making the videos… ${Math.floor(50 * (from + q))}%`, false, true) });
  const a = await go(true, 0), b = await go(false, 1);
  return { film: { secs, size: b.size }, files: { [f.tall]: a.mp4, [f.cover]: a.cover, [f.wide]: b.mp4 } };
}
const noVideos = id => Object.fromEntries(Object.values(L.videoFiles(id)).map(f => [f, null]));
// the words of a comic, for its description and for people who can't see the picture: in reading order, with the emoji and who speaks
function wordsOf(html) {
  const { panels } = wordsIn(html, NAMES), lines = panels.flatMap(p => p.lines), of = k => lines.find(([how]) => how.startsWith(k));
  return { desc: (of('Caption') || lines[0] || ['', ''])[1], alt: L.describe(html) };
}
// without the comic's own scripts; the page's policy lets only this site's files run in it, and the sandbox keeps it apart from the panel
const preview = html => el('iframe', { title: 'Preview', sandbox: 'allow-scripts', srcdoc: html.replace(/<script>[\s\S]*?<\/script>/g, '') + (html.includes(' data-tail="') ? '<script src="tail.js"></script>' : '') });
async function pictureOf(id) { if (!pictures.has(id)) pictures.set(id, desk.now().then(s => s.bytes(`cards/${id}.png`)).then(b => URL.createObjectURL(new Blob([b], { type: 'image/png' })))); return pictures.get(id); }
const thumb = id => { const i = el('img', { className: 'thumb', alt: '' }); pictureOf(id).then(u => { i.src = u; }, () => { pictures.delete(id); }); return i; };

// ---- The page ----
const TABS = { Schedule: schedule, Queues: queues, Published: published, Stories: stories, Accounts: accounts, Settings: settings };
function draw() {
  $('tabs').replaceChildren(...Object.keys(TABS).map(t => btn(t, () => { tab = t; draw(); }, '', { role: 'tab', 'aria-selected': t === tab })));
  $('view').replaceChildren(...[TABS[tab]()].flat());
}
const showDate = d => d.toLocaleString('en-US', { timeZone: state.zone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const allStories = () => [...series, ...state.stories.filter(t => !series.some(s => s.story === t.story))];
const today = () => L.local(new Date(), state.zone);
const chips = i => Object.entries(L.CHANNELS).filter(([c]) => i.to[c]).map(([c, name]) => { const d = i.done && i.done[c], f = i.fail && i.fail[c]; return el('span', { className: 'chip' + (d ? ' done' : f ? ' fail' : ''), textContent: name + (d ? ' ✓' : f ? ' ✕' : ''), title: f ? f.why : '' }); });
const ask = text => confirm(text);
function modal(title, ...kids) { const d = el('dialog', {}, el('h2', { textContent: title }), ...kids); document.body.append(d); d.onclose = () => d.remove(); d.showModal(); return d; }
const swap = (a, i, j) => { [a[i], a[j]] = [a[j], a[i]]; };
// starts the publishing job now, instead of waiting for its next turn
const wake = () => site.call('/actions/workflows/publish.yml/dispatches', { method: 'POST', body: { ref: 'main' } });
const reload = btnText => btn(btnText || 'Refresh', () => run('Loading…', async () => { await load(); draw(); }));

// ---- Schedule ----
function schedule() {
  const when = L.forecast(state), places = L.places(state, series), soon = state.items.filter(i => i.when !== 'draft').sort((a, b) => (when.get(a.id) || 9e15) - (when.get(b.id) || 9e15)), drafts = state.items.filter(i => i.when === 'draft');
  const pick = el('input', { type: 'file', accept: '.html,.htm,text/html', multiple: true, hidden: true, onchange: () => add([...pick.files]) });
  const drop = el('div', { className: 'drop', ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'), ondrop: e => { e.preventDefault(); drop.classList.remove('over'); add([...e.dataTransfer.files]); } },
    btn('Add comics', () => pick.click(), 'main'), pick, el('p', { className: 'soft', textContent: 'Choose comics saved with Emoji Comics Builder, or drop them here.' }));
  const row = i => {
    const q = i.when === 'queue' && state.queues.find(q => q.id === i.queue), mates = q ? state.items.filter(o => o.when === 'queue' && o.queue === q.id) : [], at = mates.indexOf(i), t = when.get(i.id), failed = Object.entries(i.fail || {}).filter(([c]) => i.to[c]), going = t && t <= Date.now() || Object.keys(i.done || {}).length;
    const move = n => change(s => { const a = s.items, x = a.findIndex(o => o.id === i.id), y = a.findIndex(o => o.id === mates[at + n].id); if (x >= 0 && y >= 0) swap(a, x, y); });
    return el('div', { className: 'row' }, thumb(i.id), el('div', { className: 'mid' }, el('h3', { textContent: i.title || i.name }), el('div', { className: 'soft', textContent: `${i.story}${places.has(i.id) ? `, part ${places.get(i.id).part}` : ''} · ${i.name}${i.film ? ` · video, ${i.film.secs} seconds` : ''}` }),
      i.when === 'draft' ? null : el('div', { className: 'when', textContent: state.paused ? 'Paused' : t ? (going ? (failed.some(([, f]) => f.n > 2) ? 'Needs your attention' : 'Publishing') : showDate(t)) : q && q.paused ? `${q.name} is paused` : 'No time in its queue' }), q ? el('div', { className: 'soft', textContent: `${q.name}, number ${at + 1}` }) : null,
      el('div', {}, ...chips(i)), ...failed.map(([c, f]) => el('div', { className: 'bad-text', textContent: `${L.CHANNELS[c]}: ${f.why}` }))),
      el('div', { className: 'acts' }, mates.length > 1 ? btn('↑', () => move(-1), 'small', { disabled: at === 0, title: 'Earlier in its queue' }) : null, mates.length > 1 ? btn('↓', () => move(1), 'small', { disabled: at === mates.length - 1, title: 'Later in its queue' }) : null,
        failed.length ? btn('Try again', () => retry(i.id), 'small') : null, btn('Edit', () => edit(i), 'small'), failed.length ? null : btn('Publish now', () => now(i), 'small')));
  };
  return [drop, state.paused ? el('p', { className: 'bad-text', textContent: 'Publishing is paused, in Settings. Nothing will go out.' }) : null, el('div', { className: 'bar' }, el('h2', { textContent: 'Coming up' }), reload()), ...(soon.length ? soon.map(row) : [el('p', { className: 'soft', textContent: 'Nothing is scheduled.' })]),
    ...(drafts.length ? [el('h2', { textContent: 'Drafts' }), ...drafts.map(row)] : [])].filter(Boolean);
}
async function add(files) {
  let last, without = '';
  await run('Adding…', async () => {
    for (const f of files) {
      const html = await f.text(), p = await paint(html), w = wordsOf(html), id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), had = L.undress(html);
      const item = { id, name: '', story: allStories().slice(-1)[0]?.story || '', title: '', desc: had.desc || w.desc, alt: w.alt, size: p.size, to: { site: true, ...Object.fromEntries(L.SOCIAL.map(c => [c, !!state.accounts[c]])) }, say: {}, when: 'draft', at: '', queue: state.queues[0]?.id || '' };
      let film = {};
      if (moves(html)) try { const v = await videos(id, html, 12); item.film = v.film; film = v.files; say('Adding…', false, true); } catch (e) { console.error(e); without = ` without a video: ${e.message}`; }
      await plan(s => { s.items.push(item); return { ...media(id, html, p), ...film }; });
      pictures.set(id, Promise.resolve(URL.createObjectURL(new Blob([p.card], { type: 'image/png' })))); last = item;
    }
    draw();
  }, files.length > 1 ? 'Added as drafts' : 'Added as a draft') && files.length === 1 && last && edit(last, true);
  if (without) say('Added' + without, true);
}
const media = (id, html, p) => ({ [`comics/${id}.html`]: html, [`cards/${id}.png`]: p.card, [`pictures/${id}.png`]: p.full, [`pictures/${id}.jpg`]: p.jpg });
const nowText = () => (t => `${t.day}T${t.time}`)(today());
async function now(i) {
  if (!ask(`Publish ${i.title || i.name} now on ${Object.entries(L.CHANNELS).filter(([c]) => i.to[c]).map(c => c[1]).join(', ')}?`)) return;
  if (await change(s => { const o = s.items.find(o => o.id === i.id); if (o) { o.when = 'date'; o.at = nowText(); } }, 'Publishing')) start_();
}
async function retry(id) { if (await change(s => { const o = s.items.find(o => o.id === id); if (o) delete o.fail; }, 'Trying again')) start_(); }
// starts the job, and looks every few seconds until it's done
function start_() {
  run('Publishing. It takes a minute or two…', async () => {
    await plan(s => { s.asked = new Date().toISOString(); }); await wake();   // the job takes the mark away when it ends
    for (let n = 0; n < 60 && state.asked; n++) { await new Promise(r => setTimeout(r, LOCAL ? 300 : 6000)); await load(); draw(); }
    if (state.asked) throw new Error('GitHub has not finished yet. Click Refresh in a few minutes.');
  }, 'Done. The list shows what was published.');
}
// the editor of something planned
function edit(item) {
  const i = structuredClone(item), story = () => allStories().find(s => s.story === i.story), onSite = !i.to.site && series.some(s => s.comics.some(c => c[0] === i.name));
  // its part and number: the ones it has on the website, or the ones it will have in the plan as it's now in this window
  const place = () => {
    for (const s of series) { const k = s.comics.findIndex(c => c[0] === i.name); if (k >= 0 && (onSite || i.done && i.done.site)) return { part: k + 1, number: s.comics[k][2] }; }
    const s = structuredClone(state), one = structuredClone(i); one.to.site = true; if (one.when === 'date') one.at = at.value; delete one.done; delete one.named; L.put(s, one); return L.places(s, series).get(i.id);
  };
  const info = () => { const s = story(), { part: n, number } = place(); return { number, title: i.title || (s ? `${s.title} #${number}` : ''), desc: i.desc, storytitle: s ? s.title : '', story: i.story, part: n, link: L.link(i.story, n) }; };
  let html = null, newPictures = null;
  const view = el('div'), show = () => view.replaceChildren(preview(html));
  desk.now().then(s => s.text(`comics/${i.id}.html`)).then(t => { html ??= t; show(); filmed(); }, e => view.replaceChildren(el('p', { className: 'bad-text', textContent: e.message })));
  const title = el('input', { value: i.title, oninput: e => { i.title = e.target.value; posts(); } }), desc = el('textarea', { value: i.desc, oninput: e => { i.desc = e.target.value; posts(); } }), alt = el('textarea', { value: i.alt, oninput: e => { i.alt = e.target.value; } });
  const name = el('input', { value: i.name, disabled: true, title: 'ec and the number of the comic, in order of publication' });
  const pick = el('select', { disabled: onSite || !!(i.done && i.done.site), onchange: () => { i.story = pick.value; posts(); } }, ...allStories().map(s => new Option(s.title, s.story))); pick.value = i.story;
  const box = el('div'), LIMIT = { bluesky: 300, instagram: 2200, facebook: 60000, email: 60000 };
  function posts(typing) {
    const now = info(); title.placeholder = now.title; name.value = onSite || i.done && i.done.site ? i.name : 'ec' + now.number;
    for (const c of L.SOCIAL) { const a = areas[c]; if (c !== typing) a.value = i.say[c] === '' ? '' : L.words(state, i, c, now); const n = L.letters(a.value); counts[c].textContent = `${n} of ${LIMIT[c]}`; counts[c].classList.toggle('bad-text', n > LIMIT[c]); a.closest('label').hidden = !i.to[c]; resets[c].hidden = !i.to[c] || i.say[c] === undefined; }
  }
  const areas = {}, counts = {}, resets = {};
  for (const c of L.SOCIAL) {
    areas[c] = el('textarea', { rows: 6, oninput: e => { i.say[c] = L.marked(e.target.value, info()); posts(c); } }); counts[c] = el('span', { className: 'count' });
    resets[c] = btn('Use the usual words', () => { delete i.say[c]; posts(); }, 'small');
    box.append(field(c === 'email' ? 'Email to subscribers (the first line is the subject)' : `${L.CHANNELS[c]} post`, areas[c], counts[c]), resets[c]);
  }
  const at = el('input', { type: 'datetime-local', value: i.at || `${today().day}T09:00`, onchange: () => { i.at = at.value; posts(); } }), q = el('select', { onchange: () => { i.queue = q.value; posts(); } }, ...state.queues.map(q => new Option(q.name, q.id))); q.value = i.queue;
  const atBox = field(`Date and time (${state.zone.replace('_', ' ')})`, at), qBox = field('Queue', q), how = el('select', { onchange: () => { i.when = how.value; whens(); posts(); } }, new Option('Draft: not scheduled', 'draft'), new Option('On a date', 'date'), new Option('In a queue', 'queue')); how.value = i.when;
  const whens = () => { atBox.hidden = i.when !== 'date'; qBox.hidden = i.when !== 'queue'; }; whens();
  const file = el('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, onchange: async () => { try { const t = await file.files[0].text(); newPictures = await paint(t); html = t; i.size = newPictures.size; show(); filmed(); wrong.textContent = 'The new version is saved when you click Save.'; } catch (e) { wrong.textContent = e.message; } } });
  const wrong = el('p', { className: 'bad-text', role: 'alert' });
  const asFilm = el('input', { type: 'checkbox', checked: !!i.film, onchange: () => filmed() }), secs = el('input', { type: 'number', min: 3, max: 90, step: 'any', value: i.film ? i.film.secs : 12 }), secsBox = field('Seconds of video', secs), filmBox = el('div', { hidden: true }, el('label', { className: 'check' }, asFilm, 'Post it as a video, with its animations'), secsBox);
  const filmed = () => { const m = !!html && moves(html); filmBox.hidden = !m; secsBox.hidden = !asFilm.checked; return m && asFilm.checked; };
  const save = async () => {
    wrong.textContent = '';
    const no = !i.story ? 'Choose a story.' : !Object.values(i.to).some(Boolean) ? 'Choose where to publish it.' : i.when === 'date' && !at.value ? 'Choose a date.' : i.when === 'queue' && !i.queue ? 'Make a queue first.'
      : !i.to.site && !onSite ? 'This comic is not on the website yet, so it has to go there too.' : L.SOCIAL.map(c => i.to[c] && L.letters(areas[c].value) > LIMIT[c] ? `The ${L.CHANNELS[c]} post is too long.` : '').find(Boolean);
    const film = html ? filmed() : !!i.film;
    if (no || film && !(+secs.value >= 3 && +secs.value <= 90)) { wrong.textContent = no || 'Choose from 3 to 90 seconds of video.'; return; }
    if (i.when === 'date') i.at = at.value;
    let film_ = {};
    if (film && html && (newPictures || !item.film || item.film.secs !== +secs.value)) {
      if (busy) return;
      busy = 1; try { const v = await videos(i.id, html, +secs.value, t => { wrong.textContent = t; }); i.film = v.film; film_ = v.files; wrong.textContent = ''; } catch (e) { wrong.textContent = e.message; return; } finally { busy = 0; }
    } else if (!film && i.film) { delete i.film; film_ = noVideos(i.id); }
    if (await change(s => { const k = s.items.findIndex(o => o.id === i.id); if (k < 0) throw new Error('It was published or deleted meanwhile'); const was = s.items[k]; L.put(s, { ...i, name: was.name, named: was.named, done: was.done, fail: was.fail }); return { ...(newPictures ? media(i.id, html, newPictures) : {}), ...film_ }; })) { if (newPictures) { pictures.delete(i.id); draw(); } d.close(); } else wrong.textContent = $('say').textContent;
  };
  const remove = async () => { if (ask(`Delete ${i.title || i.name} from the control panel?${onSite ? ' It stays on the website.' : ''}`) && await change(s => { s.items = s.items.filter(o => o.id !== i.id); return { ...Object.fromEntries(Object.keys(media(i.id, '', {})).map(f => [f, null])), ...(item.film ? noVideos(i.id) : {}) }; }, 'Deleted')) d.close(); };
  const where = el('div', {}, ...Object.entries(L.CHANNELS).map(([c, n]) => check(n, i.to[c], v => { i.to[c] = v; posts(); }, { disabled: !!(i.done && i.done[c]) || c === 'site' && onSite })), ...L.SOCIAL.filter(c => !state.accounts[c]).map(c => el('p', { className: 'soft', textContent: `${L.CHANNELS[c]} is not connected yet (see Accounts).` })));
  const final = check('This is the final comic of its story', !!i.final, v => { if (v) i.final = true; else delete i.final; }); final.hidden = onSite || !!(i.done && i.done.site);
  const d = modal(`Edit ${i.name}`, view, el('div', { className: 'bar' }, onSite ? null : btn('Replace the file', () => file.click(), 'small'), file), field('When', how), atBox, qBox, el('span', { className: 'label', textContent: 'Where' }), where, filmBox, el('div', { className: 'two' }, field('Title', title), field('Story', pick)), final, field('File name on the website', name), field('Description', desc), field('For people who cannot see the picture', alt), box, wrong, el('div', { className: 'bar' }, btn('Save', save, 'main'), btn('Cancel', () => d.close()), btn('Delete', remove, 'bad')));
  posts();
}

// ---- Queues ----
function queues() {
  const card = (q, n) => {
    const c = structuredClone(q), coming = state.items.filter(i => i.when === 'queue' && i.queue === q.id), times = el('input', { value: q.times.join(', '), placeholder: '09:00, 17:30' }), name = el('input', { value: q.name });
    const days = el('div', { className: 'days' }, ...L.DAYS.map((d, k) => { const b = btn(d, () => { c.days = c.days.includes(k) ? c.days.filter(x => x !== k) : [...c.days, k].sort(); b.setAttribute('aria-pressed', c.days.includes(k)); }, 'small', { 'aria-pressed': c.days.includes(k) }); return b; }));
    const save = () => { const t = [...new Set(times.value.split(/[,\s]+/).filter(Boolean).map(x => x.padStart(5, '0')))].sort(); if (!name.value.trim() || t.some(x => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) return say('Write the times as in 09:00, 17:30.', true); change(s => { const o = s.queues.find(o => o.id === q.id); Object.assign(o, { name: name.value.trim(), days: c.days, times: t, last: new Date(Math.max(Date.parse(o.last), Date.now())).toISOString() }); }); };
    const next = [...function* () { let k = 0; for (const t of L.slots(q, new Date(), new Date(Date.now() + 7e10), state.zone)) { if (k++ > 2) return; yield t; } }()];
    return el('div', { className: 'row' }, el('div', { className: 'mid' }, el('div', { className: 'two' }, field('Name', name), field('Times (24 hours)', times)), el('span', { className: 'label', textContent: 'Days' }), days,
      el('p', { className: 'soft', textContent: `${coming.length === 1 ? '1 comic' : coming.length + ' comics'} waiting. ${q.paused ? 'Paused.' : next.length ? 'Next times: ' + next.map(showDate).join('; ') + '.' : 'It has no days or times.'}` }),
      el('div', { className: 'bar' }, btn('Save', save, 'main small'), btn(q.paused ? 'Resume' : 'Pause', () => change(s => { const o = s.queues.find(o => o.id === q.id); o.paused = !q.paused; o.last = new Date().toISOString(); }), 'small'),
        btn('Delete', () => ask(`Delete ${q.name}?${coming.length ? ' Its comics become drafts.' : ''}`) && change(s => { s.queues = s.queues.filter(o => o.id !== q.id); for (const i of s.items) if (i.when === 'queue' && i.queue === q.id) i.when = 'draft'; }), 'small bad'))));
  };
  return [el('p', { textContent: 'At each time, the first comic in the queue is published. If the queue is empty, that time is skipped.' }), ...state.queues.map(card), btn('Add a queue', () => change(s => { s.queues.push({ id: 'q' + Date.now().toString(36), name: 'New queue', days: [1], times: ['09:00'], paused: false, last: new Date().toISOString() }); }, 'Added'), 'main')];
}

// ---- What is on the website ----
// changes the list of comics, and the page of each comic whose part, story, title or date changed. more: new words or files for some: { name: { title, desc, alt, html, pictures } }
async function onSite(message, fn, more = {}) {
  let after, moved = [];
  await site.edit(message, async snap => {
    const index = await snap.text('index.html'), before = L.readSeries(index), files = {}; after = structuredClone(before); moved = [];
    const had = new Map(before.flatMap(s => s.comics.map(([n, day, number], k) => [n, { s, day, number, part: k + 1 }]))), gone = await fn(after);
    for (const s of after) for (const [k, [n, day, number]] of s.comics.entries()) {
      const o = had.get(n), m = more[n]; if (!o || !m && o.day === day && o.part === k + 1 && o.s.title === s.title && o.s.story === s.story) continue;
      const html = m && m.html || await snap.text(`comics/${n}.html`), is = L.undress(m && m.html ? await snap.text(`comics/${n}.html`) : html), w = { ...is, ...(m && m.words) };
      if (w.title === `${o.s.title} #${o.number}` || !w.title) w.title = `${s.title} #${number}`;
      files[`comics/${n}.html`] = L.dress(html, { ...w, name: n, day, story: s.story, part: k + 1 });
      if (m && m.pictures) Object.assign(files, { [`images/${n}.png`]: m.pictures.card, [`images/${n}.jpg`]: m.pictures.jpg });
    }
    for (const n of had.keys()) if (!after.some(s => s.comics.some(c => c[0] === n))) { files[`comics/${n}.html`] = null; files[`images/${n}.png`] = null; try { await snap.bytes(`images/${n}.jpg`); files[`images/${n}.jpg`] = null; } catch (e) { if (e.status !== 404) throw e; } }
    return { 'index.html': L.writeSeries(index, after), ...files, 'feed.xml': await L.feed(snap, after, files) };
  });
  series = after;
}
const SOON = 'Saved. The website shows it in a minute or two.';
const republish = (message, fn, more) => run('Saving…', async () => { await onSite(message, fn, more); draw(); }, SOON);
function published() {
  const list = [...series].reverse().map(s => [el('h2', { textContent: s.title }), ...s.comics.map(([n, day], k) => {
    const posts = state.posted.filter(p => p.name === n).flatMap(p => Object.entries(p.done || {})).filter(([c]) => c !== 'site');
    const move = d => republish('Order of the comics', a => { const c = a.find(o => o.story === s.story).comics, x = c.findIndex(o => o[0] === n), y = c.findIndex(o => o[0] === s.comics[k + d][0]); swap(c, x, y); });
    return el('div', { className: 'row' }, el('img', { className: 'thumb', alt: '', loading: 'lazy', src: `../images/${n}.png` }), el('div', { className: 'mid' }, el('h3', { textContent: `Part ${k + 1}` }), el('div', { className: 'soft', textContent: `${n} · ${new Date(day + 'T12:00').toLocaleDateString('en-US', { dateStyle: 'long' })}` }),
      el('div', {}, el('a', { href: '../' + L.slug(s.story) + '/' + (k + 1), target: '_blank', textContent: 'Website' }), ...posts.flatMap(([c, u]) => [' · ', el('a', { href: u, target: '_blank', rel: 'noopener', textContent: L.CHANNELS[c] })]))),
      el('div', { className: 'acts' }, btn('↑', () => move(-1), 'small', { disabled: k === 0, title: 'Earlier in its story' }), btn('↓', () => move(1), 'small', { disabled: k === s.comics.length - 1, title: 'Later in its story' }), btn('Edit', () => editPublished(n), 'small'), btn('Share…', () => share(n, s), 'small')));
  })]);
  return [el('div', { className: 'bar' }, reload()), ...list.flat()];
}
async function editPublished(n) {
  let html; if (!await run('Loading…', async () => { html = await (await site.now()).text(`comics/${n}.html`); })) return;
  const s = series.find(s => s.comics.some(c => c[0] === n)), day = s.comics.find(c => c[0] === n)[1], w = L.undress(html), view = el('div', {}, preview(html)), wrong = el('p', { className: 'bad-text', role: 'alert' });
  const title = el('input', { value: w.title }), desc = el('textarea', { value: w.desc }), alt = el('textarea', { value: w.alt }), date = el('input', { type: 'date', value: day }), pick = el('select', {}, ...series.map(o => new Option(o.title, o.story))); pick.value = s.story;
  let fresh = null, pics = null, isFinal = s.last === n; const final = check('This is the final comic of its story', isFinal, v => { isFinal = v; });
  const file = el('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true, onchange: async () => { try { const t = await file.files[0].text(); pics = await paint(t); fresh = t; view.replaceChildren(preview(t)); wrong.textContent = 'The new version goes to the website when you click Save.'; } catch (e) { wrong.textContent = e.message; } } });
  const save = async () => {
    if (!date.value) { wrong.textContent = 'Choose a date.'; return; }
    const ok = await republish('A comic was edited', a => { const from = a.find(o => o.comics.some(c => c[0] === n)); if (!from) throw new Error('It is no longer on the website'); const k = from.comics.findIndex(c => c[0] === n); from.comics[k][1] = date.value; if (pick.value !== from.story) { const [c] = from.comics.splice(k, 1); a.find(o => o.story === pick.value).comics.push(c); if (!from.comics.length) a.splice(a.indexOf(from), 1); } if (from.last === n) delete from.last; if (isFinal) a.find(o => o.story === pick.value).last = n; }, { [n]: { words: { title: title.value.trim(), desc: desc.value.trim(), alt: alt.value.trim() }, html: fresh, pictures: pics } });
    if (ok) d.close(); else wrong.textContent = $('say').textContent;
  };
  const down = async () => { if (!ask(`Take ${n} off the website? The comics after it in its story change their part; their numbers stay. Posts on Bluesky, Instagram and Facebook stay, and so do emails.`)) return; if (await republish('A comic was taken down', a => { const o = a.find(o => o.comics.some(c => c[0] === n)); if (!o) return; if (o.last === n) delete o.last; o.comics = o.comics.filter(c => c[0] !== n); if (!o.comics.length) a.splice(a.indexOf(o), 1); })) d.close(); };
  const d = modal(`Edit ${n}`, view, el('div', { className: 'bar' }, btn('Replace the file', () => file.click(), 'small'), file), el('div', { className: 'two' }, field('Title', title), field('Story', pick), field('Date of publication', date)), final, field('Description', desc), field('For people who cannot see the picture', alt), wrong, el('div', { className: 'bar' }, btn('Save', save, 'main'), btn('Cancel', () => d.close()), btn('Take down', down, 'bad')));
}
// a post on Bluesky, Instagram or Facebook about a comic that's already on the website
async function share(n, s) {
  let item;
  if (await run('Preparing…', async () => {
    const html = await (await site.now()).text(`comics/${n}.html`), p = await paint(html), w = L.undress(html), id = 'c' + Date.now().toString(36);
    item = { id, name: n, story: s.story, title: w.title, desc: w.desc, alt: w.alt, size: p.size, to: { site: false, ...Object.fromEntries(L.SOCIAL.map(c => [c, !!state.accounts[c]])) }, say: {}, when: 'draft', at: '', queue: state.queues[0]?.id || '' };
    await plan(o => { o.items.push(item); return media(id, html, p); }); tab = 'Schedule'; draw();
  }, 'Added as a draft')) edit(item);
}

// ---- Stories ----
function stories() {
  const form = (s, waiting) => {
    const title = el('input', { value: s ? s.title : '' }), short = el('input', { value: s ? s.story : '', placeholder: 'Welcome' }), emoji = el('input', { value: s ? s.emoji : '', placeholder: '🙂' }), wrong = el('p', { className: 'bad-text', role: 'alert' });
    const save = async () => {
      const n = { title: title.value.trim(), story: short.value.trim(), emoji: emoji.value.trim() };
      wrong.textContent = !n.title || !n.story || !n.emoji ? 'Fill in the three boxes.' : /[#/?%]/.test(n.story) ? 'The short name can\'t have # / ? or %.' : allStories().some(o => o !== s && L.slug(o.story) === L.slug(n.story)) ? 'There is already a story with that short name.' : ''; if (wrong.textContent) return;
      const ok = await run('Saving…', async () => {
        if (s && !waiting) await onSite('A story was edited', a => { const o = a.find(o => o.story === s.story); Object.assign(o, n); });
        await plan(p => { if (!s) p.stories.push(n); else if (waiting) Object.assign(p.stories.find(o => o.story === s.story), n); if (s) for (const i of p.items) if (i.story === s.story) i.story = n.story; }); draw();
      }, s && !waiting ? SOON : 'Saved');
      if (ok) d.close(); else wrong.textContent = $('say').textContent;
    };
    const d = modal(s ? 'Edit the story' : 'New story', field('Title', title), field('Short name, used in “Welcome, part 1” and in the address', short), field('Emoji', emoji), wrong, el('div', { className: 'bar' }, btn('Save', save, 'main'), btn('Cancel', () => d.close())));
  };
  const row = (s, k, waiting) => el('div', { className: 'row' }, el('div', { textContent: s.emoji, style: 'font-size:2rem' }), el('div', { className: 'mid' }, el('h3', { textContent: s.title }), el('div', { className: 'soft', textContent: waiting ? `${s.story} · not on the website until its first comic is published` : `${s.story} · ${s.comics.length} ${s.comics.length === 1 ? 'comic' : 'comics'}` })),
    el('div', { className: 'acts' }, ...(waiting ? [btn('Delete', () => state.items.some(i => i.story === s.story) ? say('Some comics in Schedule are in this story.', true) : change(p => { p.stories = p.stories.filter(o => o.story !== s.story); }, 'Deleted'), 'small bad')] : [[-1, '↑', k === series.length - 1, 'Newer'], [1, '↓', k === 0, 'Older']].map(([d, t, off, title]) => btn(t, () => republish('Order of the stories', a => { const x = a.findIndex(o => o.story === s.story); swap(a, x, x - d); }), 'small', { disabled: off, title }))), btn('Edit', () => form(s, waiting), 'small')));
  return [el('p', { className: 'soft', textContent: 'In the order of the first page of the website: the newest at the top.' }), ...state.stories.filter(t => !series.some(s => s.story === t.story)).map(s => row(s, 0, true)), ...series.map((s, k) => row(s, k)).reverse(), btn('New story', () => form(), 'main')];
}

// ---- Accounts ----
function accounts() {
  const card = (c, help, inputs, make) => {
    const a = state.accounts[c], list = inputs.map(([name, k, type, ph]) => { const i = el('input', { type, autocomplete: 'off', placeholder: ph }); i.dataset.k = k; return [name, i]; });
    const connect = () => { const o = Object.fromEntries(list.map(([, i]) => [i.dataset.k, i.value.trim()])); if (Object.values(o).some(v => !v)) return say('Fill in every box.', true); let sealed; try { sealed = L.sealAccount(make(o), key); } catch (e) { return say(e.message, true); }
      change(async s => { s.accounts[c] = { box: await sealed, check: true }; }, 'Saved').then(ok => ok && start_()); };
    return el('div', { className: 'row' }, el('div', { className: 'mid' }, el('h3', { textContent: L.CHANNELS[c] }), el('p', { className: a && a.bad ? 'bad-text' : '', textContent: !a ? 'Not connected.' : a.bad ? `Not working: ${a.bad}` : a.who ? `Connected as ${a.who}.` : 'Saved. It is checked the next time the publishing job runs.' }), ...help, ...list.map(([n, i]) => field(n, i)),
      el('div', { className: 'bar' }, btn(a ? 'Replace' : 'Connect', connect, 'main small'), a ? btn('Check', () => change(s => { s.accounts[c].check = true; }).then(ok => ok && start_()), 'small') : null, a ? btn('Disconnect', () => ask(`Disconnect ${L.CHANNELS[c]}?`) && change(s => { delete s.accounts[c]; for (const i of s.items) i.to[c] = false; }), 'small bad') : null)));
  };
  return [el('p', { className: 'soft', textContent: 'These keys are encrypted before they leave this page, and kept in the private repository. Only the publishing job can use them.' }),
    card('bluesky', [el('p', {}, 'Make an ', el('a', { href: 'https://bsky.app/settings/app-passwords', target: '_blank', rel: 'noopener', textContent: 'app password' }), ' in Bluesky. Don\'t use the password of the account.')], [['Handle', 'handle', 'text', 'name.bsky.social'], ['App password', 'password', 'password', 'xxxx-xxxx-xxxx-xxxx']], o => {
      let handle = o.handle.toLowerCase().replace(/^.*\/profile\//, '').replace(/[^a-z0-9.-]/g, ''), password = o.password.replace(/[^\x21-\x7e]/g, ''); if (!handle.includes('.')) handle += '.bsky.social';
      if (!/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/.test(password)) throw new Error('That is not an app password. It looks like xxxx-xxxx-xxxx-xxxx, and is made in Bluesky: Settings, Privacy and security, App passwords.');
      return { handle, password };
    }),
    card('instagram', [el('p', {}, 'The account has to be a professional one (Creator or Business). Make a key in the ', el('a', { href: 'https://developers.facebook.com/apps/', target: '_blank', rel: 'noopener', textContent: 'Meta app dashboard' }), ': Use cases, Instagram, API setup with Unified login, Generate token.')], [['Access token', 'token', 'password', '']], o => o),
    card('facebook', [el('p', {}, 'For the page of the comics. Make a key for it in ', el('a', { href: 'https://business.facebook.com/latest/settings/system_users', target: '_blank', rel: 'noopener', textContent: 'Meta Business Suite' }), ': System users, Generate token.')], [['Access token', 'token', 'password', '']], o => o),
    card('email', [el('p', {}, 'New comics go to the subscribers of the Google group, sent from its Gmail account. Make an ', el('a', { href: 'https://myaccount.google.com/apppasswords', target: '_blank', rel: 'noopener', textContent: 'app password' }), ' in that account (it needs 2-Step Verification). Don\'t use the password of the account.')], [['Gmail address', 'address', 'email', 'name@gmail.com'], ['App password', 'password', 'password', 'xxxx xxxx xxxx xxxx'], ['Address of the group', 'group', 'email', 'name@googlegroups.com']], o => {
      const address = o.address.toLowerCase(), group = o.group.toLowerCase(), password = o.password.replace(/[^a-z]/gi, '').toLowerCase();
      for (const a of [address, group]) if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]+$/.test(a)) throw new Error(`${a} is not an email address.`);
      if (password.length !== 16) throw new Error('That is not an app password. It has 16 letters, and is made at myaccount.google.com/apppasswords.');
      return { address, password, group };
    })];
}

// ---- Settings ----
function settings() {
  const zone = el('select', {}, ...[...new Set([state.zone, 'America/New_York', 'America/Puerto_Rico', ...(Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [])])].map(z => new Option(z.replace(/_/g, ' '), z))), b = el('textarea', { rows: 5, value: state.say.bluesky }), g = el('textarea', { rows: 5, value: state.say.instagram }), f = el('textarea', { rows: 5, value: state.say.facebook ?? L.SAY.facebook }), m = el('textarea', { rows: 3, value: state.say.email ?? L.SAY.email }); zone.value = state.zone;
  const p1 = el('input', { type: 'password', autocomplete: 'new-password' }), p2 = el('input', { type: 'password', autocomplete: 'new-password' });
  return [el('h2', { textContent: 'Publishing' }), check('Pause all publishing', state.paused, v => change(s => { s.paused = v; })), field('Time zone', zone), el('h2', { textContent: 'Usual words of a post' }), el('p', { className: 'soft', textContent: '{storytitle}, {number} (its place among all the comics), {part} (its place in its story), {link}, {title}, {desc} and {story} are filled in for each comic.' }), field('Bluesky', b), field('Instagram', g), field('Facebook', f), field('Email (the first line is the subject)', m), btn('Save', () => change(s => { s.zone = zone.value; s.say = { bluesky: b.value, instagram: g.value, facebook: f.value, email: m.value }; }), 'main'),
    el('h2', { textContent: 'Password' }), el('div', { className: 'two' }, field('New password (10 characters or more, with a capital letter and a number)', p1), field('The password again', p2)), btn('Change the password', () => { const no = weak(p1.value, p2.value); if (no) return say(no, true); run('Saving…', async () => { const box = await L.seal(key, p1.value); await site.edit('Control panel: password', async () => ({ 'studio/lock.json': JSON.stringify(box) + '\n' })); p1.value = p2.value = ''; }, 'Changed. It works in a minute or two.'); }),
    el('h2', { textContent: 'What has happened' }), el('ul', { className: 'log' }, ...(state.log.length ? state.log.slice(0, 60).map(l => el('li', { className: l.bad ? 'bad-text' : '', textContent: `${showDate(new Date(l.at))}: ${l.text}` })) : [el('li', { textContent: 'Nothing yet.' })]))];
}
start();
