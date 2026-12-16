// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// code-breaker online relay, finto Firebase semantica RTDB vera, diretto off.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => { delete window.RTCPeerConnection; });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3500);
  const info = async p => p.evaluate(() => ({
    turn: document.getElementById('hud-turn').textContent,
    count: document.getElementById('hud-count').textContent,
    result: document.getElementById('result').textContent,
    check: document.getElementById('btn-check').textContent,
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    ovName: document.getElementById('ov-name').textContent,
    ovPrimary: document.getElementById('ov-primary').textContent,
  }));
  console.log('join HOST', JSON.stringify(await info(host)));
  console.log('join GUEST', JSON.stringify(await info(guest)));

  async function enter(page, pegs, label) {
    for (const c of pegs) { await page.click('#palette .pal[data-col="' + c + '"]'); await sleep(150); }
    await page.click('#btn-check');
    await sleep(1200);
    console.log(label, JSON.stringify(await info(page)));
  }
  // partita: host codice 0123, guest codice 3210; host indovina esatto, guest pareggia esatto
  async function playMatch(label, firstPage, secondPage) {
    await enter(host, [0, 1, 2, 3], label + ' host locks code');
    await enter(guest, [3, 2, 1, 0], label + ' guest locks code');
    console.log(label, 'guess phase HOST', JSON.stringify(await info(host)), 'GUEST', JSON.stringify(await info(guest)));
    // firstPage indovina il codice avversario, secondPage pareggia
    await enter(firstPage, firstPage === host ? [3, 2, 1, 0] : [0, 1, 2, 3], label + ' first exact guess');
    console.log(label, 'after first HOST', JSON.stringify(await info(host)), 'GUEST', JSON.stringify(await info(guest)));
    await enter(secondPage, secondPage === host ? [3, 2, 1, 0] : [0, 1, 2, 3], label + ' second exact guess');
    await sleep(2000);
    const hi = await info(host), gi = await info(guest);
    console.log(label, 'over HOST', JSON.stringify(hi), 'GUEST', JSON.stringify(gi));
    return hi.overlay && gi.overlay;
  }
  const ok1 = await playMatch('match1', host, guest);
  console.log('match1 finished:', ok1);
  if (ok1) {
    await host.click('#ov-primary'); await sleep(800);
    await guest.click('#ov-primary'); await sleep(2500);
    console.log('rematch HOST', JSON.stringify(await info(host)));
    console.log('rematch GUEST', JSON.stringify(await info(guest)));
    const ok2 = await playMatch('match2-rematch', guest, host); // primo a indovinare scambiato
    console.log('rematch match finished:', ok2);
  }
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.forEach(l => console.log(l)); process.exit(1); });
