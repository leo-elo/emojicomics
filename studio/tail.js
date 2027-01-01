// made from Emoji Comics Builder by film.sh: change it there, not here
// keeps a balloon's tail on its emoji in the panel's preview, where a comic's own scripts are left out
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
matchMedia('(prefers-reduced-motion: reduce)').matches || followTails(document.querySelector('svg'), tailOf);
