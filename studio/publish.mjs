// The publishing job, run by .github/workflows/publish.yml. Its log is public, so it never says what is being published.
import * as L from './lib.mjs';
const env = process.env, key = env.STUDIO_KEY, GH = env.GH_API || undefined, BSKY = env.BSKY_API || 'https://bsky.social', IG = env.IG_API || 'https://graph.facebook.com/v27.0', LIVE = env.LIVE || L.SITE;
const PACE = +(env.PACE || 5000), sleep = ms => new Promise(r => setTimeout(r, ms));
if (!key) { console.log('Not set up yet.'); process.exit(0); }
const site = new L.Repo(L.PUBLIC, key, GH), desk = new L.Repo(L.PRIVATE, key, GH);
const save = change => desk.edit('Publishing job', async snap => { const s = await snap.json('queue.json'), was = JSON.stringify(s); change(s); return JSON.stringify(s) === was ? null : { 'queue.json': JSON.stringify(s, null, 1) + '\n' }; });
const state = () => desk.now().then(s => s.json('queue.json'));
const note = (s, text, bad) => { s.log.unshift({ at: new Date().toISOString(), text, ...(bad ? { bad: true } : {}) }); s.log.length = Math.min(s.log.length, 200); };
async function ask(url, options = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(60000), ...options }), t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {}
  if (!r.ok) throw new Error((j.error && (j.error.error_user_msg || j.error.message)) || j.message || j.error || `It answered ${r.status}`);
  return j;
}
const account = async (s, channel) => { const a = s.accounts[channel]; if (!a || !a.box) throw new Error('The account is not connected'); return L.openAccount(a.box, key); };

// ---- Bluesky ----
async function bskyIn(a) { const s = await ask(BSKY + '/xrpc/com.atproto.server.createSession', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: a.handle, password: a.password }) }); return { ...s, auth: { Authorization: 'Bearer ' + s.accessJwt } }; }
async function bluesky(a, { text, alt, full, jpg, size }, sure) {
  const me = await bskyIn(a), png = full.length < 950000, pic = png ? full : jpg;
  const { blob } = await ask(BSKY + '/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', headers: { ...me.auth, 'Content-Type': png ? 'image/png' : 'image/jpeg' }, body: pic });
  const bytes = t => Buffer.byteLength(t), facets = [];
  for (const m of text.matchAll(/https?:\/\/[^\s]+[^\s.,;:!?)]/g)) facets.push({ index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index + m[0].length)) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) facets.push({ index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index + m[0].length)) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[1] }] });
  await sure();
  const r = await ask(BSKY + '/xrpc/com.atproto.repo.createRecord', { method: 'POST', headers: { ...me.auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: me.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', text, facets, langs: ['en'], createdAt: new Date().toISOString(), embed: { $type: 'app.bsky.embed.images', images: [{ alt, image: blob, ...(size ? { aspectRatio: { width: size[0], height: size[1] } } : {}) }] } } }) });
  return `https://bsky.app/profile/${me.handle || me.did}/post/${r.uri.split('/').pop()}`;
}
// ---- Instagram: it takes the picture from the website, as a JPEG ----
// the key belongs to a business portfolio and opens the accounts it was given. It has to be just one, so that nothing goes to the wrong account
async function igMe(a) {
  const { data = [] } = await ask(`${IG}/me/assigned_instagram_accounts?fields=id,username&access_token=${encodeURIComponent(a.token)}`);
  if (data.length !== 1) throw new Error(data.length ? 'That key opens more than one Instagram account. Make another one for the account of the comics only' : 'That key opens no Instagram account');
  return data[0];
}
async function instagram(a, { text, alt, name }, sure) {
  const me = await igMe(a), id = me.id, form = o => ({ method: 'POST', body: new URLSearchParams({ ...o, access_token: a.token }) });
  const box = await ask(`${IG}/${id}/media`, form({ image_url: `${L.SITE}/images/${name}.jpg`, caption: text, alt_text: alt.slice(0, 1000) }));
  for (let i = 0; ; i++) {
    const { status_code: s, status } = await ask(`${IG}/${box.id}?fields=status_code,status&access_token=${encodeURIComponent(a.token)}`);
    if (s === 'FINISHED') break;
    if (s === 'ERROR' || s === 'EXPIRED' || i > 24) throw new Error('Instagram could not read the picture. ' + (status || ''));
    await sleep(PACE);
  }
  await sure();
  const post = await ask(`${IG}/${id}/media_publish`, form({ creation_id: box.id }));
  return ask(`${IG}/${post.id}?fields=permalink&access_token=${encodeURIComponent(a.token)}`).then(r => r.permalink, () => `https://www.instagram.com/${me.username}/`);
}
// ---- Facebook: the page of the comics. It takes the picture from the website too ----
async function fbPage(a) {
  const { data = [] } = await ask(`${IG}/me/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(a.token)}`);
  if (data.length !== 1) throw new Error(data.length ? 'That key opens more than one Facebook page. Make another one for the page of the comics only' : 'That key opens no Facebook page');
  return data[0];
}
async function facebook(a, { text, alt, name }, sure) {
  const me = await fbPage(a), send = (path, o) => ask(`${IG}/${me.id}/${path}`, { method: 'POST', body: new URLSearchParams({ ...o, access_token: me.access_token }) });
  const pic = await send('photos', { url: `${L.SITE}/images/${name}.jpg`, alt_text_custom: alt.slice(0, 1000), published: 'false' });   // the picture first, and then the post with it
  await sure();
  const { id: post } = await send('feed', { message: text, attached_media: JSON.stringify([{ media_fbid: pic.id }]) });
  return ask(`${IG}/${post}?fields=permalink_url&access_token=${encodeURIComponent(me.access_token)}`).then(r => r.permalink_url || `https://www.facebook.com/${post}`, () => `https://www.facebook.com/${post}`);
}
// ---- Accounts: whether they work. Instagram's and Facebook's keys are tried again every week, to notice if they stop working ----
async function accounts() {
  const s = await state();
  for (const c of L.SOCIAL) {
    const a = s.accounts[c]; if (!a || !a.box) continue;
    const old = a.renewed ? Date.now() - Date.parse(a.renewed) : Infinity;
    if (!a.check && !(c !== 'bluesky' && old > 7 * 864e5)) continue;
    let out;
    try {
      const k = await account(s, c);
      if (c === 'bluesky') out = { who: '@' + (await bskyIn(k)).handle };
      else if (c === 'facebook') out = { who: (await fbPage(k)).name, renewed: new Date().toISOString() };
      else out = { who: '@' + (await igMe(k)).username, renewed: new Date().toISOString() };
      out.bad = undefined;
    } catch (e) { out = { bad: e.message, renewed: new Date(Date.now() - 6.9 * 864e5).toISOString() }; }
    await save(n => { const now = n.accounts[c]; if (!now || now.box.data !== a.box.data) return; Object.assign(now, out); delete now.check; if (out.bad) note(n, `${L.CHANNELS[c]}: ${out.bad}`, true); });
  }
}
// ---- One comic ----
async function send(id) {
  const find = s => s.items.find(i => i.id === id);
  let s = await state(), item = find(s); if (!item) return;
  const day = L.local(L.instant(item.at, s.zone), s.zone).day, snap = await desk.now(), file = (folder, ext) => snap.bytes(`${folder}/${id}.${ext}`);
  const files = { html: new TextDecoder().decode(await file('comics', 'html')), card: await file('cards', 'png'), jpg: await file('pictures', 'jpg') }, full = await file('pictures', 'png');
  const ok = (c, where) => save(n => { const i = find(n); if (!i) return; (i.done ||= {})[c] = where; if (i.fail) delete i.fail[c]; note(n, `${i.name}: published on ${L.CHANNELS[c]}`); });
  const no = (c, e, last) => save(n => { const i = find(n); if (!i) return; const f = (i.fail ||= {})[c] ||= { n: 0 }; f.n = last ? 9 : f.n + 1; f.why = e.message; note(n, `${i.name}: not published on ${L.CHANNELS[c]}. ${e.message}`, true); });
  const wants = c => item.to[c] && !(item.done && item.done[c]) && !(item.fail && item.fail[c] && item.fail[c].n > 2);
  let info;
  if (wants('site')) {
    try {
      await site.edit('Publish a comic', async now => { const r = await L.publishFiles(now, item, s.stories.find(t => t.story === item.story), files, day); info = r; return r.files; });
      await ok('site', L.link(item.story, info.part));
    } catch (e) { await no('site', e); await finish(id); return; }   // the other places wait for the website
  } else if (item.to.site && !(item.done && item.done.site)) { await finish(id); return; }
  else {   // already on the site
    const series = L.readSeries(await (await site.now()).text('index.html')), t = series.find(t => t.story === item.story), n = t ? t.comics.findIndex(c => c[0] === item.name) : -1;
    info = { part: n + 1, title: item.title || (t ? `${t.title} #${n + 1}` : '') };
    if (n < 0) { for (const c of L.SOCIAL) if (wants(c)) await no(c, new Error('The comic is not on the website'), true); await finish(id); return; }
    if (wants('instagram') || wants('facebook')) await site.edit('A picture for sharing', async now => ({ [`images/${item.name}.jpg`]: files.jpg }));
  }
  if (wants('instagram') || wants('facebook') || item.to.site && wants('bluesky')) for (let i = 0; i < 60; i++) {   // until the comic is on the website
    const r = await fetch(`${LIVE}/images/${item.name}.jpg?${Date.now()}`, { cache: 'no-store' }).catch(() => null);
    if (r && r.ok && Buffer.from(await r.arrayBuffer()).equals(Buffer.from(files.jpg))) break;
    await sleep(PACE);
  }
  const what = { ...info, desc: item.desc, story: item.story, link: L.link(item.story, info.part) };
  for (const [c, post] of [['bluesky', bluesky], ['instagram', instagram], ['facebook', facebook]]) {
    if (!wants(c)) continue;
    let sent = false;
    // right before posting, it's marked as sent: if the answer never comes, it isn't posted twice
    const sure = async () => { await save(n => { const i = find(n); (i.fail ||= {})[c] = { n: 9, why: 'It may have been posted: the answer did not arrive. Look there before trying again' }; }); sent = true; };
    try { await ok(c, await post(await account(s, c), { text: L.words(s, item, c, what), alt: item.alt, name: item.name, full, jpg: files.jpg, size: item.size }, sure)); }
    catch (e) { await no(c, sent ? new Error(`${e.message}. Look there before trying again`) : e, sent); }
  }
  await finish(id);
}
// an item leaves the list when every place has it. What failed stays there, for the panel to show
const finish = id => desk.edit('Publishing job', async snap => {
  const s = await snap.json('queue.json'), k = s.items.findIndex(i => i.id === id), i = s.items[k]; if (!i) return null;
  if (Object.keys(L.CHANNELS).some(c => i.to[c] && !(i.done && i.done[c]))) return null;
  s.items.splice(k, 1); s.stories = s.stories.filter(t => !i.to.site || t.story !== i.story);
  s.posted.unshift({ name: i.name, at: new Date().toISOString(), done: i.done }); s.posted.length = Math.min(s.posted.length, 500);
  return { 'queue.json': JSON.stringify(s, null, 1) + '\n', ...Object.fromEntries([['comics', 'html'], ['cards', 'png'], ['pictures', 'png'], ['pictures', 'jpg']].map(([f, e]) => [`${f}/${id}.${e}`, null])) };
});

await accounts();
let ids = [];
await save(s => { ids = L.due(s).filter(L.open).map(i => i.id); });
for (const id of ids) { try { await send(id); } catch (e) { const m = e.message; await save(s => note(s, 'The job stopped: ' + m, true)); process.exitCode = 1; } }
await save(s => { delete s.asked; });
console.log(`Done: ${ids.length}`);
