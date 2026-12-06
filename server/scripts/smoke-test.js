const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'change-me-now';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function client() {
  const jar = new Map();
  return async function call(method, path, body, form) {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) });
    for (const c of res.headers.getSetCookie()) {
      const [k, ...v] = c.split(';')[0].split('=');
      jar.set(k, v.join('='));
    }
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data };
  };
}

let failures = 0;
function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}

async function main() {
  const admin = client();
  let r = await admin('POST', '/api/auth/staff/login', { username: ADMIN_USER, password: ADMIN_PASS });
  check('admin login', r.status === 200, r.data);

  r = await admin('POST', '/api/admin/clues', { sequence: 1, title: 'Library', prompt: 'Find the oldest book.', acceptedAnswers: 'atlas\nworld atlas', points: 10, hintText: 'Top shelf', hintPenalty: 2, photoMode: 'optional' });
  check('add clue 1', r.status === 201, r.data);
  r = await admin('POST', '/api/admin/clues', { sequence: 2, title: 'Fountain', prompt: 'Photo at the fountain.', acceptedAnswers: 'fountain', points: 20, photoMode: 'compulsory' });
  check('add clue 2', r.status === 201, r.data);

  const teamA = client();
  const teamB = client();
  r = await teamA('POST', '/api/auth/team/register', { name: 'Alpha', password: 'secret1' });
  check('register Alpha', r.status === 201, r.data);
  r = await teamB('POST', '/api/auth/team/register', { name: 'Bravo', password: 'secret2' });
  check('register Bravo', r.status === 201, r.data);
  r = await client()('POST', '/api/auth/team/register', { name: 'alpha', password: 'secret3' });
  check('duplicate name blocked', r.status === 409, r.data);
  r = await client()('POST', '/api/auth/team/login', { name: 'Alpha', password: 'wrong' });
  check('wrong password rejected', r.status === 401, r.data);

  r = await teamA('GET', '/api/team/state');
  check('lobby before start', r.data.state === 'waiting' && r.data.clue === null, r.data);

  r = await admin('POST', '/api/admin/event/start', {});
  check('start hunt', r.data.state === 'live', r.data);

  r = await teamA('GET', '/api/team/state');
  const clue1 = r.data.clue;
  check('team sees clue 1', clue1 && clue1.position === 1 && !clue1.acceptedAnswers, r.data);

  r = await teamA('POST', '/api/team/hint', { clueId: clue1.id });
  check('hint unlocked', r.data.hintText === 'Top shelf', r.data);

  r = await teamA('POST', '/api/team/submit', { clueId: clue1.id, answer: 'World Atlas' });
  check('submit clue 1', r.status === 201 && r.data.code, r.data);
  r = await teamA('POST', '/api/team/submit', { clueId: clue1.id, answer: 'changed' });
  check('resubmit returns same receipt', r.status === 200 && r.data.answerText === 'World Atlas', r.data);

  r = await teamA('POST', '/api/team/next', { clueId: clue1.id });
  check('next locks clue 1', r.status === 200, r.data);
  r = await teamA('GET', '/api/team/state');
  const clue2 = r.data.clue;
  check('team on clue 2', clue2 && clue2.position === 2 && r.data.completed === 1, r.data);

  r = await teamA('POST', '/api/team/submit', { clueId: clue2.id, answer: 'fountain' });
  check('compulsory photo enforced', r.status === 400, r.data);

  const form = new FormData();
  form.append('photo', new Blob([PNG], { type: 'image/png' }), 'p.png');
  r = await teamA('POST', '/api/team/upload', undefined, form);
  check('photo upload', r.status === 201 && r.data.url, r.data);
  r = await teamA('POST', '/api/team/submit', { clueId: clue2.id, answer: 'fountain', photoUrl: r.data.url });
  check('submit clue 2 with photo', r.status === 201, r.data);

  r = await teamB('GET', '/api/team/state');
  r = await teamB('POST', '/api/team/submit', { clueId: r.data.clue.id, answer: 'dictionary' });
  check('Bravo submits clue 1', r.status === 201, r.data);

  r = await admin('POST', '/api/admin/event/pause', {});
  check('pause hunt', r.data.state === 'paused', r.data);
  r = await teamB('POST', '/api/team/next', { clueId: 'x' });
  check('actions blocked while paused', r.status === 423, r.data);
  r = await admin('POST', '/api/admin/event/resume', {});
  check('resume hunt', r.data.state === 'live', r.data);

  r = await admin('POST', '/api/admin/event/broadcast', { message: 'Meet at the gate' });
  r = await teamB('GET', '/api/team/state');
  check('broadcast visible to team', r.data.broadcast === 'Meet at the gate', r.data);

  r = await admin('GET', '/api/admin/overview');
  check('overview counts', r.data.teams.registered === 2 && r.data.submissions.total === 3, r.data);

  const sub = (await admin('GET', '/api/admin/submissions?status=pending')).data.items[0];
  r = await admin('POST', `/api/admin/submissions/${sub._id}/evaluate`, { verdict: 'approved' });
  check('judging blocked during hunt', r.status === 409, r.data);

  r = await admin('POST', '/api/admin/event/end', {});
  check('end needs confirmation', r.status === 400, r.data);
  r = await admin('POST', '/api/admin/event/end', { confirmText: 'END' });
  check('end hunt', r.data.state === 'ended', r.data);

  r = await teamA('GET', '/api/team/history');
  check('submissions locked at end', r.data.every((s) => s.locked), r.data);

  r = await client()('GET', '/api/public/leaderboard');
  check('leaderboard hidden before publish', r.data.published === false && r.data.rows.length === 0, r.data);

  const items = (await admin('GET', '/api/admin/submissions')).data.items;
  const find = (team, seq) => items.find((s) => s.teamName === team && s.clueSequence === seq);
  await admin('POST', `/api/admin/submissions/${find('Alpha', 1)._id}/evaluate`, { verdict: 'approved' });
  await admin('POST', `/api/admin/submissions/${find('Alpha', 2)._id}/evaluate`, { verdict: 'partial' });
  r = await admin('POST', `/api/admin/submissions/${find('Bravo', 1)._id}/evaluate`, { verdict: 'rejected', notes: 'wrong book' });
  check('evaluate submissions', r.status === 200, r.data);

  r = await admin('GET', '/api/admin/leaderboard');
  const alpha = r.data.rows.find((x) => x.teamName === 'Alpha');
  check('Alpha total = 10 + 10 - 2', alpha && alpha.total === 18 && alpha.rank === 1, r.data);

  r = await admin('POST', '/api/admin/leaderboard/publish', { publish: true });
  r = await client()('GET', '/api/public/leaderboard');
  check('public leaderboard published', r.data.published && r.data.rows[0].teamName === 'Alpha', r.data);

  r = await admin('GET', '/api/admin/export/standings');
  check('CSV export', r.status === 200 && String(r.data).includes('Alpha'), r.data);

  r = await admin('POST', '/api/admin/staff', { username: 'judge1', password: 'judgepass1', role: 'judge' });
  check('add judge', r.status === 201, r.data);
  const judge = client();
  await judge('POST', '/api/auth/staff/login', { username: 'judge1', password: 'judgepass1' });
  r = await judge('GET', '/api/admin/submissions');
  check('judge can see queue', r.status === 200, r.data);
  r = await judge('POST', '/api/admin/event/start', {});
  check('judge cannot control event', r.status === 403, r.data);

  const teams = (await admin('GET', '/api/admin/teams')).data;
  r = await admin('POST', `/api/admin/teams/${teams[1].id}/reset-password`, { password: 'newpass1' });
  r = await teamB('GET', '/api/team/state');
  check('password reset logs team out', r.status === 401, r.data);

  r = await admin('GET', '/api/admin/audit');
  check('audit log recorded', r.data.length > 5, r.data.length);

  console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
