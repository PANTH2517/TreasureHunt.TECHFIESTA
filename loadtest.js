const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const PASSWORD = process.env.ADMIN_PASSWORD;
const TEAMS = Number(process.env.TEAMS || 250);
const MINUTES = Number(process.env.MINUTES || 4);
const PHOTO_KB = Number(process.env.PHOTO_KB || 150);

const stats = {};
const errors = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const cookieOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
const pct = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))];
const photo = new Blob([Buffer.alloc(PHOTO_KB * 1024, 7)], { type: 'image/jpeg' });

function record(kind, ms, ok, message) {
  (stats[kind] ||= []).push(ms);
  if (!ok) errors[`${kind}: ${message}`] = (errors[`${kind}: ${message}`] || 0) + 1;
}

async function call(kind, path, opts = {}, cookie) {
  const start = performance.now();
  try {
    const res = await fetch(BASE + path, { ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) } });
    const body = await res.json().catch(() => ({}));
    record(kind, performance.now() - start, res.ok, `${res.status} ${body.error || ''}`.trim());
    return { res, body };
  } catch (err) {
    record(kind, performance.now() - start, false, err.cause?.code || err.message);
    return { res: null, body: {} };
  }
}

async function main() {
  if (!PASSWORD) throw new Error('Set ADMIN_PASSWORD first.');
  console.log(`Load test on ${BASE}: ${TEAMS} teams for ${MINUTES} minutes`);
  const login = await call('adminLogin', '/api/admin/login', json({ password: PASSWORD }));
  if (!login.res || !login.res.ok) throw new Error('Admin login failed. Check BASE and ADMIN_PASSWORD.');
  const admin = cookieOf(login.res);

  const status = (await call('adminStatus', '/api/admin/status', {}, admin)).body;
  if (status.state !== 'live' || status.clock.started || status.answers > 0) {
    const found = [`status: ${status.state}`, `clock started: ${status.clock && status.clock.started ? 'yes' : 'no'}`, `answers: ${status.answers}`].join(', ');
    throw new Error(`The hunt must be "Not started" with 0 answers. Found ${found}. Press "Restart hunt" in Admin first. Nothing was changed.`);
  }
  const oldMinutes = status.huntMinutes;
  const answerFor = new Map((await call('adminQuestions', '/api/admin/questions', {}, admin)).body.map((q) => [q._id, String(q.answer || 'test').split('|')[0].trim()]));

  for (let i = 1; i <= TEAMS; i++) {
    await call('createTeam', '/api/admin/teams', json({ name: `Load Team ${i}`, leader: `Load Leader ${i}`, mobile: `90000${String(i).padStart(5, '0')}`, email: `load${i}@example.com` }), admin);
  }
  const rows = (await call('adminTeams', '/api/admin/teams', {}, admin)).body;
  const loadTeams = rows.filter((r) => /^Load Team \d+$/.test(r.name));
  console.log(`Test teams ready: ${loadTeams.length}`);

  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    console.log('Cleaning up: restarting the hunt and deleting the test teams…');
    await call('cleanupRestart', '/api/admin/restart', { method: 'POST' }, admin);
    if (oldMinutes < MINUTES + 2) await call('cleanupLength', '/api/admin/clock', json({ minutes: oldMinutes }), admin);
    for (const row of loadTeams) await call('cleanupDelete', `/api/admin/teams/${row.id}`, { method: 'DELETE' }, admin);
    console.log('Clean-up done.');
  };
  process.on('SIGINT', async () => {
    console.log('Stopped early.');
    await cleanup();
    process.exit(1);
  });

  try {
    let t0 = performance.now();
    const cookies = await Promise.all(
      loadTeams.map(async (row) => {
        const code = (await call('adminShowCode', `/api/admin/teams/${row.id}/code`, { method: 'POST' }, admin)).body.code;
        const r = await call('teamVerify', '/api/team/verify', json({ name: row.name, code }));
        return r.res && r.res.ok ? cookieOf(r.res) : null;
      })
    );
    console.log(`${cookies.filter(Boolean).length} teams logged in at the same time in ${Math.round(performance.now() - t0)} ms`);

    await Promise.all(cookies.filter(Boolean).map((c) => call('teamStateWaiting', '/api/team/state', {}, c)));
    if (oldMinutes < MINUTES + 2) await call('setLength', '/api/admin/clock', json({ minutes: MINUTES + 2 }), admin);
    await call('startHunt', '/api/admin/clock/start', { method: 'POST' }, admin);
    t0 = performance.now();
    await Promise.all(cookies.filter(Boolean).map((c) => call('firstClueAtStart', '/api/team/state', {}, c)));
    console.log(`All teams got their first clue at the start in ${Math.round(performance.now() - t0)} ms`);

    const end = Date.now() + MINUTES * 60000;
    let answers = 0;
    let tasks = 0;
    const team = async (cookie) => {
      await sleep(Math.random() * 15000);
      let nextAnswer = Date.now() + 45000 + Math.random() * 60000;
      let nextDraft = Date.now() + 20000 + Math.random() * 20000;
      while (Date.now() < end) {
        const { body } = await call('teamState', '/api/team/state', {}, cookie);
        const q = body.question;
        if (q && q.kind === 'task') {
          const form = new FormData();
          form.append('file', photo, 'photo.jpg');
          const r = await call('teamTask', '/api/team/task', { method: 'POST', body: form }, cookie);
          if (r.res && r.res.ok) tasks++;
          await sleep(15000);
          continue;
        }
        if (q && Date.now() >= nextDraft) {
          const draft = new FormData();
          draft.append('questionId', q.id);
          draft.append('text', 'typing an answer');
          await call('teamDraft', '/api/team/draft', { method: 'POST', body: draft }, cookie);
          nextDraft = Date.now() + 30000 + Math.random() * 30000;
        }
        if (q && Date.now() >= nextAnswer) {
          const form = new FormData();
          form.append('questionId', q.id);
          form.append('answer', answerFor.get(q.id) || 'test');
          if (q.answerType !== 'text') form.append('photo', photo, 'photo.jpg');
          const r = await call('teamAnswer', '/api/team/answer', { method: 'POST', body: form }, cookie);
          if (r.res && r.res.ok) answers++;
          await call('teamState', '/api/team/state', {}, cookie);
          nextAnswer = Date.now() + 60000 + Math.random() * 60000;
        }
        await sleep(15000);
      }
    };
    const adminLoop = async () => {
      while (Date.now() < end) {
        await call('adminStatus', '/api/admin/status', {}, admin);
        await call('adminTasks', '/api/admin/tasks', {}, admin);
        await sleep(10000);
      }
    };
    const progress = setInterval(() => console.log(`  …running, ${answers} answers so far`), 60000);
    await Promise.all([...cookies.filter(Boolean).map(team), adminLoop(), adminLoop()]);
    clearInterval(progress);
    console.log(`Answers accepted: ${answers}. Location tasks sent: ${tasks}`);
  } finally {
    await cleanup();
  }

  console.log('\nResponse times');
  for (const [kind, list] of Object.entries(stats)) {
    list.sort((a, b) => a - b);
    console.log(`${kind.padEnd(18)} n=${String(list.length).padStart(5)}  p50=${pct(list, 0.5).toFixed(0).padStart(5)}ms  p95=${pct(list, 0.95).toFixed(0).padStart(5)}ms  max=${list[list.length - 1].toFixed(0).padStart(5)}ms`);
  }
  console.log('Errors:', Object.keys(errors).length ? errors : 'none');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
