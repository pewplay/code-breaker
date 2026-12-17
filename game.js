'use strict';
/* Code Breaker by PewPlay — original PewPlay game, revised shell.
   Kept from the original: Easy/Classic/Hard codes (4 pegs 6 colours no
   repeats / repeats allowed / 5 pegs 8 colours), ten guesses, black and
   white feedback pegs, the wooden board and peg colours, and the saved
   keys (code-breaker:lv/st-0/st-1/st-2/played/muted).
   New (owner request 12/12, "per due"): a duel where each side hides a
   code for the other and the fewest guesses wins — vs Computer (with a
   solver that guesses your code), 2 players on one device with
   pass-the-device code setting, and Online in the common lobby.
   Equal attempts are guaranteed: cracking the code gives your rival
   one last guess to tie. Every colour also carries a symbol
   (circle/triangle/diamond/square/star/cross/moon/heart), so play
   never depends on colour alone.
   Turn-based online: the host validates codes and guesses and
   broadcasts the state; codes are never sent to the guest before the
   reveal. No realtime netcode (no pewplay-net.js, no lag rule)
   because latency cannot change a guess. Rematch swaps who guesses
   first. Every relay event carries k: type in its payload. */
(function () {
  var GAME_ID = 'code-breaker';
  var TRIES = 10;
  var LEVELS = [
    { label: 'Easy', len: 4, cols: 6, rep: false },
    { label: 'Classic', len: 4, cols: 6, rep: true },
    { label: 'Hard', len: 5, cols: 8, rep: true }
  ];
  var PEG = ['#e8463c', '#2f7fe0', '#f2c43a', '#3cbf63', '#a65ee0', '#f08a2e', '#f4f1ea', '#1f2126'];
  var SYM = ['●', '▲', '◆', '■', '★', '✚', '☾', '♥'];
  var NAMES = ['Red', 'Blue', 'Yellow', 'Green', 'Violet', 'Orange', 'White', 'Black'];
  var SYMNAMES = ['circle', 'triangle', 'diamond', 'square', 'star', 'cross', 'moon', 'heart'];

  /*ENGINE-START*/
  function scoreGuess(secret, g) {
    var black = 0, white = 0, s = secret.slice(), gg = g.slice(), i, j;
    for (i = 0; i < g.length; i++) if (gg[i] === s[i]) { black++; s[i] = gg[i] = -9; }
    for (i = 0; i < g.length; i++) if (gg[i] >= 0) { j = s.indexOf(gg[i]); if (j >= 0) { white++; s[j] = -9; } }
    return { black: black, white: white };
  }
  function validCode(g, L) {
    if (!g || g.length !== L.len) return false;
    for (var i = 0; i < g.length; i++) if (!(g[i] >= 0 && g[i] < L.cols)) return false;
    if (!L.rep && new Set(g).size !== g.length) return false;
    return true;
  }
  function randomCode(L, rng) {
    rng = rng || Math.random;
    var code = [];
    while (code.length < L.len) {
      var c = Math.floor(rng() * L.cols);
      if (L.rep || code.indexOf(c) < 0) code.push(c);
    }
    return code;
  }
  function allCodes(L) {
    var out = [], cur = [];
    (function rec() {
      if (cur.length === L.len) { out.push(cur.slice()); return; }
      for (var c = 0; c < L.cols; c++) {
        if (!L.rep && cur.indexOf(c) >= 0) continue;
        cur.push(c); rec(); cur.pop();
      }
    })();
    return out;
  }
  function consistent(code, history) {
    for (var i = 0; i < history.length; i++) {
      var r = scoreGuess(code, history[i].g);
      if (r.black !== history[i].black || r.white !== history[i].white) return false;
    }
    return true;
  }
  function sampleEven(arr, max) {
    if (arr.length <= max) return arr;
    var out = [], step = arr.length / max;
    for (var i = 0; i < max; i++) out.push(arr[Math.floor(i * step)]);
    return out;
  }
  /* Computer solver. Easy: a random code still consistent with the
     feedback. Classic/Hard: the guess whose worst feedback bucket is
     smallest (minimax), ties broken by the sum of squared buckets and
     by preferring a guess that could itself be the code. Hard samples
     the 32768 codes so a move stays fast. */
  function solverGuess(lv, history, rng) {
    rng = rng || Math.random;
    var L = LEVELS[lv];
    if (!history.length) return lv === 0 ? [0, 1, 2, 3] : lv === 1 ? [0, 0, 1, 1] : [0, 0, 1, 1, 2];
    var cands = allCodes(L).filter(function (c) { return consistent(c, history); });
    if (!cands.length) return randomCode(L, rng);
    if (cands.length === 1 || lv === 0) return cands[Math.floor(rng() * cands.length)].slice();
    var pool = lv === 1 ? allCodes(L) : sampleEven(cands, 500);
    var evalSet = sampleEven(cands, 2500);
    var candKeys = {};
    cands.forEach(function (c) { candKeys[c.join(',')] = true; });
    var best = null, bestWorst = 1e18, bestSq = 1e18, bestIn = false;
    for (var p = 0; p < pool.length; p++) {
      var buckets = {}, worst = 0, sq = 0;
      for (var e = 0; e < evalSet.length; e++) {
        var r = scoreGuess(evalSet[e], pool[p]);
        var k = r.black * 16 + r.white;
        buckets[k] = (buckets[k] || 0) + 1;
        if (buckets[k] > worst) worst = buckets[k];
        if (worst > bestWorst) break;
      }
      if (worst > bestWorst) continue;
      for (var b in buckets) sq += buckets[b] * buckets[b];
      var inCand = !!candKeys[pool[p].join(',')];
      if (worst < bestWorst || sq < bestSq || (sq === bestSq && inCand && !bestIn)) {
        best = pool[p]; bestWorst = worst; bestSq = sq; bestIn = inCand;
      }
    }
    return (best || cands[0]).slice();
  }
  /* Duel outcome once attempts are equal (or both used all ten):
     cracked in fewer guesses wins; one cracked beats none; if neither
     cracked, the best feedback (blacks, then whites) wins. 2 = draw. */
  function duelWinner(guesses, len) {
    function cracked(p) { return guesses[p].some(function (x) { return x.black === len; }); }
    function best(p) {
      var b = -1, w = -1;
      guesses[p].forEach(function (x) { if (x.black > b || (x.black === b && x.white > w)) { b = x.black; w = x.white; } });
      return [b, w];
    }
    var c0 = cracked(0), c1 = cracked(1);
    if (c0 && c1) return guesses[0].length === guesses[1].length ? 2 : (guesses[0].length < guesses[1].length ? 0 : 1);
    if (c0) return 0;
    if (c1) return 1;
    var a = best(0), b = best(1);
    if (a[0] !== b[0]) return a[0] > b[0] ? 0 : 1;
    if (a[1] !== b[1]) return a[1] > b[1] ? 0 : 1;
    return 2;
  }
  /*ENGINE-END*/

  /* ---------- storage / sound ---------- */
  function store(k, v) {
    try {
      if (v === undefined) { var s = localStorage.getItem(GAME_ID + ':' + k); return s === null ? null : JSON.parse(s); }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  var audio = null, muted = store('muted') === true;
  function tone(f, d, type, vol, delay) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      var t = audio.currentTime + (delay || 0);
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(vol || 0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + d + 0.02);
    } catch (e) {}
  }
  function sClick() { tone(520, 0.05, 'triangle', 0.05); }
  function sPeg(c) { tone(400 + c * 40, 0.05, 'triangle', 0.07); }
  function sBad() { tone(170, 0.08, 'square', 0.04); }
  function sFeed(black, white) {
    for (var k = 0; k < black + white; k++) tone(k < black ? 760 : 560, 0.06, 'triangle', 0.08, 0.1 + k * 0.11);
  }
  function sWin() { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.16, 'triangle', 0.09, i * 0.12); }); }
  function sLose() { [392, 330, 262].forEach(function (f, i) { tone(f, 0.2, 'triangle', 0.08, i * 0.15); }); }

  /* ---------- state ---------- */
  var lv = store('lv');
  lv = (lv === 0 || lv === 1 || lv === 2) ? lv : 1;
  var symbols = store('symbols') !== false;
  var mode = 'cpu';            // solo | cpu | duo | online
  var playing = false, paused = false, panelOpen = false, panelKind = '';
  var timers = [];
  var S = null;
  var room = null, mySlot = 0, ownCode = null, stateSeq = 0, appliedSeq = 0, gameNo = 0;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, pingTimer = 0, waitingShown = false, hiddenSince = 0;
  var counted = false;

  function after(sec, fn) { timers.push({ t: sec, fn: fn }); }
  function L() { return LEVELS[lv]; }
  function names() {
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    if (mode === 'online') return mySlot === 0 ? ['You', 'Rival'] : ['Rival', 'You'];
    return ['You', 'Computer'];
  }
  function newState(first) {
    return {
      phase: 'set', setTurn: 0, codes: [null, null], codeSet: [false, false],
      guesses: [[], []], turn: first, first: first,
      cur: new Array(L().len).fill(-1), over: false, winner: -1, reason: ''
    };
  }
  function startSolo() {
    S = newState(0);
    S.codes[1] = randomCode(L()); S.codeSet[1] = true; S.phase = 'guess'; S.turn = 0;
    counted = false;
    store('played', (store('played') || 0) + 1);
  }
  function startDuel(first) {
    S = newState(first);
    counted = false;
    store('played', (store('played') || 0) + 1);
    if (mode === 'cpu') { S.codes[1] = randomCode(L()); S.codeSet[1] = true; }
  }

  /* ---------- core flow ---------- */
  function canInput() {
    if (!playing || !S || S.over || panelOpen || paused) return false;
    if (S.phase === 'set') {
      if (mode === 'online') return !ownCode;
      return mode !== 'cpu' || S.setTurn === 0;
    }
    if (S.phase !== 'guess') return false;
    if (mode === 'solo') return true;
    if (mode === 'cpu') return S.turn === 0;
    if (mode === 'duo') return true;
    return S.turn === mySlot;
  }
  function addColor(c) {
    if (!canInput() || c >= L().cols) return;
    if (!L().rep && S.cur.indexOf(c) >= 0) { sBad(); setResult('No repeated colours in Easy.'); return; }
    var i = S.cur.indexOf(-1);
    if (i < 0) { sBad(); return; }
    S.cur[i] = c; sPeg(c); render();
  }
  function removeSlot(i) {
    if (!canInput() || S.cur[i] < 0) return;
    S.cur[i] = -1; tone(300, 0.04, 'sine', 0.05); render();
  }
  function pressCheck() {
    if (!canInput()) return;
    if (S.cur.indexOf(-1) >= 0) { sBad(); setResult('Fill every hole first.'); return; }
    if (!validCode(S.cur, L())) { sBad(); setResult('No repeated colours in Easy.'); return; }
    if (S.phase === 'set') lockCode();
    else submitGuess();
  }
  function lockCode() {
    var code = S.cur.slice();
    sClick();
    if (mode === 'online') {
      ownCode = code;
      S.codes[mySlot] = code; S.codeSet[mySlot] = true;
      S.cur = new Array(L().len).fill(-1);
      if (room.isHost) { maybeStartOnlineGuess(); broadcast(); }
      else sendToHost({ k: 'code', code: code });
      render();
      return;
    }
    S.codes[S.setTurn] = code; S.codeSet[S.setTurn] = true;
    S.cur = new Array(L().len).fill(-1);
    if (mode === 'cpu') {
      S.phase = 'guess'; S.turn = S.first;
      setResult(S.first === 0 ? 'Your code is locked. Guess the computer code!' : 'The computer guesses first.');
      render(); maybeCpu();
    } else if (S.setTurn === 0) {
      S.setTurn = 1;
      render();
      showPanel('2 players', 'Pass to Player 2', 'Player 1 code is locked and hidden. Player 2, hide your code now — Player 1, look away!',
        'I am Player 2', function () { hidePanel(); render(); }, 'Main menu', openMenu, 'pass');
    } else {
      S.phase = 'guess'; S.turn = S.first;
      render();
      showPanel('2 players', 'Pass to ' + names()[S.first], 'Both codes are locked. ' + names()[S.first] + ' guesses first.',
        'Start guessing', function () { hidePanel(); render(); }, 'Main menu', openMenu, 'pass');
    }
  }
  function submitGuess() {
    var g = S.cur.slice();
    if (mode === 'online' && !room.isHost) {
      sendToHost({ k: 'guess', g: g, n: S.guesses[mySlot].length });
      setResult('Guess sent…');
      return;
    }
    applyGuess(mode === 'online' ? mySlot : S.turn, g);
  }
  function applyGuess(p, g) {
    if (!S || S.phase !== 'guess' || S.over || p !== S.turn || !validCode(g, L())) return false;
    if (S.guesses[p].length >= TRIES) return false;
    var r = scoreGuess(S.codes[1 - p], g);
    S.guesses[p].push({ g: g.slice(), black: r.black, white: r.white });
    S.cur = new Array(L().len).fill(-1);
    sFeed(r.black, r.white);
    var cracked = r.black === L().len;
    if (mode === 'solo') {
      if (cracked) return endGame(0, 'Code cracked in ' + S.guesses[0].length + (S.guesses[0].length === 1 ? ' guess!' : ' guesses!')), true;
      if (S.guesses[0].length >= TRIES) return endGame(1, 'Out of guesses — the code is revealed.'), true;
      setResult(r.black + ' black · ' + r.white + ' white');
      render(); return true;
    }
    var anyCracked = S.guesses[0].some(function (x) { return x.black === L().len; }) ||
                     S.guesses[1].some(function (x) { return x.black === L().len; });
    var equal = S.guesses[0].length === S.guesses[1].length;
    if ((anyCracked && equal) || (S.guesses[0].length >= TRIES && S.guesses[1].length >= TRIES)) {
      var w = duelWinner(S.guesses, L().len);
      var why = w === 2 ? 'A draw — same number of guesses.'
        : names()[w] + (mode === 'duo' || (mode === 'online' && w !== mySlot) || (mode === 'cpu' && w === 1) ? ' wins' : ' win') +
          (S.guesses[w].some(function (x) { return x.black === L().len; })
            ? ' in ' + S.guesses[w].length + ' guesses!' : ' on best feedback.');
      endGame(w, why);
      return true;
    }
    S.turn = 1 - p;
    var note = r.black + ' black · ' + r.white + ' white';
    if (cracked) note = names()[p] + ' cracked it! ' + names()[S.turn] + ' gets one last guess to tie.';
    setResult(note);
    render();
    if (mode === 'online' && room.isHost) broadcast();
    maybeCpu();
    return true;
  }
  function endGame(winner, reason) {
    S.over = true; S.winner = winner; S.reason = reason; S.phase = 'over';
    if (!counted) {
      counted = true;
      if (mode === 'solo') {
        var st = store('st-' + lv) || { w: 0, g: 0, best: 0 };
        st.g++;
        if (winner === 0) { st.w++; if (!st.best || S.guesses[0].length < st.best) st.best = S.guesses[0].length; }
        store('st-' + lv, st);
      } else if (mode === 'cpu') {
        var du = store('duel-' + lv) || { w: 0, l: 0, d: 0 };
        if (winner === 0) du.w++; else if (winner === 1) du.l++; else du.d++;
        store('duel-' + lv, du);
      }
    }
    var youWon = mode === 'duo' ? winner !== 2 : winner === (mode === 'online' ? mySlot : 0);
    if (winner === 2) tone(440, 0.2, 'triangle', 0.08);
    else if (youWon) sWin(); else sLose();
    setResult(reason);
    render();
    if (mode === 'online' && room && room.isHost) broadcast();
    after(1.1, gameOverPanel);
  }
  function resign() {
    if (!playing || !S || S.over || panelOpen) return;
    if (mode === 'solo') { endGame(1, 'You gave up — the code is revealed.'); return; }
    var loser = mode === 'duo' ? S.turn : (mode === 'online' ? mySlot : 0);
    if (mode === 'online' && !room.isHost) { sendToHost({ k: 'resign' }); return; }
    endGame(1 - loser, names()[loser] + (loser === 0 && mode !== 'duo' ? ' resigned.' : ' resigned.'));
  }
  function maybeCpu() {
    if (mode !== 'cpu' || !S || S.phase !== 'guess' || S.over || S.turn !== 1) return;
    setResult('Computer is thinking…');
    render();
    after(0.85, function () {
      if (mode !== 'cpu' || !S || S.over || S.turn !== 1 || S.phase !== 'guess') return;
      var g = solverGuess(lv, S.guesses[1]);
      applyGuess(1, g);
    });
  }

  /* ---------- online: host arbitrates ---------- */
  function sendToHost(msg) {
    if (!room.sendDirect(msg, { reliable: true })) room.send(msg.k, msg);
  }
  function snapshot() {
    return {
      seq: ++stateSeq, gameNo: gameNo, lv: lv, phase: S.phase, turn: S.turn, first: S.first,
      guesses: S.guesses, codeSet: S.codeSet, over: S.over, winner: S.winner, reason: S.reason,
      codes: S.over ? S.codes : null
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  function maybeStartOnlineGuess() {
    if (S.phase === 'set' && S.codeSet[0] && S.codeSet[1]) {
      S.phase = 'guess'; S.turn = S.first;
      setResult(names()[S.turn] + (S.turn === mySlot ? ' guess first.' : ' guesses first.'));
    }
  }
  function hostReceive(msg) {
    if (!room || !room.isHost || !S) return;
    if (msg.k === 'code') {
      msg.code = asArray(msg.code);
      if (S.phase === 'set' && !S.codeSet[1] && validCode(msg.code, L())) {
        S.codes[1] = msg.code.slice(); S.codeSet[1] = true;
        maybeStartOnlineGuess(); broadcast(); render();
      }
    } else if (msg.k === 'guess') {
      if (S.phase === 'guess' && S.turn === 1 && msg.n === S.guesses[1].length) applyGuess(1, asArray(msg.g));
    } else if (msg.k === 'resign') {
      if (!S.over) endGame(0, 'Your rival resigned.');
    } else if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  function guestReceive(msg) {
    if (!room || room.isHost || !S) return;
    if (msg.k === 'again') { againPeer = true; checkRematch(); }
  }
  /* Firebase RTDB (relay) drops null and empty arrays/objects and stores
     arrays as numeric-keyed objects: guesses [[],[]] arrives with no
     guesses field at all, [[guess],[]] as {0:[guess]}. Normalize
     everything array-like on receipt, preserving player indexes
     (the direct WebRTC path preserves JSON, the relay path does not). */
  function asArray(v) {
    var out = [];
    if (Array.isArray(v)) return v.slice();
    if (v && typeof v === 'object') {
      Object.keys(v).forEach(function (k) {
        if (/^\d+$/.test(k)) out[+k] = v[k];
      });
    }
    return out;
  }
  function normalizeSnapshot(snap) {
    var guesses = asArray(snap.guesses);
    snap.guesses = [0, 1].map(function (p) {
      return asArray(guesses[p]).map(function (x) {
        return { g: asArray(x && x.g), black: x ? x.black | 0 : 0, white: x ? x.white | 0 : 0 };
      });
    });
    var codeSet = asArray(snap.codeSet);
    snap.codeSet = [!!codeSet[0], !!codeSet[1]];
    if (snap.codes) {
      var codes = asArray(snap.codes);
      snap.codes = [codes[0] ? asArray(codes[0]) : null, codes[1] ? asArray(codes[1]) : null];
    } else snap.codes = null;
    snap.phase = snap.phase || 'set';
    snap.turn = snap.turn | 0; snap.first = snap.first | 0; snap.lv = snap.lv | 0;
    snap.over = !!snap.over;
    snap.winner = snap.winner === undefined ? -1 : snap.winner;
    snap.reason = snap.reason || '';
    return snap;
  }
  function applySnapshot(snap) {
    if (!snap || snap.seq <= appliedSeq) return;
    snap = normalizeSnapshot(snap);
    if (room && room.isHost) { appliedSeq = snap.seq; return; }
    appliedSeq = snap.seq;
    var wasOver = S && S.over;
    if (snap.gameNo !== gameNo) { gameNo = snap.gameNo; ownCode = null; againPeer = false; counted = false; }
    lv = snap.lv;
    var prevMine = S ? S.guesses[mySlot].length : 0;
    var prevRival = S ? S.guesses[1 - mySlot].length : 0;
    S.phase = snap.phase; S.turn = snap.turn; S.first = snap.first;
    S.guesses = snap.guesses; S.codeSet = snap.codeSet;
    S.over = snap.over; S.winner = snap.winner; S.reason = snap.reason || '';
    S.codes = [null, null];
    S.codes[mySlot] = ownCode;
    if (snap.codes) S.codes = snap.codes;
    if (S.guesses[mySlot].length > prevMine) S.cur = new Array(L().len).fill(-1);
    if (S.guesses[1 - mySlot].length > prevRival) {
      var last = S.guesses[1 - mySlot][S.guesses[1 - mySlot].length - 1];
      sFeed(last.black, last.white);
      setResult(last.black === L().len ? 'Rival cracked it! One last guess to tie.' : 'Rival guessed: ' + last.black + ' black · ' + last.white + ' white');
    }
    if (S.phase === 'guess' && S.turn === mySlot && !S.over && S.guesses[1 - mySlot].length === prevRival) setResult('Your guess.');
    render();
    if (snap.over && !wasOver) {
      if (snap.winner === 2) tone(440, 0.2, 'triangle', 0.08);
      else if (snap.winner === mySlot) sWin(); else sLose();
      setResult(S.reason);
      after(1.1, gameOverPanel);
    }
    if (!snap.over && panelOpen && againMe) { hidePanel(); render(); }
    if (!snap.over) { againMe = false; againPeer = false; }
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Game over', 'Waiting for your rival', 'Waiting for your rival to accept the rematch…', 'Waiting…', function () {}, 'Leave match', openMenu, 'again-wait');
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel();
    gameNo++;
    ownCode = null; counted = false;
    startDuel(1 - S.first);            // first guesser swaps
    setResult('Rematch — hide a new code.');
    broadcast(); render();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1;
    playing = true; paused = false; againMe = false; againPeer = false;
    stateSeq = 0; appliedSeq = 0; gameNo = 0; ownCode = null; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudEl.classList.remove('hidden');
    document.body.classList.add('playing');
    pingEl.classList.remove('hidden'); pingMs.textContent = '– ms'; pingEl.className = '';
    hidePanel();
    startDuel(0);                       // host guesses first in game one
    setResult('Hide your code for your rival.');
    render();
    if (r.isHost) broadcast();
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    r.on('event', function (e) {
      if (e.mine) return;
      lastPeerSeen = performance.now();
      var msg = e.d || {}; msg.k = msg.k || e.type;
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('direct-message', function (msg) {
      lastPeerSeen = performance.now();
      if (r.isHost) hostReceive(msg); else guestReceive(msg);
    });
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', 'Match ended', text, 'Main menu', openMenu, 'Main menu', openMenu, 'left');
  }
  function leaveOnline() {
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- rendering ---------- */
  var startEl = document.getElementById('start');
  var stageEl = document.getElementById('stage');
  var hudEl = document.getElementById('hud');
  var hudTurn = document.getElementById('hud-turn');
  var hudCount = document.getElementById('hud-count');
  var hudModeName = document.getElementById('hud-mode-name');
  var hudModeSub = document.getElementById('hud-mode-sub');
  var pingEl = document.getElementById('ping');
  var pingMs = document.getElementById('ping-ms');
  var resultEl = document.getElementById('result');
  var boardsEl = document.getElementById('boards');
  var paletteEl = document.getElementById('palette');
  var overlayEl = document.getElementById('overlay');
  var recordEl = document.getElementById('record');
  var checkBtn = document.getElementById('btn-check');
  var clearBtn = document.getElementById('btn-clear');
  var resignBtn = document.getElementById('btn-resign');

  function setResult(t) { resultEl.textContent = t; }
  function pegHTML(c, cls, slotIdx) {
    var sym = symbols ? SYM[c] : '';
    var fg = (c === 2 || c === 6) ? '#3a2c00' : '#fff';
    var label = NAMES[c] + ' ' + SYMNAMES[c];
    if (slotIdx !== undefined) {
      return '<button class="slot filled ' + (cls || '') + '" type="button" data-slot="' + slotIdx +
        '" style="--c:' + PEG[c] + ';color:' + fg + '" aria-label="' + label + ', tap to remove">' + sym + '</button>';
    }
    return '<span class="slot filled ' + (cls || '') + '" style="--c:' + PEG[c] + ';color:' + fg +
      '" role="img" aria-label="' + label + '">' + sym + '</span>';
  }
  function emptySlot(cls, slotIdx) {
    if (slotIdx !== undefined) return '<button class="slot ' + (cls || '') + '" type="button" data-slot="' + slotIdx + '" aria-label="Empty hole"></button>';
    return '<span class="slot ' + (cls || '') + '"></span>';
  }
  function boardHTML(title, guesses, secret, secretLabel, active, editable) {
    var h = '<div class="board' + (mode === 'solo' ? ' solo' : '') + (active ? '' : ' mini') + '"><h2>' + title + '</h2>';
    h += '<div class="row secret"><span class="num" aria-hidden="true">★</span><div class="slots" aria-label="' + secretLabel + '">';
    for (var i = 0; i < L().len; i++) {
      h += secret ? pegHTML(secret[i]) : '<span class="slot" aria-label="Hidden">?</span>';
    }
    h += '</div><div class="feed" aria-hidden="true"></div></div>';
    for (var k = 0; k < TRIES; k++) {
      var g = guesses[k];
      var isCur = active && !g && k === guesses.length && S.phase === 'guess' && !S.over;
      h += '<div class="row' + (isCur ? ' active' : '') + '"><span class="num">' + (k + 1) + '</span><div class="slots">';
      for (var j = 0; j < L().len; j++) {
        if (g) h += pegHTML(g.g[j]);
        else if (isCur && editable) h += S.cur[j] >= 0 ? pegHTML(S.cur[j], '', j) : emptySlot('', j);
        else if (isCur) h += S.cur[j] >= 0 ? pegHTML(S.cur[j]) : emptySlot();
        else h += emptySlot();
      }
      h += '</div><div class="feed" aria-label="' + (g ? g.black + ' black, ' + g.white + ' white' : '') + '">';
      for (var f = 0; f < L().len; f++) {
        h += '<i class="' + (g && f < g.black ? 'black' : g && f < g.black + g.white ? 'white' : '') + '"></i>';
      }
      h += '</div></div>';
    }
    return h + '</div>';
  }
  function setCardHTML() {
    var who, text;
    if (mode === 'online') {
      who = ownCode ? 'Code locked' : 'Hide your code';
      text = ownCode
        ? (S.codeSet[1 - mySlot] ? 'Both codes locked.' : 'Waiting for your rival to hide their code…')
        : 'Pick ' + L().len + ' pegs. Your rival will guess this code — fewest guesses wins.';
    } else if (mode === 'cpu') {
      who = 'Hide your code';
      text = 'Pick ' + L().len + ' pegs for the computer to guess. It has hidden one for you too.';
    } else {
      who = names()[S.setTurn] + ', hide your code';
      text = 'Pick ' + L().len + ' pegs. ' + names()[1 - S.setTurn] + ', look away!';
    }
    var h = '<div class="board setcard"><h2>' + who + '</h2><div class="slots">';
    for (var i = 0; i < L().len; i++) {
      if (mode === 'online' && ownCode) h += pegHTML(ownCode[i]);
      else h += S.cur[i] >= 0 ? pegHTML(S.cur[i], '', i) : emptySlot('', i);
    }
    return h + '</div><p>' + text + '</p></div>';
  }
  function render() {
    if (!S) return;
    var nm = names();
    /* HUD */
    var turnText, countText;
    if (S.phase === 'set') {
      turnText = mode === 'online' ? (ownCode ? 'Waiting for rival' : 'Hide your code')
        : mode === 'cpu' ? 'Hide your code' : nm[S.setTurn] + ' hides a code';
      countText = 'Fewest guesses wins · ' + TRIES + ' max';
    } else if (S.over) {
      turnText = 'Game over';
      countText = mode === 'solo' ? S.guesses[0].length + ' guesses'
        : nm[0] + ' ' + S.guesses[0].length + ' · ' + nm[1] + ' ' + S.guesses[1].length + ' guesses';
    } else {
      turnText = mode === 'solo' ? 'Guess ' + (S.guesses[0].length + 1) + ' of ' + TRIES
        : nm[S.turn] + (nm[S.turn] === 'You' ? ' guess' : ' guesses');
      countText = mode === 'solo' ? 'Crack it in ten guesses'
        : nm[0] + ' ' + S.guesses[0].length + '/' + TRIES + ' · ' + nm[1] + ' ' + S.guesses[1].length + '/' + TRIES;
    }
    hudTurn.textContent = turnText;
    hudCount.textContent = countText;
    var note = '';
    if (mode === 'online' && S.phase === 'set' && S.codeSet[1 - mySlot] && !ownCode) note = 'Rival code locked';
    hudModeName.textContent = mode === 'solo' ? 'Solo practice'
      : mode === 'cpu' ? 'vs Computer' : mode === 'duo' ? '2 players' : 'Online';
    hudModeSub.textContent = L().label + ' · ' + L().len + ' pegs · ' + L().cols + ' colours' +
      (note ? ' · ' + note : '');
    /* boards */
    var html = '';
    if (S.phase === 'set') {
      html = setCardHTML();
    } else if (mode === 'solo') {
      html = boardHTML('Secret code', S.guesses[0], S.over ? S.codes[1] : null, 'Secret code', true, canInput());
    } else {
      var mainP = mode === 'duo' ? S.turn : (mode === 'online' ? mySlot : 0);
      if (S.over && mode === 'duo') mainP = 0;
      var miniP = 1 - mainP;
      var mainSecret = S.over ? S.codes[1 - mainP] : null;
      var miniSecret = mode === 'duo' ? (S.over ? S.codes[1 - miniP] : null) : S.codes[1 - miniP];
      html = boardHTML(nm[mainP] + ' guesses', S.guesses[mainP], mainSecret,
              nm[1 - mainP] + ' code', true, canInput() && S.turn === mainP) +
             boardHTML(nm[miniP] + ' guesses', S.guesses[miniP], miniSecret,
              nm[1 - miniP] + ' code', false, false);
    }
    boardsEl.innerHTML = html;
    /* palette + controls */
    var pal = '';
    for (var c = 0; c < L().cols; c++) {
      var fg = (c === 2 || c === 6) ? '#3a2c00' : '#fff';
      pal += '<button class="pal" type="button" data-col="' + c + '" style="--c:' + PEG[c] + ';color:' + fg +
        '" aria-label="' + NAMES[c] + ' ' + SYMNAMES[c] + '"' + (canInput() ? '' : ' disabled') + '>' +
        (symbols ? SYM[c] : '') + '</button>';
    }
    paletteEl.innerHTML = pal;
    checkBtn.textContent = S.phase === 'set' ? 'Lock code' : 'Check';
    checkBtn.disabled = !canInput() || S.cur.indexOf(-1) >= 0;
    clearBtn.disabled = !canInput() || S.cur.every(function (v) { return v < 0; });
    resignBtn.classList.toggle('hidden', S.phase !== 'guess' || S.over);
    resignBtn.textContent = mode === 'solo' ? 'Give up' : 'Resign';
    document.getElementById('hint').textContent = S.phase === 'set'
      ? 'Tap colours or press 1–' + L().cols + '. Tap a peg to remove it.'
      : '● black = right colour, right place · ○ white = right colour, wrong place';
  }

  /* ---------- screens ---------- */
  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, title, text, primary, pf, secondary, sf, kind) {
    document.getElementById('ov-title').textContent = eyebrow;
    document.getElementById('ov-name').textContent = title;
    document.getElementById('ov-text').textContent = text;
    var p = document.getElementById('ov-primary'), s = document.getElementById('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf; panelKind = kind || '';
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; panelKind = ''; paused = false; if (playing && S) render(); }
  document.getElementById('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  document.getElementById('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  function gameOverPanel() {
    if (!S || !S.over || panelOpen) return;
    var nm = names(), title, text = S.reason;
    if (mode === 'solo') {
      title = S.winner === 0 ? 'Code cracked!' : 'Out of guesses';
      var st = store('st-' + lv) || { w: 0, g: 0, best: 0 };
      text += ' Best: ' + (st.best || '–') + ' · Wins: ' + st.w + '/' + st.g + ' (' + L().label + ').';
    } else if (S.winner === 2) title = 'Draw';
    else if (mode === 'duo') title = nm[S.winner] + ' wins!';
    else title = S.winner === (mode === 'online' ? mySlot : 0) ? 'You win!' : (mode === 'cpu' ? 'Computer wins' : 'Rival wins');
    if (mode !== 'solo') {
      text += ' ' + nm[0] + ': ' + S.guesses[0].length + ' guesses · ' + nm[1] + ': ' + S.guesses[1].length + ' guesses. Codes are revealed on the boards.';
    }
    showPanel('Game over', title, text, 'Play again', function () {
      hidePanel();
      if (mode === 'online') requestRematch();
      else if (mode === 'solo') { startSolo(); setResult('Crack the secret code in ten guesses.'); render(); }
      else { startDuel(1 - S.first); setResult(mode === 'cpu' ? 'Hide a new code.' : 'Player 1, hide your code.'); render(); }
    }, 'Main menu', openMenu, 'over');
  }
  function startLocal(m) {
    leaveOnline();
    mode = m; playing = true; paused = false; timers = [];
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudEl.classList.remove('hidden');
    document.body.classList.add('playing');
    pingEl.classList.add('hidden');
    hidePanel();
    if (m === 'solo') { startSolo(); setResult('Crack the secret code in ten guesses.'); }
    else { startDuel(0); setResult(m === 'cpu' ? 'Hide your code for the computer.' : 'Player 1, hide your code.'); }
    render();
  }
  function openMenu() {
    leaveOnline();
    playing = false; paused = false; timers = [];
    hidePanel();
    stageEl.classList.add('hidden'); hudEl.classList.add('hidden');
    document.body.classList.remove('playing');
    pingEl.classList.add('hidden');
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var st = store('st-' + lv) || { w: 0, g: 0, best: 0 };
    var du = store('duel-' + lv) || { w: 0, l: 0, d: 0 };
    var parts = [];
    if (st.g) parts.push('Solo (' + L().label + '): ' + st.w + '/' + st.g + ' cracked · best ' + (st.best || '–'));
    if (du.w + du.l + du.d) parts.push('Duels vs Computer: ' + du.w + ' wins · ' + du.l + ' losses' + (du.d ? ' · ' + du.d + ' draws' : ''));
    recordEl.textContent = parts.join('   ·   ');
  }
  function pauseGame() {
    if (!playing || panelOpen || (S && S.over)) return;
    if (mode === 'online') {
      showPanel('Paused', 'Code Breaker', 'Online games keep going — your rival can still guess.', 'Resume', hidePanel, 'Leave game', openMenu, 'pause');
    } else {
      paused = true;
      showPanel('Paused', 'Code Breaker', hudTurn.textContent + ' · ' + hudCount.textContent,
        'Resume', hidePanel, 'Main menu', openMenu, 'pause');
    }
  }

  /* ---------- input ---------- */
  boardsEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-slot]');
    if (b) removeSlot(+b.dataset.slot);
  });
  paletteEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-col]');
    if (b) addColor(+b.dataset.col);
  });
  checkBtn.addEventListener('click', function (e) { e.currentTarget.blur(); pressCheck(); });
  clearBtn.addEventListener('click', function (e) {
    e.currentTarget.blur();
    if (canInput()) { S.cur.fill(-1); sClick(); render(); }
  });
  resignBtn.addEventListener('click', function (e) { e.currentTarget.blur(); resign(); });
  var symBtn = document.getElementById('btn-symbols');
  function syncSymbols() { symBtn.setAttribute('aria-pressed', String(symbols)); }
  symBtn.addEventListener('click', function (e) {
    e.currentTarget.blur();
    symbols = !symbols; store('symbols', symbols); syncSymbols(); sClick(); render();
  });
  document.addEventListener('keydown', function (e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === 'Escape' && fsElement()) return; // Esc exits fullscreen, no pause
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (panelOpen && panelKind === 'pause') { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if (!playing || panelOpen) return;
    if (/^[1-8]$/.test(e.key)) addColor(+e.key - 1);
    else if (e.key === 'Backspace') {
      e.preventDefault();
      for (var i = S.cur.length - 1; i >= 0; i--) if (S.cur[i] >= 0) { removeSlot(i); break; }
    }
    else if (e.key === 'Enter') pressCheck();
    else if (e.key.toLowerCase() === 'l') symBtn.click();
  });
  document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
    var val = +b.dataset.level;
    b.setAttribute('aria-pressed', String(val === lv));
    b.classList.toggle('on', val === lv);
    b.addEventListener('click', function () {
      lv = val; store('lv', val); sClick(); updateRecord();
      document.querySelectorAll('.seg-btn.lvl').forEach(function (x) {
        x.classList.toggle('on', +x.dataset.level === val);
        x.setAttribute('aria-pressed', String(+x.dataset.level === val));
      });
      b.blur();
    });
  });
  document.getElementById('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  document.getElementById('btn-solo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('solo'); });
  document.getElementById('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  document.getElementById('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Code Breaker', onReady: startOnline, onCancel: openMenu });
  });
  document.getElementById('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  var soundBtn = document.getElementById('btn-sound');
  function syncSound() { soundBtn.setAttribute('aria-pressed', String(!muted)); soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on'); }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); muted = !muted; store('muted', muted); syncSound(); if (!muted) sClick(); });
  /* fullscreen: red button inside the game, also in the menu.
     iPhone Safari has no element fullscreen: button hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  var btnFs = document.getElementById('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    btnFs.blur(); sClick();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  syncSound(); syncSymbols(); updateRecord();

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen && !(S && S.over)) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  /* ---------- main loop (timers + online heartbeat) ---------- */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
    }
    if (mode === 'online' && room && playing) {
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
      pingTimer -= dt;
      if (pingTimer <= 0) {
        pingTimer = 2;
        if (room.netStats) room.netStats().then(function (st) {
          if (mode !== 'online' || !room) return;
          if (st && st.rtt != null) {
            pingMs.textContent = st.rtt + ' ms';
            pingEl.className = st.rtt <= 100 ? '' : st.rtt <= 200 ? 'warn' : 'bad';
          } else { pingMs.textContent = 'relay'; pingEl.className = ''; }
        }).catch(function () {});
      }
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && S && !S.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && S && !S.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting…', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave game', openMenu, 'waiting');
      }
      if (silent <= 9) { waitingShown = false; if (panelOpen && panelKind === 'waiting') hidePanel(); }
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  S = newState(0);
  requestAnimationFrame(frame);
})();
