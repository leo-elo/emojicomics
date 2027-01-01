// made from Emoji Comics Builder by film.sh: change it there, not here
function fitToScreen(o, window = self) {
  const document = window.document, svg = document.querySelector('svg'), parts = [...svg.querySelectorAll('[data-b]')], over = [...svg.querySelectorAll('[data-o]')], bg = svg.querySelector('rect'), edge = o.b && svg.querySelector('[data-edge]'), credit = svg.querySelector('[data-cr]');
  // the panels are lined up by their own edges, and their borders stay as thick as drawn, whatever the size of each panel
  const box = parts.map(p => { const [x, y, w, h] = p.dataset.b.split(' ').map(Number), e = +p.dataset.e || 0; return [x + e, y + e, w - 2 * e, h - 2 * e]; });
  const lines = parts.map(p => [...p.children].filter(c => c.hasAttribute('stroke-width')).map(c => [c, ['stroke-width', 'stroke-dasharray'].filter(a => c.hasAttribute(a)).map(a => [a, c.getAttribute(a).split(' ')])]));
  const W = o.w - 2 * o.m, N = box.length, asp = box.map(b => b[2] / b[3]), plans = [{ h: o.h, ks: box.map(() => 1), tall: Math.max(...box.map(b => b[3])) }], seen = new Set();
  // panels i to j in a row, the last m of them in a pile: how tall it is, and how wide the pile
  const row = (i, j, m) => {
    const one = asp.slice(i, j - m).reduce((a, b) => a + b, 0), pile = 1 / asp.slice(j - m, j).reduce((a, b) => a + 1 / b, 0), free = W - o.g * (j - i - m);
    const h = (free + o.g * (m - 1) * pile) / (one + pile);
    return { i, j, m, h, pw: (h - o.g * (m - 1)) * pile };
  };
  const rows = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j <= N; j++) for (let m = 1; m === 1 || m <= 3 && m < j - i; m++) { const q = row(i, j, m); if (q.h > 0 && q.pw > 0) rows.push(q); }
  // every way to share out the panels; with many panels, the most even one for rows of about each height
  const ways = [], all = (i, way) => { if (i === N) ways.push(way); else for (const q of rows) if (q.i === i) all(q.j, [...way, q]); };
  const hs = rows.map(q => q.h), low = Math.min(...hs), high = Math.max(...hs);
  if (N < 9) all(0, []);
  else for (let t = 0; t <= 30; t++) {
    const goal = low * (high / low) ** (t / 30), best = Array(N + 1).fill(null); best[0] = { c: 0, way: [] };
    for (const q of rows) if (best[q.i]) { const c = best[q.i].c + Math.log(q.h / goal) ** 2 * (q.j - q.i); if (!best[q.j] || c < best[q.j].c - 1e-9) best[q.j] = { c, way: [...best[q.i].way, q] }; }
    const way = best[N] && best[N].way, key = way && way.map(q => q.j + '.' + q.m).join();
    if (way && !seen.has(key)) { seen.add(key); ways.push(way); }
  }
  for (const way of ways) {
    const at = [], ks = []; let y = o.m, tall = 0;
    const put = (n, x, y, k) => { ks.push(k); at.push([x - box[n][0] * k, y - box[n][1] * k, k]); };
    for (const q of way) {
      let x = o.m, v = y;
      for (let n = q.i; n < q.j - q.m; n++) { const k = q.h / box[n][3]; put(n, x, y, k); x += box[n][2] * k + o.g; }
      for (let n = q.j - q.m; n < q.j; n++) { const k = q.pw / box[n][2]; put(n, x, v, k); v += box[n][3] * k + o.g; }
      y += q.h + o.g; tall = Math.max(tall, q.h);
    }
    plans.push({ at, ks, h: y - o.g + o.m, tall });
  }
  const place = () => {
    const w = document.documentElement.clientWidth, h = window.innerHeight, top = (list, f) => list.reduce((a, b) => f(b) > f(a) ? b : a);
    const need = box.map((b, n) => Math.min(11 / o.s[n], 0.95 * Math.min(w / o.w * W / b[2], h / b[3])));   // readable, or as large as this window can show that panel
    const reads = (p, k) => Math.min(...p.ks.map((q, n) => k * q / need[n]));
    for (const p of plans) { p.k = Math.min(w / o.w, h / p.h); p.long = Math.min(w / o.w, h / p.tall); p.even = Math.sqrt(Math.min(...p.ks) / Math.max(...p.ks)); }
    const whole = plans.filter(p => reads(p, p.k) >= 1), long = plans.filter(p => reads(p, p.long) >= 1);
    const p = whole.length ? top(whole, p => p.k * p.k * p.h * (p.at ? p.even : 1.05)) : long.length ? top(long, p => -p.h * p.long) : top(plans, p => reads(p, p.long)), k = whole.length ? p.k : p.long;
    const move = (g, n) => { if (p.at) g.setAttribute('transform', `translate(${p.at[n][0]} ${p.at[n][1]}) scale(${p.at[n][2]})`); else g.removeAttribute('transform'); };
    parts.forEach(move); lines.forEach((l, n) => l.forEach(([c, as]) => as.forEach(([a, v]) => c.setAttribute(a, v.map(q => q / (p.at ? p.at[n][2] : 1)).join(' ')))));
    over.forEach(g => move(g, +g.dataset.o));
    svg.setAttribute('viewBox', `0 0 ${o.w} ${p.h}`); bg.setAttribute('height', p.h); if (edge) edge.setAttribute('height', p.h - o.b);
    if (credit) credit.setAttribute('transform', `translate(0 ${p.h - o.h})`);
    svg.style.cssText = `width:${o.w * k}px;height:${p.h * k}px;margin:${Math.max(0, (h - p.h * k) / 2)}px auto 0`;
  };
  place(); window.addEventListener('resize', place);
}
function tailOf(q, x, y, turn = x < 0 ? 1 : -1) {
  const r1 = v => Math.round(v * 10) / 10, { s, rx, ry } = q, L = Math.hypot(x, y) || 1, ux = x / L, uy = y / L;
  if (q.k === 'speech') {
    const b = Math.min(s * 0.75, rx * 0.5, ry * 0.8), bx = x * 0.55 - uy * b * turn, by = y * 0.55 + ux * b * turn;
    return `<path d="M${r1(-uy * b)} ${r1(ux * b)}Q${r1(bx - uy * b * 0.4)} ${r1(by + ux * b * 0.4)} ${r1(x)} ${r1(y)}Q${r1(bx + uy * b * 0.4)} ${r1(by - ux * b * 0.4)} ${r1(uy * b)} ${r1(-ux * b)}Z"/>`;
  }
  const edge = 1 / Math.hypot(ux / rx, uy / ry) * (q.cloud ? 1.22 : 1.05), room = L - edge;
  return room > 0 ? [[0.18, 0.42], [0.56, 0.29], [0.94, 0.18]].map(([f, r]) => `<circle cx="${r1(ux * (edge + room * f))}" cy="${r1(uy * (edge + room * f))}" r="${r1(s * r)}"/>`).join('') : '';
}
function followTails(svg, tailOf, byHand) {
  const list = [...svg.querySelectorAll('[data-tail]')].map(g => {
    const q = JSON.parse(g.dataset.tail), chain = [], balloon = g.closest('[data-i]'); let n = svg.querySelector(`g[data-i="${q.to}"]`);
    const home = n && n.transform.baseVal.consolidate().matrix, back = balloon.transform.baseVal.consolidate().matrix.inverse();
    while (n && (n = [...n.children].find(c => c.tagName === 'g'))) chain.push(n);   // the emoji's journey, and its motion inside it
    return { g, q, chain, home, back, was: '' };
  }).filter(o => o.home);
  const step = () => {
    if (!list.length || !svg.contains(list[0].g)) return;   // the page was drawn again
    for (const o of list) {
      let m = new DOMMatrix([1, 0, 0, 1, o.home.e, o.home.f]);
      for (const c of o.chain) { const t = getComputedStyle(c).transform; if (t && t !== 'none') m = m.multiply(new DOMMatrix(t)); }
      const { a, b, c, d, e, f } = o.back, x = a * m.e + c * m.f + e, y = b * m.e + d * m.f + f, L = Math.hypot(x, y) || 1, k = Math.max(0, L - o.q.r) / L;
      const now = tailOf(o.q, x * k, y * k, Math.max(-1, Math.min(1, -x / (o.q.rx * 0.6))));   // the curve turns over little by little, under the balloon
      if (now !== o.was) o.g.innerHTML = o.was = now;
    }
    if (!byHand) requestAnimationFrame(step);
  };
  if (byHand) return step;
  step();
}
function mp4Of(parts, conf, W, H, fps) {
  const text = t => [...t].map(c => c.charCodeAt(0)), n2 = v => [v >> 8 & 255, v & 255], n4 = v => [v >>> 24, v >> 16 & 255, v >> 8 & 255, v & 255], zero = n => Array(n).fill(0);
  const box = (name, ...kids) => { const b = kids.flat(); return [...n4(b.length + 8), ...text(name), ...b]; }, full = (name, flags, ...kids) => box(name, n4(flags), ...kids);
  const unit = 512, scale = fps * unit, long = parts.length * unit, grid = [...n4(65536), ...zero(12), ...n4(65536), ...zero(12), ...n4(0x40000000)], avcC = [...new Uint8Array(conf.description.buffer ? conf.description.buffer.slice(conf.description.byteOffset, conf.description.byteOffset + conf.description.byteLength) : conf.description)];
  const c = conf.colorSpace || {}, colr = [{ bt709: 1, smpte170m: 6 }[c.primaries] || 1, { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }[c.transfer] || 1, { bt709: 1, smpte170m: 6 }[c.matrix] || 1], keys = parts.flatMap((p, i) => p.key ? [i + 1] : []);
  const avc1 = box('avc1', zero(6), n2(1), zero(16), n2(W), n2(H), n4(0x480000), n4(0x480000), zero(4), n2(1), zero(32), n2(24), n2(65535), box('avcC', avcC), box('colr', text('nclx'), colr.flatMap(n2), [c.fullRange ? 128 : 0]), box('pasp', n4(1), n4(1)));
  const moov = at => box('moov', full('mvhd', 0, zero(8), n4(scale), n4(long), n4(65536), n2(256), zero(10), grid, zero(24), n4(2)), box('trak',
    full('tkhd', 3, zero(8), n4(1), zero(4), n4(long), zero(8), zero(8), grid, n4(W * 65536), n4(H * 65536)), box('mdia',
      full('mdhd', 0, zero(8), n4(scale), n4(long), n2(0x55c4), zero(2)), full('hdlr', 0, zero(4), text('vide'), zero(12), text('Video'), zero(1)), box('minf', full('vmhd', 1, zero(8)), box('dinf', full('dref', 0, n4(1), full('url ', 1))), box('stbl',
        full('stsd', 0, n4(1), avc1), full('stts', 0, n4(1), n4(parts.length), n4(unit)), full('stss', 0, n4(keys.length), keys.flatMap(n4)), full('stsc', 0, n4(1), n4(1), n4(parts.length), n4(1)), full('stsz', 0, zero(4), n4(parts.length), parts.flatMap(p => n4(p.b.length))), full('stco', 0, n4(1), n4(at)))))));
  const type = box('ftyp', text('isom'), n4(512), text('isomiso2avc1mp41')), head = [...type, ...moov(type.length + moov(0).length + 8)], size = parts.reduce((a, p) => a + p.b.length, 0), out = new Uint8Array(head.length + 8 + size);
  out.set(head); out.set([...n4(size + 8), ...text('mdat')], head.length); let at = head.length + 8; for (const p of parts) { out.set(p.b, at); at += p.b.length; }
  return out;
}
export async function filmOf(html, { tall, secs = 12, tick }) {
  if (!self.VideoEncoder) throw new Error('this browser can\'t make videos. Use a newer one');
  const fps = 30, rate = 7e6, frame = document.createElement('iframe'), plain = html.replace(/<scr[i]pt>[\s\S]*?<\/scr[i]pt>/g, '').replace(/@media \(prefers-reduced-motion[^\n]*/g, ''), fit = /\}\)\((\{"w":[^\n]*\})\);/.exec(html);
  frame.sandbox = 'allow-same-origin'; frame.style.cssText = 'position:fixed;left:0;top:0;width:1080px;height:1350px;max-width:none;max-height:none;border:0;opacity:0;pointer-events:none;z-index:-1'; frame.tabIndex = -1; frame.srcdoc = plain;
  let coder, fail = null;
  try {
    await new Promise(ok => { frame.onload = ok; document.body.append(frame); });
    const win = frame.contentWindow, doc = win.document, svg = doc.querySelector('svg'), back = doc.querySelector('svg > rect').getAttribute('fill');
    if (tall && fit) fitToScreen(JSON.parse(fit[1]), win);
    const [, , w, h] = svg.getAttribute('viewBox').split(' ').map(Number), even = v => 2 * Math.round(v / 2);
    const [W, H, roomH] = tall ? [1080, 1920, 1350] : w > h ? [1920, even(1920 * h / w), 0] : [even(1920 * w / h), 1920, 0], k = Math.min(W / w, (roomH || H) / h), dw = tall ? w * k : W, dh = tall ? h * k : H;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d', { alpha: false });
    // a copy to draw from, with the place of everything that moves written in it
    const moves = [...svg.querySelectorAll('[style*="animation"]')], tails = [...svg.querySelectorAll('[data-tail]')]; moves.forEach((g, i) => g.setAttribute('data-mv', i)); tails.forEach((g, i) => g.setAttribute('data-tl', i));
    const copy = svg.cloneNode(true), twin = moves.map((g, i) => copy.querySelector(`[data-mv="${i}"]`)), tailTwin = tails.map((g, i) => copy.querySelector(`[data-tl="${i}"]`));
    copy.removeAttribute('style'); copy.setAttribute('width', dw); copy.setAttribute('height', dh); copy.setAttribute('preserveAspectRatio', 'none'); copy.querySelectorAll('style').forEach(e => e.remove());
    const words = new XMLSerializer(), draw = async () => {
      const img = new Image(), url = URL.createObjectURL(new Blob([words.serializeToString(copy)], { type: 'image/svg+xml' }));
      try { img.src = url; await img.decode(); ctx.fillStyle = back; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh); } finally { URL.revokeObjectURL(url); }
    };
    twin.forEach(g => { g.style.animation = 'none'; }); await draw();
    const cover = new Uint8Array(await (await new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer());   // everything in its place, as in a PNG
    const acts = doc.getAnimations(), follow = followTails(svg, tailOf, true), parts = []; let conf = null;
    acts.forEach(a => a.pause());
    coder = new VideoEncoder({ output: (c, m) => { if (m && m.decoderConfig && m.decoderConfig.description) conf = m.decoderConfig; const b = new Uint8Array(c.byteLength); c.copyTo(b); parts.push({ b, key: c.type === 'key', t: c.timestamp }); }, error: e => { fail = e; } });
    const set = { codec: 'avc1.640028', width: W, height: H, bitrate: rate, framerate: fps, avc: { format: 'avc' } };
    if (!(await VideoEncoder.isConfigSupported(set)).supported) throw new Error('this browser can\'t make MP4 videos. Use another one');
    coder.configure(set);
    const all = Math.round(secs * fps);
    for (let n = 0; n < all; n++) {
      for (const a of acts) a.currentTime = n * 1000 / fps;
      moves.forEach((g, i) => { twin[i].style.transform = win.getComputedStyle(g).transform; });
      follow(); tails.forEach((g, i) => { tailTwin[i].innerHTML = g.innerHTML; });
      await draw();
      const f = new VideoFrame(cv, { timestamp: Math.round(n * 1e6 / fps), duration: Math.round(1e6 / fps) });
      coder.encode(f, { keyFrame: n % 60 === 0 }); f.close();
      if (fail) throw fail;
      while (coder.encodeQueueSize > 8) await new Promise(ok => setTimeout(ok, 4));
      if (tick) tick((n + 1) / all);
    }
    await coder.flush(); if (fail) throw fail;
    if (!conf || parts.length !== all || parts.some((q, i) => i && q.t <= parts[i - 1].t)) throw new Error('the browser did not make the whole video');
    return { mp4: mp4Of(parts, conf, W, H, fps), cover, size: [W, H] };
  } finally { frame.remove(); if (coder && coder.state !== 'closed') coder.close(); }
}
