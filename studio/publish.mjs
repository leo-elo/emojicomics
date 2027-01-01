// The publishing job, run by .github/workflows/publish.yml. Its log is public, so it never says what is being published.
import * as L from './lib.mjs';
const env = process.env, key = env.STUDIO_KEY, GH = env.GH_API || undefined, BSKY = env.BSKY_API || 'https://bsky.social', IG = env.IG_API || 'https://graph.facebook.com/v27.0', VIDEO = env.VIDEO_API || 'https://video.bsky.app', LIVE = env.LIVE || L.SITE;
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
// Bluesky prepares the video before it's posted
async function bskyVideo(me, bytes) {
  const pds = ((me.didDoc && me.didDoc.service) || []).find(s => s.id.endsWith('#atproto_pds')), aud = 'did:web:' + new URL(pds ? pds.serviceEndpoint : BSKY).host;
  const { token } = await ask(`${BSKY}/xrpc/com.atproto.server.getServiceAuth?${new URLSearchParams({ aud, lxm: 'com.atproto.repo.uploadBlob', exp: Math.floor(Date.now() / 1000) + 1800 })}`, { headers: me.auth });
  const r = await fetch(`${VIDEO}/xrpc/app.bsky.video.uploadVideo?${new URLSearchParams({ did: me.did, name: 'comic.mp4' })}`, { signal: AbortSignal.timeout(180000), method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'video/mp4' }, body: bytes });
  const first = await r.json().catch(() => ({})); let j = first.jobStatus || first;
  if (!j.blob && !j.jobId) throw new Error('Bluesky did not take the video. ' + (j.message || j.error || r.status));
  for (let i = 0; !j.blob; i++) {   // one it already had comes back as an error with the video
    if (j.state === 'JOB_STATE_FAILED' || i > 60) throw new Error('Bluesky could not prepare the video. ' + (j.message || j.error || ''));
    await sleep(PACE); j = (await ask(`${VIDEO}/xrpc/app.bsky.video.getJobStatus?jobId=${encodeURIComponent(j.jobId)}`)).jobStatus;
  }
  return j.blob;
}
async function bskyPicture(me, full, jpg) {
  const png = full.length < 950000, pic = png ? full : jpg;
  return (await ask(BSKY + '/xrpc/com.atproto.repo.uploadBlob', { method: 'POST', headers: { ...me.auth, 'Content-Type': png ? 'image/png' : 'image/jpeg' }, body: pic })).blob;
}
async function bluesky(a, { text, alt, full, jpg, size, film }, sure) {
  const me = await bskyIn(a), blob = film ? await bskyVideo(me, film.wide) : await bskyPicture(me, full, jpg), ratio = ([width, height]) => ({ aspectRatio: { width, height } });
  const bytes = t => Buffer.byteLength(t), facets = [];
  for (const m of text.matchAll(/https?:\/\/[^\s]+[^\s.,;:!?)]/g)) facets.push({ index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index + m[0].length)) }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: m[0] }] });
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)/gu)) facets.push({ index: { byteStart: bytes(text.slice(0, m.index)), byteEnd: bytes(text.slice(0, m.index + m[0].length)) }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: m[1] }] });
  await sure();
  const r = await ask(BSKY + '/xrpc/com.atproto.repo.createRecord', { method: 'POST', headers: { ...me.auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ repo: me.did, collection: 'app.bsky.feed.post', record: { $type: 'app.bsky.feed.post', text, facets, langs: ['en'], createdAt: new Date().toISOString(), embed: film ? { $type: 'app.bsky.embed.video', video: blob, alt, ...ratio(film.size) } : { $type: 'app.bsky.embed.images', images: [{ alt, image: blob, ...(size ? ratio(size) : {}) }] } } }) });
  return `https://bsky.app/profile/${me.handle || me.did}/post/${r.uri.split('/').pop()}`;
}
// ---- Instagram: it takes the picture from the website, as a JPEG, or the video, which becomes a reel ----
// the key belongs to a business portfolio and opens the accounts it was given. It has to be just one, so that nothing goes to the wrong account
async function igMe(a) {
  const { data = [] } = await ask(`${IG}/me/assigned_instagram_accounts?fields=id,username&access_token=${encodeURIComponent(a.token)}`);
  if (data.length !== 1) throw new Error(data.length ? 'That key opens more than one Instagram account. Make another one for the account of the comics only' : 'That key opens no Instagram account');
  return data[0];
}
async function instagram(a, { text, alt, name, film }, sure) {
  const me = await igMe(a), id = me.id, form = o => ({ method: 'POST', body: new URLSearchParams({ ...o, access_token: a.token }) });
  const box = await ask(`${IG}/${id}/media`, form(film ? { media_type: 'REELS', video_url: `${L.SITE}/${L.hosted(name).tall}`, cover_url: `${L.SITE}/${L.hosted(name).cover}`, caption: text, share_to_feed: 'true' } : { image_url: `${L.SITE}/images/${name}.jpg`, caption: text, alt_text: alt.slice(0, 1000) }));
  for (let i = 0; ; i++) {
    const { status_code: s, status } = await ask(`${IG}/${box.id}?fields=status_code,status&access_token=${encodeURIComponent(a.token)}`);
    if (s === 'FINISHED') break;
    if (s === 'ERROR' || s === 'EXPIRED' || i > (film ? 72 : 24)) throw new Error(`Instagram could not read the ${film ? 'video' : 'picture'}. ` + (status || ''));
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
async function reel(me, { text, name }, sure) {
  const post = o => ask(`${IG}/${me.id}/video_reels`, { method: 'POST', body: new URLSearchParams({ ...o, access_token: me.access_token }) }), look = f => ask(`${IG}/${id}?fields=${f}&access_token=${encodeURIComponent(me.access_token)}`);
  const { video_id: id, upload_url } = await post({ upload_phase: 'start' });
  await ask(upload_url, { method: 'POST', headers: { Authorization: 'OAuth ' + me.access_token, file_url: `${L.SITE}/${L.hosted(name).tall}` } });
  const until = async (phase, tries) => { for (let i = 0; i < tries; i++) {
    const { status: s = {} } = await look('status'), p = s[phase] || {};
    if (s.video_status === 'error' || s.video_status === 'expired' || p.status === 'error') throw new Error('Facebook could not use the video. ' + [s.uploading_phase, s.processing_phase, s.publishing_phase].map(q => q && q.error && q.error.message).filter(Boolean).join(' '));
    if (/^complete/.test(p.status)) return true;
    await sleep(PACE);
  } return false; };
  if (!await until('uploading_phase', 60)) throw new Error('Facebook took too long to read the video');
  await sure();
  await post({ upload_phase: 'finish', video_id: id, video_state: 'PUBLISHED', description: text });
  await until('publishing_phase', 60);   // it can take a few minutes more; the file is not needed by then
  const url = await look('permalink_url').then(r => r.permalink_url, () => '');
  return url ? new URL(url, 'https://www.facebook.com').href : `https://www.facebook.com/reel/${id}`;
}
async function facebook(a, { text, alt, name, film }, sure) {
  const me = await fbPage(a);
  if (film) return reel(me, { text, name }, sure);
  const send = (path, o) => ask(`${IG}/${me.id}/${path}`, { method: 'POST', body: new URLSearchParams({ ...o, access_token: me.access_token }) });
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
    let out, mail = true;
    try {
      const k = await account(s, c);
      if (c === 'bluesky') { const me = await bskyIn(k); out = { who: '@' + me.handle }; mail = me.emailConfirmed !== false; }
      else if (c === 'facebook') out = { who: (await fbPage(k)).name, renewed: new Date().toISOString() };
      else out = { who: '@' + (await igMe(k)).username, renewed: new Date().toISOString() };
      out.bad = undefined;
    } catch (e) { out = { bad: e.message, renewed: new Date(Date.now() - 6.9 * 864e5).toISOString() }; }
    await save(n => { const now = n.accounts[c]; if (!now || now.box.data !== a.box.data) return; Object.assign(now, out); delete now.check; if (out.bad) note(n, `${L.CHANNELS[c]}: ${out.bad}`, true); else if (!mail) note(n, 'Bluesky: the email of the account is not confirmed, so Bluesky will not take videos', true); });
  }
}
// ---- One comic ----
async function send(id) {
  const find = s => s.items.find(i => i.id === id);
  let s = await state(), item = find(s); if (!item) return;
  const day = L.local(L.instant(item.at, s.zone), s.zone).day, snap = await desk.now(), file = (folder, ext) => snap.bytes(`${folder}/${id}.${ext}`);
  const files = { html: new TextDecoder().decode(await file('comics', 'html')), card: await file('cards', 'png'), jpg: await file('pictures', 'jpg') }, full = await file('pictures', 'png');
  const film = item.film && { size: item.film.size, ...Object.fromEntries(await Promise.all(Object.entries(L.videoFiles(id)).map(async ([k, path]) => [k, await snap.bytes(path)]))) };
  const ok = (c, where) => save(n => { const i = find(n); if (!i) return; (i.done ||= {})[c] = where; if (i.fail) delete i.fail[c]; note(n, `${i.name}: published on ${L.CHANNELS[c]}`); });
  const no = (c, e, last) => save(n => { const i = find(n); if (!i) return; const f = (i.fail ||= {})[c] ||= { n: 0 }; f.n = last ? 9 : f.n + 1; f.why = e.message; note(n, `${i.name}: not published on ${L.CHANNELS[c]}. ${e.message}`, true); });
  const wants = c => item.to[c] && !(item.done && item.done[c]) && !(item.fail && item.fail[c] && item.fail[c].n > 2);
  const meta = wants('instagram') || wants('facebook'), host = film && meta ? Object.fromEntries(Object.entries(L.hosted(item.name)).map(([k, path]) => [path, film[k]])) : {};
  let info;
  if (wants('site')) {
    try {
      await site.edit('Publish a comic', async now => { const r = await L.publishFiles(now, item, s.stories.find(t => t.story === item.story), files, day); info = r; return { ...r.files, ...host }; });
      await ok('site', L.link(item.story, info.part));
    } catch (e) { await no('site', e); await finish(id); return; }   // the other places wait for the website
  } else if (item.to.site && !(item.done && item.done.site)) { await finish(id); return; }
  else {   // already on the site
    const series = L.readSeries(await (await site.now()).text('index.html')), t = series.find(t => t.story === item.story), n = t ? t.comics.findIndex(c => c[0] === item.name) : -1;
    info = { part: n + 1, title: item.title || (t ? `${t.title} #${n + 1}` : ''), storytitle: t ? t.title : '' };
    if (n < 0) { for (const c of L.SOCIAL) if (wants(c)) await no(c, new Error('The comic is not on the website'), true); await finish(id); return; }
    if (meta) await site.edit('A picture for sharing', async now => ({ [`images/${item.name}.jpg`]: files.jpg, ...host }));
  }
  const live = async (path, bytes) => { const r = await fetch(`${LIVE}/${path}?${Date.now()}`, { cache: 'no-store' }).catch(() => null); return r && r.ok && Buffer.from(await r.arrayBuffer()).equals(Buffer.from(bytes)); };
  if (meta || item.to.site && wants('bluesky')) for (let i = 0; i < 60; i++) {   // until the comic is on the website
    if ((await Promise.all(Object.entries({ [`images/${item.name}.jpg`]: files.jpg, ...host }).map(e => live(...e)))).every(Boolean)) break;
    await sleep(PACE);
  }
  const what = { ...info, desc: item.desc, story: item.story, link: L.link(item.story, info.part) };
  for (const [c, post] of [['bluesky', bluesky], ['instagram', instagram], ['facebook', facebook]]) {
    if (!wants(c)) continue;
    let sent = false;
    // right before posting, it's marked as sent: if the answer never comes, it isn't posted twice
    const sure = async () => { await save(n => { const i = find(n); (i.fail ||= {})[c] = { n: 9, why: 'It may have been posted: the answer did not arrive. Look there before trying again' }; }); sent = true; };
    try { await ok(c, await post(await account(s, c), { text: L.words(s, item, c, what), alt: item.alt, name: item.name, full, jpg: files.jpg, size: item.size, film }, sure)); }
    catch (e) { await no(c, sent ? new Error(`${e.message}. Look there before trying again`) : e, sent); }
  }
  await finish(id);
}
// an item leaves the list when every place has it. What failed stays there, for the panel to show
const finish = async id => { let gone = null; await desk.edit('Publishing job', async snap => {
  gone = null; const s = await snap.json('queue.json'), k = s.items.findIndex(i => i.id === id), i = s.items[k]; if (!i) return null;
  if (Object.keys(L.CHANNELS).some(c => i.to[c] && !(i.done && i.done[c]))) return null;
  if (i.film) gone = i.name;
  s.items.splice(k, 1); s.stories = s.stories.filter(t => !i.to.site || t.story !== i.story);
  s.posted.unshift({ name: i.name, at: new Date().toISOString(), done: i.done }); s.posted.length = Math.min(s.posted.length, 500);
  return { 'queue.json': JSON.stringify(s, null, 1) + '\n', ...Object.fromEntries([['comics', 'html'], ['cards', 'png'], ['pictures', 'png'], ['pictures', 'jpg']].map(([f, e]) => [`${f}/${id}.${e}`, null])), ...(i.film ? Object.fromEntries(Object.values(L.videoFiles(id)).map(f => [f, null])) : {}) };
});
  if (gone) await site.edit('Videos already posted', async now => {   // only the ones that are there
    const all = Object.values(L.hosted(gone)), there = await Promise.all(all.map(p => now.bytes(p).then(() => true, e => { if (e.status === 404) return false; throw e; })));
    return Object.fromEntries(all.filter((p, k) => there[k]).map(p => [p, null]));
  }).catch(e => console.log('The videos stay on the website.'));
};

await accounts();
let ids = [];
await save(s => { ids = L.due(s).filter(L.open).map(i => i.id); });
for (const id of ids) { try { await send(id); } catch (e) { const m = e.message; await save(s => note(s, 'The job stopped: ' + m, true)); process.exitCode = 1; } }
await save(s => { delete s.asked; });
console.log(`Done: ${ids.length}`);
