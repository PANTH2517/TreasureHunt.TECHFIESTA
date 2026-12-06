import { api, $, esc, fmtTime } from './api.js';

let me = null;
let huntState = '';
let queuePage = 1;
let clues = [];

function flash(message, ok) {
  $('flash').className = ok ? 'success' : 'error';
  $('flash').textContent = message;
  $('flash').hidden = false;
  setTimeout(() => ($('flash').hidden = true), 4000);
}

async function run(action, successMessage) {
  try {
    await action();
    if (successMessage) flash(successMessage, true);
  } catch (err) {
    flash(err.message);
  }
}

const loaders = {
  overview: loadOverview,
  teams: loadTeams,
  queue: loadQueue,
  clues: loadClues,
  event: loadEvent,
  leaderboard: loadLeaderboard,
  staff: loadStaff,
  audit: loadAudit,
};

function openTab(name) {
  for (const button of document.querySelectorAll('[data-tab]')) {
    button.setAttribute('aria-selected', String(button.dataset.tab === name));
    $(`tab-${button.dataset.tab}`).hidden = button.dataset.tab !== name;
  }
  location.hash = name;
  run(loaders[name]);
}

function stat(label, value) {
  return `<div class="stat"><span class="muted">${label}</span><b>${value}</b></div>`;
}

function setState(state) {
  huntState = state;
  $('hunt-state').textContent = state;
  $('hunt-state').className = `badge ${state}`;
}

async function loadOverview() {
  const o = await api('/api/admin/overview');
  setState(o.state);
  $('team-stats').innerHTML =
    stat('Registered', o.teams.registered) +
    stat('Active', o.teams.active) +
    stat('Idle', o.teams.idle) +
    stat('Disconnected', o.teams.disconnected) +
    stat('Completed', o.teams.completed);
  $('submission-stats').innerHTML =
    stat('Total', o.submissions.total) +
    stat('Pending', o.submissions.pending) +
    stat('Approved', o.submissions.approved) +
    stat('Partial', o.submissions.partial) +
    stat('Rejected', o.submissions.rejected) +
    stat('Text match', o.submissions.textMatch);
  $('distribution').innerHTML = o.clues
    .map((c) => `<tr><td>${c.sequence}</td><td>${esc(c.title)}</td><td>${c.teamsOnClue}</td><td>${c.submissions}</td><td>${c.active ? 'Yes' : 'No'}</td></tr>`)
    .join('');
}

async function loadTeams() {
  const teams = await api(`/api/admin/teams?search=${encodeURIComponent($('team-search').value)}`);
  $('team-rows').innerHTML = teams.length
    ? teams
        .map(
          (t) => `<tr>
            <td>${esc(t.name)}</td>
            <td><span class="badge ${t.status}">${t.status}</span>${t.completedAt ? ' <span class="badge approved">finished</span>' : ''}</td>
            <td>${t.completedClues}</td>
            <td>${t.submissions}</td>
            <td>${fmtTime(t.lastActiveAt)}</td>
            <td class="row">
              <button type="button" class="secondary" data-inspect="${t.id}">Inspect</button>
              ${me.role === 'admin' ? `<button type="button" class="secondary" data-reset="${t.id}" data-name="${esc(t.name)}">Reset password</button>` : ''}
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="6" class="muted">No teams found.</td></tr>';
}

async function inspectTeam(id) {
  const t = await api(`/api/admin/teams/${id}`);
  $('td-title').textContent = t.name;
  $('td-body').innerHTML = `
    <p class="small muted">Status: ${t.status} · Registered: ${fmtTime(t.registeredAt)} · Last active: ${fmtTime(t.lastActiveAt)} · Hints used: ${t.hintsUsed}</p>
    <div class="table-wrap"><table>
      <thead><tr><th>Clue</th><th>Answer</th><th>Text check</th><th>Photo</th><th>Submitted</th><th>Review</th><th>Points</th></tr></thead>
      <tbody>${
        t.submissions
          .map(
            (s) => `<tr>
              <td>${s.clueSequence}</td>
              <td>${esc(s.answerText)}</td>
              <td><span class="badge ${s.textCheck}">${s.textCheck}</span></td>
              <td>${s.photoUrl ? `<a href="${esc(s.photoUrl)}" target="_blank" rel="noopener">View</a>` : '—'}</td>
              <td>${fmtTime(s.submittedAt)}</td>
              <td><span class="badge ${s.reviewStatus}">${s.reviewStatus}</span></td>
              <td>${s.awardedPoints}</td>
            </tr>`
          )
          .join('') || '<tr><td colspan="7" class="muted">No submissions yet.</td></tr>'
      }</tbody>
    </table></div>`;
  $('team-dialog').showModal();
}

async function resetPassword(id, name) {
  const password = prompt(`New password for ${name} (at least 6 characters):`);
  if (!password) return;
  await api(`/api/admin/teams/${id}/reset-password`, 'POST', { password });
  flash(`Password reset for ${name}. Their old sessions are logged out.`, true);
}

async function loadQueue() {
  if (!clues.length) clues = await api('/api/admin/clues');
  if ($('q-clue').options.length === 1) {
    $('q-clue').innerHTML += clues.map((c) => `<option value="${c.sequence}">#${c.sequence} ${esc(c.title)}</option>`).join('');
  }
  const params = new URLSearchParams({
    clue: $('q-clue').value,
    team: $('q-team').value,
    status: $('q-status').value,
    textCheck: $('q-text').value,
    page: queuePage,
  });
  const data = await api(`/api/admin/submissions?${params}`);
  const overview = await api('/api/admin/overview');
  setState(overview.state);
  const canJudge = huntState === 'ended';
  $('queue-locked').hidden = canJudge;
  $('queue-count').textContent = `${data.total} submission(s)`;
  $('queue-items').innerHTML =
    data.items
      .map((s) => {
        const clue = s.clue || { title: '(deleted clue)', points: 0, acceptedAnswers: [] };
        return `<article class="qcard ${s.reviewStatus}">
          <div class="qcard-head">
            <div><strong>${esc(s.teamName)}</strong><div class="small muted mono">CLUE ${s.clueSequence}: ${esc(clue.title)}</div></div>
            <span class="badge ${s.reviewStatus}">${s.reviewStatus}</span>
          </div>
          <div class="qcard-photo">${s.photoUrl ? `<a href="${esc(s.photoUrl)}" target="_blank" rel="noopener"><img src="${esc(s.photoUrl)}" alt="Photo from ${esc(s.teamName)}"></a>` : '<span class="small muted">No photo</span>'}</div>
          <div class="qcard-body">
            <div class="answer-line"><span>"${esc(s.answerText)}"</span><span class="badge ${s.textCheck}">${s.textCheck === 'match' ? 'Text match' : 'No match'}</span></div>
            <div class="small muted">Expected: ${esc(clue.acceptedAnswers.join(', ') || '—')} · Max ${clue.points} pts · Submitted ${fmtTime(s.submittedAt)}</div>
            ${s.reviewerName ? `<div class="small muted">Reviewed by ${esc(s.reviewerName)} · ${s.awardedPoints} pts</div>` : ''}
            <input placeholder="Notes (optional)" id="notes-${s._id}" ${canJudge ? '' : 'disabled'}>
            <div class="verdicts">
              <button type="button" class="approve" data-verdict="approved" data-id="${s._id}" ${canJudge ? '' : 'disabled'}>Approve</button>
              <button type="button" class="partial" data-verdict="partial" data-id="${s._id}" ${canJudge ? '' : 'disabled'}>Partial</button>
              <button type="button" class="reject" data-verdict="rejected" data-id="${s._id}" ${canJudge ? '' : 'disabled'}>Reject</button>
            </div>
          </div>
        </article>`;
      })
      .join('') || '<p class="muted">Nothing to show.</p>';
  $('queue-pager').innerHTML = `
    <button type="button" class="secondary" data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>Previous</button>
    <span class="small muted">Page ${data.page} of ${data.pages}</span>
    <button type="button" class="secondary" data-page="${data.page + 1}" ${data.page >= data.pages ? 'disabled' : ''}>Next</button>`;
}

async function loadClues() {
  clues = await api('/api/admin/clues');
  $('clue-rows').innerHTML =
    clues
      .map(
        (c) => `<tr>
          <td>${c.sequence}</td>
          <td>${esc(c.title)}</td>
          <td><span class="badge ${c.photoMode}">${c.photoMode}</span></td>
          <td>${c.points}</td>
          <td>${esc(c.acceptedAnswers.join(', '))}</td>
          <td>${c.hintText ? `Yes (−${c.hintPenalty})` : 'No'}</td>
          <td>${c.active ? 'Yes' : 'No'}</td>
          <td class="row">
            <button type="button" class="secondary" data-edit="${c._id}">Edit</button>
            <button type="button" class="danger" data-delete="${c._id}">Delete</button>
          </td>
        </tr>`
      )
      .join('') || '<tr><td colspan="8" class="muted">No clues yet. Add one below.</td></tr>';
}

function fillClueForm(c) {
  $('clue-form-title').textContent = c ? `Edit clue #${c.sequence}` : 'Add clue';
  $('c-id').value = c ? c._id : '';
  $('c-sequence').value = c ? c.sequence : clues.length + 1;
  $('c-points').value = c ? c.points : 10;
  $('c-photo').value = c ? c.photoMode : 'optional';
  $('c-title').value = c ? c.title : '';
  $('c-prompt').value = c ? c.prompt : '';
  $('c-answers').value = c ? c.acceptedAnswers.join('\n') : '';
  $('c-hint').value = c ? c.hintText : '';
  $('c-hint-penalty').value = c ? c.hintPenalty : 0;
  $('c-active').checked = c ? c.active : true;
}

async function saveClue() {
  const body = {
    sequence: $('c-sequence').value,
    points: $('c-points').value,
    photoMode: $('c-photo').value,
    title: $('c-title').value,
    prompt: $('c-prompt').value,
    acceptedAnswers: $('c-answers').value,
    hintText: $('c-hint').value,
    hintPenalty: $('c-hint-penalty').value,
    active: $('c-active').checked,
  };
  const id = $('c-id').value;
  await api(id ? `/api/admin/clues/${id}` : '/api/admin/clues', id ? 'PUT' : 'POST', body);
  await loadClues();
  fillClueForm(null);
}

async function loadEvent() {
  const o = await api('/api/admin/overview');
  setState(o.state);
  $('event-state').textContent = o.state;
  $('event-state').className = `badge ${o.state}`;
}

async function eventAction(action) {
  const body = {};
  if (action === 'end') {
    const text = prompt('Ending the hunt locks every submission and cannot be undone. Type END to confirm.');
    if (text !== 'END') return;
    body.confirmText = 'END';
  } else if (!confirm(`${action[0].toUpperCase()}${action.slice(1)} the hunt?`)) {
    return;
  }
  const result = await api(`/api/admin/event/${action}`, 'POST', body);
  setState(result.state);
  await loadEvent();
  flash(`Hunt is now ${result.state}.`, true);
}

async function loadLeaderboard() {
  const lb = await api('/api/admin/leaderboard');
  setState(lb.state);
  $('lb-status').textContent = lb.published ? 'Published' : 'Hidden';
  $('lb-rows').innerHTML =
    lb.rows
      .map(
        (r) => `<tr>
          <td>#${r.rank}</td>
          <td>${esc(r.teamName)}</td>
          <td><strong>${r.total}</strong></td>
          <td>${r.points}</td>
          <td>${r.hintPenalty ? `−${r.hintPenalty}` : '0'}</td>
          <td>${r.approved}</td>
          <td>${r.partial}</td>
          <td>${r.pending}</td>
          <td>${fmtTime(r.lastValidAt)}</td>
        </tr>`
      )
      .join('') || '<tr><td colspan="9" class="muted">No teams yet.</td></tr>';
}

async function publish(value) {
  await api('/api/admin/leaderboard/publish', 'POST', { publish: value });
  await loadLeaderboard();
  flash(value ? 'Leaderboard published.' : 'Leaderboard hidden.', true);
}

async function loadStaff() {
  const staff = await api('/api/admin/staff');
  $('staff-rows').innerHTML = staff
    .map((s) => `<tr><td>${esc(s.username)}</td><td>${s.role}</td><td>${fmtTime(s.createdAt)}</td></tr>`)
    .join('');
}

async function loadAudit() {
  const logs = await api('/api/admin/audit');
  $('audit-rows').innerHTML =
    logs
      .map((l) => `<tr><td>${fmtTime(l.createdAt)}</td><td>${esc(l.actorName)}</td><td>${esc(l.action)}</td><td class="small">${esc(JSON.stringify(l.details || {}))}</td></tr>`)
      .join('') || '<tr><td colspan="4" class="muted">No entries yet.</td></tr>';
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) openTab(t.dataset.tab);
  if (t.dataset.inspect) run(() => inspectTeam(t.dataset.inspect));
  if (t.dataset.reset) run(() => resetPassword(t.dataset.reset, t.dataset.name));
  if (t.dataset.page) {
    queuePage = Number(t.dataset.page);
    run(loadQueue);
  }
  if (t.dataset.verdict) {
    const notes = $(`notes-${t.dataset.id}`).value;
    run(async () => {
      await api(`/api/admin/submissions/${t.dataset.id}/evaluate`, 'POST', { verdict: t.dataset.verdict, notes });
      await loadQueue();
    }, 'Evaluation saved.');
  }
  if (t.dataset.edit) fillClueForm(clues.find((c) => c._id === t.dataset.edit));
  if (t.dataset.delete && confirm('Delete this clue?')) {
    run(async () => {
      await api(`/api/admin/clues/${t.dataset.delete}`, 'DELETE');
      await loadClues();
    }, 'Clue deleted.');
  }
  if (t.dataset.action) run(() => eventAction(t.dataset.action));
});

$('team-filter').onsubmit = (e) => {
  e.preventDefault();
  run(loadTeams);
};
$('queue-filter').onsubmit = (e) => {
  e.preventDefault();
  queuePage = 1;
  run(loadQueue);
};
$('clue-form').onsubmit = (e) => {
  e.preventDefault();
  run(saveClue, 'Clue saved.');
};
$('clue-clear').onclick = () => fillClueForm(null);
$('broadcast-form').onsubmit = (e) => {
  e.preventDefault();
  run(() => api('/api/admin/event/broadcast', 'POST', { message: $('broadcast-msg').value }), 'Broadcast updated.');
};
$('lb-publish').onclick = () => run(() => publish(true));
$('lb-unpublish').onclick = () => run(() => publish(false));
$('staff-form').onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    await api('/api/admin/staff', 'POST', {
      username: $('st-username').value,
      password: $('st-password').value,
      role: $('st-role').value,
    });
    $('staff-form').reset();
    await loadStaff();
  }, 'Staff member added.');
};
$('td-close').onclick = () => $('team-dialog').close();
$('logout').onclick = async () => {
  await api('/api/auth/staff/logout', 'POST', {});
  location.href = '/admin/login';
};

try {
  me = await api('/api/auth/staff/me');
} catch (err) {
  location.href = '/admin/login';
  throw err;
}
$('whoami').textContent = `${me.username} (${me.role})`;
if (me.role !== 'admin') {
  for (const el of document.querySelectorAll('[data-admin]')) el.remove();
}
const start = location.hash.slice(1);
openTab(document.querySelector(`[data-tab="${start}"]`) ? start : 'overview');
fillClueForm(null);
setInterval(() => {
  if (!$('tab-overview').hidden) run(loadOverview);
}, 15000);
