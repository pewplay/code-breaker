// ================================================================
//  CODE BREAKER — PewPlay
//  @bg #2a1c12
//  @accent #ffcc33
//  @files art.js
//  Indovina il codice segreto di colori in dieci tentativi.
//  Pioli neri = colore e posto giusti, bianchi = colore giusto.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store } = PP;
  const A = PP.art;

  const GAME_ID = 'code-breaker';
  const LEVELS = [
    { label: 'Easy', desc: '4 pegs, 6 colours, no repeats', len: 4, cols: 6, rep: false },
    { label: 'Classic', desc: '4 pegs, 6 colours, repeats allowed', len: 4, cols: 6, rep: true },
    { label: 'Hard', desc: '5 pegs, 8 colours, repeats allowed', len: 5, cols: 8, rep: true },
  ];
  const TRIES = 10;
  const PEG = ['#e8463c', '#2f7fe0', '#f2c43a', '#3cbf63', '#a65ee0', '#f08a2e', '#f4f1ea', '#1f2126'];

  let lv = 1;
  let secret, guesses, cur, over, won, revealT, time, flashRow;
  let geo = {}, btns = {};

  function start() {
    const L = LEVELS[lv];
    secret = [];
    while (secret.length < L.len) { const c = Math.floor(Math.random() * L.cols); if (L.rep || !secret.includes(c)) secret.push(c); }
    guesses = []; cur = new Array(L.len).fill(-1); over = false; won = false; revealT = 0; time = 0; flashRow = -1;
    store.set('played', store.get('played', 0) + 1);
  }
  function score(g) {
    let black = 0, white = 0;
    const s = secret.slice(), gg = g.slice();
    for (let i = 0; i < g.length; i++) if (gg[i] === s[i]) { black++; s[i] = gg[i] = -9; }
    for (let i = 0; i < g.length; i++) if (gg[i] >= 0) { const j = s.indexOf(gg[i]); if (j >= 0) { white++; s[j] = -9; } }
    return { black, white };
  }
  function submit() {
    if (over || cur.includes(-1)) { sfx.tone(170, 0.06, 'square', 0.04); return; }
    if (!LEVELS[lv].rep && new Set(cur).size < cur.length) { PP.floatText('No repeated colours in Easy', PP.W / 2, geo.py - 20, '#ffd0c0', 14); return; }
    const r = score(cur);
    guesses.push({ g: cur.slice(), ...r });
    flashRow = guesses.length - 1;
    cur = new Array(LEVELS[lv].len).fill(-1);
    for (let k = 0; k < r.black + r.white; k++) setTimeout(() => sfx.tone(k < r.black ? 760 : 560, 0.05, 'triangle', 0.08), 120 + k * 110);
    if (r.black === secret.length) return finish(true);
    if (guesses.length >= TRIES) return finish(false);
  }
  function finish(ok) {
    over = true; won = ok; revealT = 0.001;
    const st = store.get(`st-${lv}`, { w: 0, g: 0, best: 0 });
    st.g++;
    let rec = false;
    if (ok) { st.w++; rec = !st.best || guesses.length < st.best; if (rec) st.best = guesses.length; }
    store.set(`st-${lv}`, st);
    setTimeout(() => (ok ? sfx.win() : sfx.lose()), 500);
    if (ok) PP.burst(PP.W / 2, geo.sy + geo.peg, PEG.slice(0, 6), 60, 420, 5, 1.4, 300);
    PP.game.overDelay = 1600;
    PP.result({ title: ok ? 'Code cracked!' : 'Out of guesses', score: ok ? guesses.length : '—', label: ok ? (guesses.length === 1 ? 'guess' : 'guesses') : 'the code is revealed on the board', record: rec && st.w > 1,
      stats: [{ label: 'Best', value: st.best || '–' }, { label: 'Wins', value: `${st.w}/${st.g}` }] });
  }

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 56, L = LEVELS[lv];
    const side = W / H > 1.25;
    const palH = side ? 0 : 130;
    const rows = TRIES + 1;                         // tentativi + riga segreta
    const peg = Math.floor(Math.min((H - top - palH - 30) / (rows * 1.32), (side ? W * 0.55 : W - 40) / ((L.len + 2.4) * 1.45), 44));
    const bw = peg * (L.len * 1.45 + 3.2), bh = peg * rows * 1.32 + peg * 0.8;
    const bx = side ? W / 2 - bw / 2 - peg * 3 : W / 2 - bw / 2, by = top + (H - top - palH - bh) / 2;
    geo = { W, H, peg, bw, bh, bx, by, side, rowH: peg * 1.32, sy: by + peg * 0.5, py: side ? 0 : H - palH + 6 };
  }
  // riga 0 = segreto in alto; i tentativi dal basso verso l'alto
  const rowY = k => geo.by + geo.bh - geo.peg * 0.5 - (k + 0.5) * geo.rowH;
  const slotX = i => geo.bx + geo.peg * 1.3 + i * geo.peg * 1.45 + geo.peg * 0.5;

  function hole(ctx, x, y, r) {
    const g = ctx.createRadialGradient(x, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, '#1d1008'); g.addColorStop(1, '#5a361a');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,170,.25)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y + 0.5, r, 0.2, Math.PI - 0.2); ctx.stroke();
  }
  function peg(ctx, x, y, r, c) {
    A.shadow(ctx, x + r * 0.15, y + r * 0.35, r * 0.95, r * 0.6, 0.5);
    A.ball(ctx, x, y, r, PEG[c], { light: c === 7 ? 0.35 : 0.5 });
  }

  function draw(ctx, W, H) {
    layout();
    A.fillTex(ctx, 'leather', { color: '#3a2416', seed: 5 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const L = LEVELS[lv], { bx, by, bw, bh, peg: p } = geo;
    A.drop(ctx, 26, 12, 0.6, () => { ctx.fillStyle = '#8a5a33'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18); ctx.fill(); });
    ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18); ctx.clip();
    A.fillTex(ctx, 'wood', { color: '#a36a3a', dark: '#6b3d1a', rings: 18, seed: 91, warp: 0.6 }, bx, by, bw, bh);
    const sh = ctx.createLinearGradient(bx, 0, bx + bw, 0); sh.addColorStop(0, 'rgba(0,0,0,.2)'); sh.addColorStop(0.5, 'rgba(255,230,200,.1)'); sh.addColorStop(1, 'rgba(0,0,0,.25)');
    ctx.fillStyle = sh; ctx.fillRect(bx, by, bw, bh);
    ctx.restore();
    if (!secret) return;
    // scomparto del codice segreto con coperchio
    const sy = geo.sy + p * 0.5;
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.roundRect(slotX(0) - p * 0.8, sy - p * 0.75, (L.len - 1) * p * 1.45 + p * 1.6, p * 1.5, 10); ctx.fill();
    for (let i = 0; i < L.len; i++) { hole(ctx, slotX(i), sy, p * 0.42); }
    const open = clamp(revealT * 2, 0, 1);
    for (let i = 0; i < L.len; i++) if (open > 0) peg(ctx, slotX(i), sy, p * 0.48, secret[i]);
    if (open < 1) {
      const cw = (L.len - 1) * p * 1.45 + p * 1.7, cx = slotX(0) - p * 0.85;
      ctx.save(); ctx.translate(cx + cw * open, 0);
      A.panel(ctx, 0, sy - p * 0.8, cw, p * 1.6, 10, '#5b3a1f', { depth: 3 });
      PP.text('?', cw / 2, sy, p * 0.9, 'rgba(255,220,160,.7)', 'center', 900);
      ctx.restore();
    }
    // righe dei tentativi
    for (let k = 0; k < TRIES; k++) {
      const y = rowY(k), g = guesses[k], active = k === guesses.length && !over;
      if (active) { ctx.fillStyle = 'rgba(255,214,102,.16)'; ctx.beginPath(); ctx.roundRect(bx + 6, y - geo.rowH / 2 + 2, bw - 12, geo.rowH - 4, 10); ctx.fill(); }
      PP.text(`${k + 1}`, bx + p * 0.55, y, p * 0.38, 'rgba(255,230,190,.45)', 'center', 800);
      for (let i = 0; i < L.len; i++) {
        const x = slotX(i);
        hole(ctx, x, y, p * 0.28);
        const c = g ? g.g[i] : active ? cur[i] : -1;
        if (c >= 0) peg(ctx, x, y, p * 0.45, c);
      }
      // pioli di risposta
      const fx = slotX(L.len - 1) + p * 1.15, n = L.len, colsN = Math.ceil(n / 2);
      for (let j = 0; j < n; j++) {
        const x = fx + (j % colsN) * p * 0.42, yy = y + (j < colsN ? -1 : 1) * p * 0.2;
        hole(ctx, x, yy, p * 0.12);
        if (g) {
          const shown = k === flashRow ? Math.floor(flashT * 9) : n;
          if (j < Math.min(shown, g.black + g.white)) { const col = j < g.black ? '#16161a' : '#f6f3ea'; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, yy, p * 0.15, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = j < g.black ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.3)'; ctx.lineWidth = 1; ctx.stroke(); }
        }
      }
    }
    // tavolozza
    btns.colors = [];
    const n = L.cols, pr = geo.side ? p * 0.62 : Math.min(p * 0.75, (W - 40) / (n * 2.5 + 3));
    const across = !geo.side;
    for (let c = 0; c < n; c++) {
      const x = across ? W / 2 - ((n - 1) * pr * 2.5) / 2 + c * pr * 2.5 : bx + bw + 40 + (c % 2) * pr * 2.5,
        y = across ? geo.py + pr * 1.4 : by + p * 1.5 + Math.floor(c / 2) * pr * 2.5;
      peg(ctx, x, y, pr, c);
      btns.colors.push({ x: x - pr * 1.2, y: y - pr * 1.2, w: pr * 2.4, h: pr * 2.4, c });
    }
    if (across) {
      const yy = geo.py + pr * 2.8 + 8;
      btns.check = A.button(ctx, W / 2 + 6, yy, 130, 44, 'Check', { primary: true, color: '#ffcc33', disabled: over || cur.includes(-1) });
      btns.clear = A.button(ctx, W / 2 - 136, yy, 130, 44, 'Clear', { disabled: over || cur.every(v => v < 0) });
    } else {
      const chkX = bx + bw + 30, chkY = by + p * 1.5 + Math.ceil(n / 2) * pr * 2.5 + 10;
      btns.check = A.button(ctx, chkX, chkY, Math.max(110, pr * 5), 44, 'Check', { primary: true, color: '#ffcc33', disabled: over || cur.includes(-1) });
      btns.clear = A.button(ctx, chkX, chkY + 52, Math.max(110, pr * 5), 38, 'Clear', { disabled: over || cur.every(v => v < 0) });
    }
    PP.drawFx();
    PP.text(`Guess ${Math.min(guesses.length + 1, TRIES)} of ${TRIES}`, 14, 24, 16, '#fff', 'left', 800);
    PP.text(`${L.label} · ${L.len} pegs · ${L.cols} colours`, 14, 44, 11.5, 'rgba(255,255,255,.7)', 'left', 650);
    A.grain(ctx, W, H, 0.04);
  }

  // ── INPUT ───────────────────────────────────────
  function addColor(c) {
    const i = cur.indexOf(-1);
    if (i < 0) return;
    cur[i] = c; sfx.tone(400 + c * 40, 0.04, 'triangle', 0.07);
  }
  function pointerDown(p) {
    if (!secret || over) return;
    if (A.hit(p, btns.check)) return submit();
    if (A.hit(p, btns.clear)) { cur.fill(-1); return; }
    const b = (btns.colors || []).find(q => A.hit(p, q));
    if (b) return addColor(b.c);
    // tocco su un buco della riga attiva: svuota quella posizione
    const y = rowY(guesses.length);
    for (let i = 0; i < cur.length; i++) if (Math.hypot(p.x - slotX(i), p.y - y) < geo.peg * 0.7) { cur[i] = -1; sfx.tone(300, 0.03, 'sine', 0.05); return; }
  }
  function keyDown(code) {
    if (!secret || over) return;
    if (/^Digit[1-8]$/.test(code)) { const c = +code.slice(5) - 1; if (c < LEVELS[lv].cols) addColor(c); }
    else if (code === 'Backspace') { const i = cur.lastIndexOf ? (() => { for (let k = cur.length - 1; k >= 0; k--) if (cur[k] >= 0) return k; return -1; })() : -1; if (i >= 0) cur[i] = -1; }
    else if (code === 'Enter' || code === 'Space') submit();
  }
  let flashT = 1;
  function update(dt) {
    if (!secret) return;
    time += dt;
    if (flashRow >= 0) { flashT = Math.min(1, flashT + dt); }
    if (revealT) revealT += dt;
  }
  const _submit = submit;
  submit = function () { flashT = 0; _submit(); }; // eslint-disable-line no-func-assign

  function demo(n) {
    start();
    const tries = [0, 4, 6, 2][n];
    for (let k = 0; k < tries; k++) { cur = secret.map((c, i) => (Math.random() < 0.4 ? c : (c + 1 + i) % LEVELS[lv].cols)); if (!LEVELS[lv].rep) cur = [...new Set(cur)]; while (cur.length < secret.length) cur.push([...Array(LEVELS[lv].cols).keys()].find(c => !cur.includes(c))); const r = score(cur); if (r.black === secret.length) cur[0] = (cur[0] + 1) % 6; guesses.push({ g: cur.slice(), ...score(cur) }); }
    cur = new Array(LEVELS[lv].len).fill(-1); if (n === 1) { cur[0] = 2; cur[1] = 0; }
    flashRow = -1;
    if (n === 2) { guesses.push({ g: secret.slice(), black: secret.length, white: 0 }); over = true; won = true; revealT = 2; }
  }

  function icon(c, S) {
    A.fillTex(c, 'wood', { color: '#a36a3a', dark: '#6b3d1a', rings: 12, seed: 91 }, 0, 0, S, S);
    const r = S * 0.08;
    [[2, 0, 1, 3], [2, 4, 1, 5], [2, 5, 1, 0]].forEach((row, k) => row.forEach((col, i) => peg(c, S * 0.18 + i * r * 2.6, S * 0.25 + k * r * 3, r, col)));
    for (let j = 0; j < 4; j++) { c.fillStyle = j < 3 ? '#16161a' : '#f6f3ea'; c.beginPath(); c.arc(S * 0.82 + (j % 2) * r * 0.9, S * 0.78 + Math.floor(j / 2) * r * 0.9, r * 0.32, 0, 7); c.fill(); }
  }

  PP.run({
    id: GAME_ID,
    title: 'Code Breaker',
    intro: 'Crack the secret colour code in ten guesses.\nA black peg means right colour in the right place; a white peg means right colour, wrong place.',
    stats: () => { const st = store.get(`st-${lv}`, { w: 0, g: 0, best: 0 }); return [{ label: 'Wins', value: st.w, hi: true }, { label: 'Best', value: st.best || '–' }, { label: 'Games', value: st.g }]; },
    choices: () => [{ label: 'Difficulty', style: 'cards', value: lv, options: LEVELS, onChange: i => { lv = i; store.set('lv', i); PP.showMain(); } }],
    pauseText: () => `Guess ${guesses.length + 1} of ${TRIES}`,
    init() { lv = store.get('lv', 1); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
