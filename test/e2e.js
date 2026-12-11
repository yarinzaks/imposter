// בדיקת קצה-לקצה: node test/e2e.js
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert');
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => d.accept());
  const click = t => page.click(`[data-a="${t}"]`);
  const goto = v => page.click(`[data-a="go"][data-v="${v}"]`);
  const shot = async n => SHOTS && (await page.waitForTimeout(350), page.screenshot({ path: path.join(SHOTS, n + '.png') }));
  const game = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__game)));

  // עובר על שלב החשיפה ומחזיר מה כל שחקן ראה
  async function reveal(n) {
    const seen = [];
    for (let i = 0; i < n; i++) {
      assert.equal(await page.locator('.secret[data-role]').count(), 0, 'secret hidden before tap');
      await page.waitForTimeout(360);
      await click('show');
      const role = await page.getAttribute('.secret', 'data-role');
      const word = role === 'civ' ? await page.textContent('#secret-word') : null;
      const text = await page.textContent('.secret');
      seen.push({ role, word, text });
      if (i === 0) await shot(role === 'imp' ? '3-imposter' : '3-word');
      await page.waitForTimeout(360);
      await click('next');
    }
    return seen;
  }
  async function setup(names, imps) {
    await page.goto(URL);
    await page.evaluate(() => localStorage.clear());
    await page.goto(URL);
    await shot('1-home');
    await goto('setup');
    while (await page.locator('input[type=text]').count() < names.length) await click('add');
    while (await page.locator('input[type=text]').count() > names.length) await page.click('[data-a="rm"][data-v="0"]');
    for (let i = 0; i < names.length; i++) await page.fill(`input[data-i="${i}"]`, names[i]);
    for (let i = 1; i < imps; i++) await page.click('[data-k="imp"][data-v="1"]');
  }

  // 1. סיבוב מלא: 4 שחקנים, מתחזה נתפס ולא מנחש
  const P = ['דנה', 'יוסי', 'נועה', 'איתי'];
  await setup(P, 1);
  assert.equal((await game()).timerOn, false, 'timer is off by default');
  assert.equal(await page.locator('[data-k="time"]').count(), 0, 'no minutes stepper while timer off');
  await click('timer');
  assert.equal(await page.locator('[data-k="time"]').count(), 2, 'stepper appears when timer on');
  await shot('2-setup');
  await goto('cats');
  await shot('2b-cats');
  await click('start');
  let seen = await reveal(4);
  assert.equal(seen.filter(s => s.role === 'imp').length, 1, 'exactly one imposter');
  const words = new Set(seen.filter(s => s.role === 'civ').map(s => s.word));
  assert.equal(words.size, 1, 'all civilians see same word');
  let g = await game();
  assert.equal([...words][0], g.round.word);
  assert.ok(seen.find(s => s.role === 'imp').text.includes(g.round.cat.name), 'hint shows category');
  assert.ok(!seen.find(s => s.role === 'imp').text.includes(g.round.word) || g.round.word === g.round.cat.name, 'imposter never sees word');
  assert.equal(g.screen, 'discuss');
  await shot('4-discuss');

  // טיימר: יורד, נעצר בהשהיה
  const t0 = (await game()).round.left;
  await page.waitForTimeout(2200);
  const t1 = (await game()).round.left;
  assert.ok(t0 - t1 >= 1 && t0 - t1 <= 3, 'timer ticks');
  await click('pause');
  await page.waitForTimeout(1500);
  assert.equal((await game()).round.left, t1, 'timer pauses');
  await click('pause');
  await page.evaluate(() => { window.__game.round.left = 1; });
  await page.waitForTimeout(1600);
  assert.equal((await game()).round.left, 0);
  assert.ok((await page.textContent('#app')).includes('נגמר הזמן'), 'time-up message');

  await goto('vote');
  assert.ok(await page.isDisabled('[data-a="accuse"]'), 'cannot accuse with no vote');
  const imp = g.round.imps[0];
  await page.click(`[data-a="vote"][data-v="${imp}"]`);
  await shot('5-vote');
  await click('accuse');
  assert.equal((await game()).screen, 'guess');
  await shot('6-guess');
  await page.click('[data-a="guess"][data-v="0"]');
  assert.equal(await page.getAttribute('.result-banner', 'data-winner'), 'civ');
  await shot('7-result');
  g = await game();
  P.forEach((n, i) => assert.equal(g.scores[n] || 0, i === imp ? 0 : 1, 'civ scoring ' + n));

  // 2. סיבוב נוסף: האשמה שגויה → המתחזה מנצח (+2), מילה חדשה
  const prevWord = g.round.word;
  await click('start');
  await reveal(4);
  g = await game();
  assert.notEqual(g.round.word, prevWord, 'no word repeat');
  const before = { ...g.scores };
  const imp2 = g.round.imps[0];
  const wrong = [0, 1, 2, 3].find(i => i !== imp2);
  await goto('vote');
  await page.click(`[data-a="vote"][data-v="${wrong}"]`);
  await click('accuse');
  assert.equal(await page.getAttribute('.result-banner', 'data-winner'), 'imp');
  g = await game();
  assert.equal(g.scores[P[imp2]], (before[P[imp2]] || 0) + 2, 'imposter +2');
  P.forEach((n, i) => i !== imp2 && assert.equal(g.scores[n] || 0, before[n] || 0));

  // 3. המתחזה נתפס אבל מנחש נכון
  await click('start');
  await reveal(4);
  g = await game();
  await goto('vote');
  await page.click(`[data-a="vote"][data-v="${g.round.imps[0]}"]`);
  await click('accuse');
  await page.click('[data-a="guess"][data-v="1"]');
  assert.equal(await page.getAttribute('.result-banner', 'data-winner'), 'imp');

  // 4. שמירה אחרי רענון + טבלת ניקוד
  const saved = (await game()).scores;
  await page.goto(URL);
  g = await game();
  assert.deepEqual(g.scores, saved, 'scores persist');
  assert.deepEqual(g.players, P, 'players persist');
  assert.equal(g.screen, 'result', 'result screen survives reload');
  await goto('setup');
  await goto('home');
  await goto('scores');
  await shot('8-scores');
  assert.ok((await page.textContent('#app')).includes('דנה'));
  await click('reset');
  await click('close');
  assert.ok(Object.keys((await game()).scores).length > 0, 'cancel keeps scores');
  await click('reset');
  await click('resetyes');
  g = await game();
  assert.deepEqual(g.scores, {}, 'reset clears scores');
  assert.equal(g.screen, 'home');

  // 5. 7 שחקנים, 3 מתחזים, בלי רמז, בלי טיימר
  const P7 = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז'];
  await setup(P7, 3);
  assert.equal((await game()).imposters, 3);
  assert.ok(await page.isDisabled('[data-k="imp"][data-v="1"]'), 'max imposters for 7 is 3');
  await click('hint');
  await goto('cats');
  await click('start');
  seen = await reveal(7);
  assert.equal(seen.filter(s => s.role === 'imp').length, 3);
  g = await game();
  assert.ok(seen.filter(s => s.role === 'imp').every(s => !s.text.includes('קטגוריה')), 'no hint when off');
  assert.equal(await page.locator('#timer').count(), 0, 'no timer');
  await goto('vote');
  const [a, b, c] = g.round.imps;
  const civ = [0, 1, 2, 3, 4, 5, 6].find(i => !g.round.imps.includes(i));
  for (const i of [a, b]) await page.click(`[data-a="vote"][data-v="${i}"]`);
  assert.ok(await page.isDisabled('[data-a="accuse"]'), 'need 3 votes');
  await page.click(`[data-a="vote"][data-v="${civ}"]`);
  await click('accuse');
  assert.equal(await page.getAttribute('.result-banner', 'data-winner'), 'imp', 'one wrong accusation = imposters escape');
  g = await game();
  [a, b, c].forEach(i => assert.equal(g.scores[P7[i]], 2));

  // 6. שמות כפולים, מינימום שחקנים, קטגוריות ריקות, שם עם HTML
  await setup(['<b>x</b>', 'רון', 'רון'], 1);
  assert.equal(await page.locator('[data-a="rm"]:not([disabled])').count(), 0, 'cannot go below 3');
  await goto('cats');
  await click('start');
  g = await game();
  assert.equal(g.screen, 'setup');
  assert.ok(g.error.includes('אותו שם'));
  await page.fill('input[data-i="2"]', 'גל');
  await goto('cats');
  await click('allcats');
  assert.ok(await page.isDisabled('[data-a="start"]'), 'no categories = cannot start');
  await page.click('[data-a="cat"][data-v="food"]');
  await click('start');
  g = await game();
  assert.equal(g.round.cat.id, 'food', 'word from chosen category');
  assert.equal(await page.locator('.pass-name b').count(), 0, 'names are escaped');

  // 7. מיצוי מאגר: כל המילים בקטגוריה יוצאות בלי חזרה, ואז המאגר מתאפס
  const res = await page.evaluate(() => {
    const n = window.CATEGORIES.find(c => c.id === 'food').words.length;
    const got = [];
    for (let i = 0; i < n + 1; i++) {
      window.__game.screen = 'result'; window.__game.round.outcome = { winner: 'civ', reason: 'caught' };
      got.push(window.__game.round.word);
      // מתחיל סיבוב חדש דרך הכפתור האמיתי
      document.getElementById('app').innerHTML = '<button data-a="start"></button>';
      document.querySelector('[data-a="start"]').click();
    }
    return { n, got };
  });
  assert.equal(new Set(res.got.slice(0, res.n)).size, res.n, 'no repeats until pool exhausted');

  // 8. חוקים + שלמות מאגר המילים
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL);
  await click('rules');
  assert.ok(await page.isVisible('.sheet'));
  await shot('9-rules');
  await click('close');
  assert.ok(await page.isHidden('#modal'));
  const data = await page.evaluate(() => window.CATEGORIES.map(c => ({ id: c.id, n: c.words.length, dup: c.words.length - new Set(c.words).size })));
  data.forEach(c => { assert.ok(c.n >= 20, c.id + ' has >=20 words'); assert.equal(c.dup, 0, c.id + ' has duplicates'); });
  const cross = await page.evaluate(() => { const all = window.CATEGORIES.flatMap(c => c.words); return all.filter((w, i) => all.indexOf(w) !== i); });
  assert.deepEqual(cross, [], 'no word appears in two categories');

  // 10. לחיצה כפולה לא חושפת ולא מדלגת; רענון באמצע סיבוב משחזר אותו
  await setup(['אורי', 'בר', 'גיא', 'דור', 'הדר'], 2);
  await click('timer');
  await goto('cats');
  await click('start');
  await page.waitForTimeout(360);
  await page.dblclick('[data-a="show"]');
  g = await game();
  assert.equal(g.round.turn, 0, 'double tap does not skip a player');
  assert.equal(g.round.shown, true, 'double tap leaves the card open');
  await page.waitForTimeout(360);
  await page.dblclick('[data-a="next"]');
  g = await game();
  assert.equal(g.round.turn, 1);
  assert.equal(g.round.shown, false, 'double tap on hide does not reveal the next player');
  const before10 = g.round;
  await page.goto(URL); // רענון באמצע חלוקת התפקידים
  g = await game();
  assert.equal(g.screen, 'reveal', 'round restored after reload');
  assert.equal(g.round.word, before10.word);
  assert.deepEqual(g.round.imps, before10.imps);
  assert.equal(g.round.turn, 1, 'same player turn after reload');
  assert.equal(await page.locator('.secret[data-role]').count(), 0, 'card hidden after reload');
  for (let i = 1; i < 5; i++) { await page.waitForTimeout(360); await click('show'); await page.waitForTimeout(360); await click('next'); }
  assert.equal((await game()).screen, 'discuss');
  await page.waitForTimeout(1200);
  await page.goto(URL); // רענון באמצע הדיון
  g = await game();
  assert.equal(g.screen, 'discuss');
  assert.equal(g.round.paused, true, 'timer comes back paused');
  const left10 = g.round.left;
  await page.waitForTimeout(1300);
  assert.equal((await game()).round.left, left10, 'paused timer does not run');
  await click('pause');
  await page.waitForTimeout(1300);
  assert.ok((await game()).round.left < left10, 'timer resumes');
  await goto('vote');
  for (const i of g.round.imps) await page.click(`[data-a="vote"][data-v="${i}"]`);
  await click('accuse');
  assert.ok((await page.textContent('#app')).includes('המתחזים נחשפו'), 'plural wording for two imposters');
  await page.click('[data-a="guess"][data-v="0"]');
  assert.ok((await page.textContent('.result-banner')).includes('המתחזים נחשפו ולא הצליחו'), 'plural result reason');
  assert.equal(await page.locator('.score-row').count(), 5, 'result lists only current players');

  // 9. הגרלה הוגנת: כל שחקן יוצא מתחזה בערך באותה תדירות
  const dist = await page.evaluate(() => {
    const counts = [0, 0, 0, 0];
    window.__game.players = ['a', 'b', 'c', 'd']; window.__game.imposters = 1;
    for (let i = 0; i < 2000; i++) {
      document.getElementById('app').innerHTML = '<button data-a="start"></button>';
      document.querySelector('[data-a="start"]').click();
      counts[window.__game.round.imps[0]]++;
    }
    return counts;
  });
  dist.forEach(c => assert.ok(c > 400 && c < 600, 'fair imposter distribution: ' + dist));

  assert.deepEqual(errors, [], 'no console errors');
  await browser.close();
  console.log('✅ כל הבדיקות עברו (' + data.reduce((s, c) => s + c.n, 0) + ' מילים ב-' + data.length + ' קטגוריות)');
})().catch(e => { console.error('❌', e); process.exit(1); });
