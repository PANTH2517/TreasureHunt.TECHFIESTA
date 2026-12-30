const fs = require('fs');
const { chromium } = require('playwright');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD;
const BOTS = Number(process.env.BOTS || 20);
const MINUTES = Number(process.env.MINUTES || 4);
const SHOW = process.env.SHOW === '1';
const LIGHT = Number(process.env.LIGHT_BOTS || 0);
const SHOTS = 'bot-screens';

const timings = {};
const problems = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))];
const note = (kind, ms) => (timings[kind] ||= []).push(ms);
const problem = (text) => (problems[text] = (problems[text] || 0) + 1);

async function api(path, opts = {}, cookie) {
  const res = await fetch(BASE + path, { ...opts, headers: { 'content-type': 'application/json', ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
  const body = await res.json().catch(() => ({}));
  return { res, body };
}

async function timed(kind, path, opts = {}, cookie) {
  const start = performance.now();
  try {
    const res = await fetch(BASE + path, { ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
    const body = await res.json().catch(() => ({}));
    note(kind, performance.now() - start);
    if (!res.ok) problem(`${kind}: ${res.status} ${body.error || ''}`.trim());
    return { res, body };
  } catch (err) {
    problem(`${kind}: ${err.cause?.code || err.message}`);
    return { res: null, body: {} };
  }
}

async function main() {
  if (!PASSWORD) throw new Error('Set ADMIN_PASSWORD first.');
  console.log(`Bots on ${BASE}: ${BOTS} real browsers + ${LIGHT} light bots = ${BOTS + LIGHT} teams, for ${MINUTES} minutes`);
  const login = await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: PASSWORD }) });
  if (!login.res.ok) throw new Error('Admin login failed. Check BASE and ADMIN_PASSWORD.');
  const admin = login.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  const status = (await api('/api/admin/status', {}, admin)).body;
  if (status.state !== 'live' || status.clock.started || status.answers > 0) {
    const found = [`status: ${status.state}`, `clock started: ${status.clock && status.clock.started ? 'yes' : 'no'}`, `answers: ${status.answers}`].join(', ');
    throw new Error(`The hunt must be "Not started" with 0 answers. Found ${found}. Press "Restart hunt" in Admin first. Nothing was changed.`);
  }
  const oldMinutes = status.huntMinutes;
  const questions = (await api('/api/admin/questions', {}, admin)).body;
  const first = (q) => String((q && q.answer) || 'test').split('|')[0].trim();
  const answerFor = new Map(questions.map((q) => [q._id, first(q)]));
  const answerByText = new Map(questions.map((q) => [q.text.replace(/\s+/g, ' ').trim(), first(q)]));

  for (let i = 1; i <= BOTS; i++) {
    await api('/api/admin/teams', { method: 'POST', body: JSON.stringify({ name: `Bot Team ${i}`, leader: `Bot Leader ${i}`, mobile: `80000${String(i).padStart(5, '0')}`, email: `bot${i}@example.com` }) }, admin);
  }
  for (let i = 1; i <= LIGHT; i++) {
    await api('/api/admin/teams', { method: 'POST', body: JSON.stringify({ name: `Load Team ${i}`, leader: `Load Leader ${i}`, mobile: `90000${String(i).padStart(5, '0')}`, email: `load${i}@example.com` }) }, admin);
  }
  const allRows = (await api('/api/admin/teams', {}, admin)).body;
  const bots = allRows.filter((r) => /^Bot Team \d+$/.test(r.name));
  const lights = allRows.filter((r) => /^Load Team \d+$/.test(r.name) && Number(r.name.split(' ')[2]) <= LIGHT);
  console.log(`Bot teams ready: ${bots.length} browser + ${lights.length} light`);

  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    console.log('Cleaning up: restarting the hunt and deleting the bot teams…');
    await api('/api/admin/restart', { method: 'POST' }, admin);
    if (oldMinutes < MINUTES + 2) await api('/api/admin/clock', { method: 'POST', body: JSON.stringify({ minutes: oldMinutes }) }, admin);
    for (const row of [...bots, ...lights]) await api(`/api/admin/teams/${row.id}`, { method: 'DELETE' }, admin);
    console.log('Clean-up done.');
  };
  process.on('SIGINT', async () => {
    console.log('Stopped early.');
    await cleanup();
    process.exit(1);
  });

  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });
  let browser = null;
  try {
    browser = await chromium.launch({ headless: !SHOW });
    const maker = await browser.newPage();
    const photo = Buffer.from(
      (await maker.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 1200;
        c.height = 900;
        const g = c.getContext('2d');
        for (let i = 0; i < 400; i++) {
          g.fillStyle = `hsl(${i % 360} 70% 50%)`;
          g.fillRect(Math.random() * 1200, Math.random() * 900, 80, 80);
        }
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      })),
      'base64'
    );
    await maker.close();

    const pages = [];
    let started = false;
    let answers = 0;
    let end = 0;

    const runBot = async (row, n) => {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      page.on('pageerror', (err) => problem(`Page error: ${err.message}`));
      page.on('console', (msg) => msg.type() === 'error' && !/401|Failed to load resource/.test(msg.text()) && problem(`Console error: ${msg.text()}`));
      await page.route('**/api/team/code', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ sentTo: 'bo•••@example.com', wait: 60, minutes: 10 }) }));
      pages.push(page);
      const shot = async (why) => {
        problem(why);
        await page.screenshot({ path: `${SHOTS}/bot${n}-${Date.now()}.png` }).catch(() => {});
      };
      try {
        await sleep(Math.random() * 3000);
        let t = performance.now();
        await page.goto(BASE + '/');
        note('Login page load', performance.now() - t);
        await page.fill('#name', row.name);
        await page.click('#submit');
        await page.waitForSelector('#code-step:not([hidden])');
        const code = (await api(`/api/admin/teams/${row.id}/code`, { method: 'POST' }, admin)).body.code;
        t = performance.now();
        await page.fill('#code', code);
        await page.waitForURL('**/lobby', { timeout: 30000 });
        await page.goto(BASE + '/play');
        await page.waitForSelector('#waiting:not([hidden]), #question-form:not([hidden])', { timeout: 30000 });
        note('Code typed → team screen', performance.now() - t);

        while (!started) await sleep(200);
        t = performance.now();
        await page.waitForSelector('#question-form:not([hidden])', { timeout: 30000 });
        await page.waitForFunction(() => document.getElementById('decrypt').textContent.includes('DECRYPTED'), null, { timeout: 30000 });
        note('Start pressed → first clue decrypted', performance.now() - t);

        let nextAnswer = Date.now() + 20000 + Math.random() * 40000;
        while (Date.now() < end) {
          if (Date.now() < nextAnswer) {
            await sleep(1000);
            continue;
          }
          const form = await page.$('#question-form:not([hidden])');
          if (!form) {
            await sleep(2000);
            continue;
          }
          if (await page.$('#media-box:not([hidden])')) {
            t = performance.now();
            await page.setInputFiles('#media', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });
            await page.click('#submit');
            const done = await page.waitForSelector('#stage:not([hidden])', { timeout: 30000 }).catch(() => null);
            if (done) note('Task sent → waiting screen', performance.now() - t);
            else await shot('Task was not sent within 30 s');
            nextAnswer = Date.now() + 30000;
            continue;
          }
          const title = await page.textContent('#q-title');
          const how = await page.textContent('#how');
          const needPhoto = /Upload a photo as your answer|both are needed/.test(how);
          const needText = !/Upload a photo as your answer/.test(how);
          if (needText) await page.fill('#answer', answerByText.get((await page.textContent('#q-text')).replace(/\s+/g, ' ').trim()) || 'test');
          if (needPhoto) {
            t = performance.now();
            await page.setInputFiles('#photo', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });
            await page.waitForFunction(() => /Photo saved|Photo not saved/.test(document.getElementById('saved').textContent), null, { timeout: 30000 }).catch(() => problem('Photo save took over 30 s'));
            note('Photo attached → saved', performance.now() - t);
          }
          t = performance.now();
          await page.click('#submit');
          const sent = await page.waitForSelector('#sent:not([hidden])', { timeout: 30000 }).catch(() => null);
          if (!sent) {
            await shot(`No "Answer sent" card: ${(await page.textContent('#error').catch(() => '')) || 'no message'}`);
            nextAnswer = Date.now() + 30000;
            continue;
          }
          note('Submit → "Answer sent" card', performance.now() - t);
          answers++;
          const underCard = await page
            .waitForFunction(
              (old) => {
                const open = !document.getElementById('sent').hidden;
                if (!open) return 'closed';
                return document.getElementById('q-title').textContent !== old ? 'changed' : false;
              },
              title,
              { polling: 50, timeout: 30000 }
            )
            .then((h) => h.jsonValue())
            .catch(() => 'closed');
          if (underCard === 'changed') await shot('Next clue started decoding under the "Answer sent" card');
          const moved = await page
            .waitForFunction((old) => {
              const done = document.getElementById('decrypt').textContent.includes('DECRYPTED');
              const title = document.getElementById('q-title').textContent;
              return (done && title !== old) || !document.getElementById('stage').hidden || !document.getElementById('ended').hidden;
            }, title, { timeout: 30000 })
            .catch(() => null);
          if (moved) note('Submit → next clue decrypted', performance.now() - t);
          else await shot('Next clue did not appear within 30 s');
          nextAnswer = Date.now() + 40000 + Math.random() * 40000;
        }
      } catch (err) {
        await shot(`Bot stopped: ${err.message.split('\n')[0]}`);
      }
    };

    const photoBlob = new Blob([photo], { type: 'image/jpeg' });
    let lightAnswers = 0;
    const lightBot = async (cookie) => {
      await sleep(Math.random() * 15000);
      let nextAnswer = Date.now() + 45000 + Math.random() * 60000;
      let nextDraft = Date.now() + 20000 + Math.random() * 20000;
      while (Date.now() < end) {
        const q = (await timed('Light bots: clue check', '/api/team/state', {}, cookie)).body.question;
        if (q && q.kind === 'task') {
          const form = new FormData();
          form.append('file', photoBlob, 'photo.jpg');
          await timed('Light bots: task sent', '/api/team/task', { method: 'POST', body: form }, cookie);
          await sleep(15000);
          continue;
        }
        if (q && Date.now() >= nextDraft) {
          const draft = new FormData();
          draft.append('questionId', q.id);
          draft.append('text', 'typing an answer');
          await timed('Light bots: draft save', '/api/team/draft', { method: 'POST', body: draft }, cookie);
          nextDraft = Date.now() + 30000 + Math.random() * 30000;
        }
        if (q && Date.now() >= nextAnswer) {
          const form = new FormData();
          form.append('questionId', q.id);
          form.append('answer', answerFor.get(q.id) || 'test');
          if (q.answerType !== 'text') form.append('photo', photoBlob, 'photo.jpg');
          const r = await timed('Light bots: answer sent', '/api/team/answer', { method: 'POST', body: form }, cookie);
          if (r.res && r.res.ok) lightAnswers++;
          await timed('Light bots: clue check', '/api/team/state', {}, cookie);
          nextAnswer = Date.now() + 60000 + Math.random() * 60000;
        }
        await sleep(15000);
      }
    };
    const adminScreen = async () => {
      while (Date.now() < end) {
        await timed('Admin screen refresh', '/api/admin/status', {}, admin);
        await timed('Admin screen refresh', '/api/admin/tasks', {}, admin);
        await sleep(10000);
      }
    };

    const running = bots.map((row, i) => runBot(row, i + 1));
    const lightCookies = (
      await Promise.all(
        lights.map(async (row) => {
          for (let attempt = 1; attempt <= 3; attempt++) {
            const code = (await api(`/api/admin/teams/${row.id}/code`, { method: 'POST' }, admin).catch(() => ({ body: {} }))).body.code;
            if (!code) {
              await sleep(2000);
              continue;
            }
            const r = await timed('Light bots: login', '/api/team/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: row.name, code }) });
            if (r.res && r.res.ok) return r.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
            await sleep(2000);
          }
          problem('Light bot could not log in after 3 tries');
          return null;
        })
      )
    ).filter(Boolean);
    if (LIGHT) console.log(`Light bots logged in: ${lightCookies.length}`);
    while (pages.length < bots.length) await sleep(500);
    await sleep(5000);
    if (oldMinutes < MINUTES + 2) await api('/api/admin/clock', { method: 'POST', body: JSON.stringify({ minutes: MINUTES + 2 }) }, admin);
    await api('/api/admin/clock/start', { method: 'POST' }, admin);
    console.log('Hunt started for the bots.');
    end = Date.now() + MINUTES * 60000;
    started = true;
    const progress = setInterval(() => console.log(`  …running, ${answers} answers from real browsers, ${lightAnswers} from light bots`), 60000);
    await Promise.all([...running, ...lightCookies.map(lightBot), adminScreen(), adminScreen()]);
    clearInterval(progress);
    console.log(`Answers sent: ${answers} from real browsers, ${lightAnswers} from light bots`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await cleanup();
  }

  console.log('\nTimings (what a player waits for)');
  for (const [kind, list] of Object.entries(timings)) {
    list.sort((a, b) => a - b);
    console.log(`${kind.padEnd(38)} n=${String(list.length).padStart(4)}  typical=${(pct(list, 0.5) / 1000).toFixed(2)}s  slowest 5%=${(pct(list, 0.95) / 1000).toFixed(2)}s`);
  }
  console.log('Problems:', Object.keys(problems).length ? problems : 'none');
  if (Object.keys(problems).length) console.log(`Screenshots of problems are in the "${SHOTS}" folder.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
