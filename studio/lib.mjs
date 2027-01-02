// Emoji Comics © 2027 Leonardo Flores. Shared by the control panel (index.html) and the publishing job (publish.mjs).
import { readable, wordsIn, NAMES } from './words.mjs';
export const SITE = 'https://emojicomics.net', OWNER = 'leo-elo', PUBLIC = 'emojicomics', PRIVATE = 'emojicomics-queue';
export const CHANNELS = { site: 'Website', bluesky: 'Bluesky', instagram: 'Instagram', facebook: 'Facebook', email: 'Email' }, SOCIAL = ['bluesky', 'instagram', 'facebook', 'email'];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---- What is planned: queue.json, in the private repository ----
// items: { id, name (its file on the site: see nameAll), named (true: the job gave it its final name), story, final (true: the last one of its story), title, desc, alt, to: { site, bluesky, instagram, facebook }, say: { bluesky, instagram, facebook },
//          when: 'draft' | 'date' | 'queue', at: 'YYYY-MM-DDTHH:MM', queue: id, done: { channel: link }, fail: { channel: { n, why } },
//          film: { secs, size } when it's posted as a video (its files: see videoFiles) }
// queues: { id, name, days: [0-6], times: ['HH:MM'], paused, last: the last slot that was used (ISO) }
const POST = 'Today in Emoji Comics: {storytitle}, part {part}\n{link}\n#emojicomics #emoji #comics #elit #DH #creativecoding';
export const SAY = { bluesky: POST, instagram: POST, facebook: POST, email: 'New in Emojicomics: {storytitle} {number}\n{link}' };   // an email's first line is its subject
export const fresh = () => ({
  v: 1, zone: 'America/New_York', paused: false, stories: [], items: [], posted: [], log: [], accounts: {},
  queues: [{ id: 'main', name: 'Main queue', days: [1, 3, 5], times: ['09:00'], paused: false, last: new Date().toISOString() }],
  say: { ...SAY }
});

// ---- Dates, in the time zone of the panel ----
export function local(date, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(date).map(q => [q.type, q.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, dow: DAYS.indexOf(p.weekday.slice(0, 3)) };
}
export function instant(text, zone) {   // 'YYYY-MM-DDTHH:MM' there, as a date; a time skipped by daylight saving becomes the one after it
  const want = Date.parse(text + 'Z'); let t = want;
  for (let i = 0; i < 3; i++) { const l = local(new Date(t), zone), d = want - Date.parse(`${l.day}T${l.time}Z`); if (!d) break; t += d; }
  return new Date(t);
}
const addDay = (day, n) => new Date(Date.parse(day + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);
// the times of a queue after one date, up to another
export function* slots(q, after, until, zone) {
  if (!q.days.length || !q.times.length) return;
  for (let day = local(after, zone).day, i = 0; i < 800; i++, day = addDay(day, 1)) {
    if (!q.days.includes(new Date(day + 'T12:00Z').getUTCDay())) continue;
    for (const time of [...q.times].sort()) { const t = instant(`${day}T${time}`, zone); if (t > until) return; if (t > after) yield t; }
  }
}
// when each item will go out: a Map from its id to a date
export function forecast(state, now = new Date()) {
  const out = new Map();
  for (const i of state.items) if (i.when === 'date' && i.at) out.set(i.id, instant(i.at, state.zone));
  for (const q of state.queues) {
    if (q.paused) continue;
    const list = state.items.filter(i => i.when === 'queue' && i.queue === q.id), s = slots(q, new Date(Math.max(Date.parse(q.last) || 0, now - 36e5)), new Date(+now + 7e10), state.zone);
    for (const i of list) { const { value } = s.next(); if (!value) break; out.set(i.id, value); }
  }
  return out;
}
// when the website gets its next comic, or null. The timer keeps it in next.json, for the line "Next issue" of the site
export function nextIssue(state, now = new Date()) {
  if (state.paused) return null;
  const at = [...forecast(state, now)].filter(([id, t]) => { const i = state.items.find(i => i.id === id); return t > now && i.to.site && !(i.done && i.done.site); }).map(e => +e[1]);
  return at.length ? new Date(Math.min(...at)).toISOString() : null;
}
// what has to go out now; uses up the slots of the queues. A slot with nothing in the queue is lost
export function due(state, now = new Date()) {
  const out = state.paused ? [] : state.items.filter(i => i.when === 'date' && i.at && instant(i.at, state.zone) <= now).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  for (const q of state.queues) {
    const passed = [...slots(q, new Date(q.last), now, state.zone)];
    if (!passed.length) continue;
    q.last = passed[passed.length - 1].toISOString();
    const i = !state.paused && !q.paused && state.items.find(i => i.when === 'queue' && i.queue === q.id);
    if (i) { i.when = 'date'; i.at = (l => `${l.day}T${l.time}`)(local(passed[passed.length - 1], state.zone)); out.push(i); }   // from here on, it has a date
  }
  return out;
}

// whether some place still waits for it, and it can still be tried
export const open = i => Object.keys(CHANNELS).some(c => i.to[c] && !(i.done && i.done[c]) && !(i.fail && i.fail[c] && i.fail[c].n > 2));
// what the timer (timer.mjs) does next: 'go' publishes now, a number is the milliseconds until then, null is nothing planned.
// After the job ran (ran: when it started), what it left is tried again in 15 minutes
export function next(state, now = new Date(), ran = null) {
  if (state.paused) return null;
  const soon = [...forecast(state, now)].filter(([id, t]) => t > now && open(state.items.find(i => i.id === id))).map(e => e[1] - now);
  const late = due(structuredClone(state), now).filter(open).map(i => instant(i.at, state.zone));
  if (late.some(t => !ran || t > ran)) return 'go';
  if (late.length) soon.push(9e5);
  return soon.length ? Math.min(...soon) : null;
}

// the videos of a comic, in the private repository: vertical for Instagram and Facebook, with its cover, and as drawn for Bluesky
export const videoFiles = id => ({ tall: `videos/${id}-tall.mp4`, wide: `videos/${id}-wide.mp4`, cover: `videos/${id}-cover.jpg` });
// Instagram and Facebook take them from the website, where they stay until the comic is posted everywhere
export const hosted = name => ({ tall: `videos/${name}.mp4`, cover: `videos/${name}.jpg` });

// ---- The website ----
const MARK = /\/\*series\*\/([\s\S]*?)\/\*end\*\//;
// each comic is [its file, its day, its number]. The number is its place among all the comics ever published, whatever its story, and never changes
export const nextNumber = series => Math.max(0, ...series.flatMap(s => s.comics.map(c => c[2] || 0))) + 1;
export const numbered = series => { for (const c of series.flatMap(s => s.comics).filter(c => !c[2]).sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)) c[2] = nextNumber(series); return series; };
export const readSeries = index => { const m = MARK.exec(index); if (!m) throw new Error('The list of comics was not found in the website'); return numbered(JSON.parse(m[1])); };
export const writeSeries = (index, series) => index.replace(MARK, () => `/*series*/[\n${series.map(s => '    ' + JSON.stringify(s).replace(/</g, '\\u003c')).join(',\n')}\n  ]/*end*/`);
export const slug = story => '#' + story.toLowerCase().replace(/\s+/g, '-');
export const link = (story, part) => `${SITE}/${slug(story)}/${part}`;
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = t => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// a comic saved with Emoji Comics Builder, or one already published, with the title and tags of its page
export function dress(html, { name, title, desc, alt, day, story, part }) {
  const at = html.indexOf('<title>'), to = html.indexOf('<style>');
  if (at < 0 || to < at) throw new Error('This file was not saved with Emoji Comics Builder');
  const year = Math.max(2027, +day.slice(0, 4)), url = `${SITE}/comics/${name}.html`, img = `${SITE}/images/${name}.png`, t = esc(title), d = esc(desc), a = esc(alt);
  const { li = '' } = wordsIn(html, NAMES) || {}, cc = li && `CC ${li.toUpperCase()} 4.0`, deed = `https://creativecommons.org/licenses/${li}/4.0/`;   // the license chosen in the tool, if any
  const tags = `<title>${t} | Emoji Comics</title>
<meta name="description" content="${d}">
<meta name="author" content="Leonardo Flores">
<meta name="copyright" content="© ${year} Leonardo Flores${cc && `, ${cc}`}">
${li && `<link rel="license" href="${deed}">\n`}<meta name="keywords" content="comics, webcomics, digital literature, electronic literature, creative coding">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article">
<meta property="article:published_time" content="${day}">
<meta property="article:section" content="${esc(story)}, part ${part}">
<meta property="og:site_name" content="Emoji Comics">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${a}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${img}">
`;
  const head = html.slice(0, at).replace(/<!-- “[^\n]*” © [^\n]*-->\n/, '').replace('<html lang="en">\n', () => `<html lang="en">\n<!-- “${String(title).replace(/--+|[<>]/g, '-')}” © ${year} Leonardo Flores (https://leonardoflores.net)${cc && `, ${cc} (${deed})`} -->\n`);
  return readable(head + tags + html.slice(to), title, NAMES);   // with its words, for screen readers
}
// the picture of a comic, in words: its panels in order, with the emoji and who says what
export function describe(html) {
  const { panels } = wordsIn(html, NAMES), n = panels.length, count = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] || n, end = t => /[.!?…]["”’)]?$/.test(t) ? t : t + '.';
  return [`A ${count}-panel comic with emoji characters.`, ...panels.map(({ cast, lines }, i) => [`Panel ${i + 1}:`, ...(cast.length ? [end(cast.join('; '))] : []), ...lines.map(([how, t]) => end(`${how}: ${t}`))].join(' '))].join(' ');
}
export function undress(html) {   // the title, description and picture description of a published comic
  const head = html.slice(0, html.indexOf('<style>')), get = re => { const m = re.exec(head); return m ? unesc(m[1]) : ''; };
  return { title: get(/property="og:title" content="([^"]*)"/), desc: get(/name="description" content="([^"]*)"/), alt: get(/property="og:image:alt" content="([^"]*)"/) };
}
// the RSS feed: the newest 30 comics, with their pictures. files: the changes about to be made, which count before what is on the site
export async function feed(snap, series, files = {}) {
  const times = {}, minute = day => times[day] = (times[day] ?? -1) + 1;   // comics of the same day: a minute apart, in the order of the site
  const all = series.flatMap(s => s.comics.map(([name, day], k) => ({ name, day, part: k + 1, story: s.story, at: new Date(Date.parse(day + 'T05:00Z') + minute(day) * 6e4) })));
  const list = all.sort((a, b) => b.at - a.at).slice(0, 30), items = await Promise.all(list.map(async c => {
    const path = `comics/${c.name}.html`, { title, desc, alt } = undress(files[path] ?? await snap.text(path)), url = esc(link(c.story, c.part));
    const body = `<p><a href="${url}"><img src="${SITE}/images/${c.name}.png" alt="${esc(alt)}"></a></p>${desc ? `<p>${esc(desc)}</p>` : ''}`;
    return `  <item>\n    <title>${esc(title)}</title>\n    <link>${url}</link>\n    <guid isPermaLink="false">${SITE}/comics/${c.name}.html</guid>\n    <pubDate>${c.at.toUTCString()}</pubDate>\n    <category>${esc(c.story)}</category>\n    <description>${esc(body)}</description>\n  </item>\n`;
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Emoji Comics</title>
  <link>${SITE}/</link>
  <description>A creative project to explore comics &amp; emoji on the Web.</description>
  <language>en</language>
  <copyright>© ${list.length ? list[0].day.slice(0, 4) : 2027} Leonardo Flores</copyright>
  <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml"/>
${items.join('')}</channel>
</rss>
`;
}
// the files that change on the site when a comic is published. snap: the site as it is now (see Repo.edit)
export async function publishFiles(snap, item, story, files, day) {
  const index = await snap.text('index.html'), series = readSeries(index);
  let s = series.find(s => s.story === item.story);
  if (!s) { if (!story) throw new Error(`There is no story called ${item.story}`); series.push(s = { title: story.title, story: story.story, emoji: story.emoji, comics: [] }); }
  let n = s.comics.findIndex(c => c[0] === item.name);
  if (n < 0) { if (series.some(o => o.comics.some(c => c[0] === item.name))) throw new Error(`${item.name} is already in another story`); n = s.comics.push([item.name, day, nextNumber(series)]) - 1; delete s.last; if (item.final) s.last = item.name; }   // last: the final comic of the story
  const part = n + 1, number = s.comics[n][2], title = item.title || `${s.title} #${number}`;
  const out = {
    'index.html': writeSeries(index, series),
    [`comics/${item.name}.html`]: dress(files.html, { ...item, title, day: s.comics[n][1], part }),
    [`images/${item.name}.png`]: files.card, [`images/${item.name}.jpg`]: files.jpg
  };
  out['feed.xml'] = await feed(snap, series, out);
  return { part, number, title, storytitle: s.title, files: out };
}
// the part and number each planned comic will have: a Map from its id. They go in the order they will be published: by their times,
// then what has no time yet in its queue, and then the drafts, so a new comic comes last in its story
export function places(state, series, now = new Date()) {
  const when = forecast(state, now), rank = i => when.has(i.id) ? 0 : i.when === 'draft' ? 2 : 1, out = new Map(), parts = {}; let number = nextNumber(series);
  const turn = new Map([...when.keys()].map((id, k) => [id, k]));   // at the same time: as the job takes them (see due)
  const list = state.items.filter(i => i.to.site && !(i.done && i.done.site) && !(i.named && listed(series, i.name))).sort((a, b) => rank(a) - rank(b) || (rank(a) ? 0 : when.get(a.id) - when.get(b.id) || turn.get(a.id) - turn.get(b.id)));
  for (const i of list) { const s = series.find(s => s.story === i.story); parts[i.story] ??= s ? s.comics.length : 0; out.set(i.id, { part: ++parts[i.story], number: number++ }); }
  return out;
}
const listed = (series, name) => series.some(s => s.comics.some(c => c[0] === name));
// a comic's file on the website is called ec and its number. Until it's published, its name follows its place in the plan
export function nameAll(state, series) { const p = places(state, series); for (const i of state.items) if (p.has(i.id)) i.name = 'ec' + p.get(i.id).number; }
// its final name, when the job publishes it (named: it was given). If the job stopped after putting it on the website, it keeps it
export function finalName(state, series, item) {
  if (item.named && listed(series, item.name)) return item.name;
  const name = 'ec' + nextNumber(series), taken = n => listed(series, n) || state.items.some(o => o.id !== item.id && o.named && o.name === n); let n = name, k = 2;
  while (taken(n)) n = `${name}-${k++}`;
  return n;
}
// puts a changed item in the plan: one that enters a queue goes to its end
export function put(state, item) {
  const k = state.items.findIndex(o => o.id === item.id), was = state.items[k]; if (k < 0) return;
  state.items[k] = item;
  if (item.when === 'queue' && (was.when !== 'queue' || was.queue !== item.queue)) state.items.push(...state.items.splice(k, 1));
}
// the words someone wrote for a post, with its number, part and link as marks, so that they are right whenever it's published
export function marked(text, { link, part, number, storytitle }) {
  const plain = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (link) text = text.replace(new RegExp(plain(link) + '(?!\\w)', 'g'), () => '{link}');
  if (storytitle) text = text.replace(new RegExp(plain(storytitle) + `( #?)${number}(?!\\d)`, 'g'), (_, a) => `{storytitle}${a}{number}`);
  return text.replace(new RegExp(`\\b(part )${part}(?!\\d)`, 'gi'), (_, a) => `${a}{part}`);
}
// the words of a post, from the item's own or the usual ones
export const words = (state, item, channel, info) => ((item.say && item.say[channel]) || (state.say[channel] ?? SAY[channel])).replace(/\{(title|desc|link|storytitle|story|part|number)\}/g, (_, k) => String(info[k] ?? '')).replace(/\n{3,}/g, '\n\n').trim();
export const letters = t => [...new Intl.Segmenter().segment(t)].length;

// ---- Bytes and secrets ----
export const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
export const unb64 = t => Uint8Array.from(atob(t.replace(/\s/g, '')), c => c.charCodeAt(0));
const utf = new TextEncoder(), subtle = globalThis.crypto.subtle;
export const ROUNDS = 1000000;
async function keyFrom(secret, salt, rounds) {
  const k = await subtle.importKey('raw', utf.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(text, secret, rounds = ROUNDS) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  return { rounds, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret, salt, rounds), utf.encode(text)))) };
}
export const unseal = async (box, secret) => new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await keyFrom(secret, unb64(box.salt), box.rounds), unb64(box.data)));
// the Bluesky and Instagram keys are locked with the GitHub key, which is long and random, so a few rounds are enough
export const sealAccount = (o, key) => seal(JSON.stringify(o), key, 1000), openAccount = async (box, key) => JSON.parse(await unseal(box, key));

// ---- GitHub: every change is one commit, made again on top of whatever changed in the meantime ----
export class Repo {
  constructor(name, key, api = 'https://api.github.com') { this.base = `${api}/repos/${OWNER}/${name}`; this.key = key; this.name = name; }
  async call(path, { method = 'GET', body, raw } = {}) {
    const r = await fetch(this.base + path, { method, cache: 'no-store', body: body && JSON.stringify(body), headers: { Authorization: 'Bearer ' + this.key, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!r.ok) {
      const e = new Error(r.status === 401 ? 'GitHub did not accept the key. It may have expired' : r.status === 403 || r.status === 404 ? `GitHub did not find this, or the key has no permission for it (${this.name}${path.split('?')[0]})` : `GitHub answered ${r.status} (${this.name}${path.split('?')[0]})`);
      e.status = r.status; throw e;
    }
    return raw ? new Uint8Array(await r.arrayBuffer()) : r.status === 204 ? null : r.json();
  }
  async head() { return (await this.call('/git/ref/heads/main')).object.sha; }
  snap(sha) {
    const bytes = path => this.call(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`, { raw: true }), text = async path => new TextDecoder().decode(await bytes(path));
    return { sha, bytes, text, json: async path => JSON.parse(await text(path)) };
  }
  async now() { return this.snap(await this.head()); }
  // make(snap) gives { path: text, bytes or null (deleted) }, or nothing to leave it as it is
  async edit(message, make) {
    for (let i = 0; ; i++) {
      const snap = await this.now(), files = await make(snap);
      if (!files || !Object.keys(files).length) return snap.sha;
      const { tree } = await this.call('/git/commits/' + snap.sha);
      const entries = await Promise.all(Object.entries(files).map(async ([path, v]) => ({ path, mode: '100644', type: 'blob', sha: v === null ? null : (await this.call('/git/blobs', { method: 'POST', body: typeof v === 'string' ? { content: v, encoding: 'utf-8' } : { content: b64(v), encoding: 'base64' } })).sha })));
      const t = await this.call('/git/trees', { method: 'POST', body: { base_tree: tree.sha, tree: entries } });
      if (t.sha === tree.sha) return snap.sha;
      const c = await this.call('/git/commits', { method: 'POST', body: { message, tree: t.sha, parents: [snap.sha], author: { name: 'Leonardo Flores', email: 'leo-elo@users.noreply.github.com' } } });
      try { await this.call('/git/refs/heads/main', { method: 'PATCH', body: { sha: c.sha, force: false } }); return c.sha; }
      catch (e) { if (i > 4 || e.status !== 422 && e.status !== 409) throw e; await new Promise(r => setTimeout(r, 400 * (i + 1))); }
    }
  }
}
