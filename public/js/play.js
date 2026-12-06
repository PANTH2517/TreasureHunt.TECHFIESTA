import { api, $, esc, fmtTime } from './api.js';
import { compressImage } from './image.js';
import { uploadPhoto } from './upload.js';

let state = null;
let shownClueId = null;
let photoFile = null;
let photoUrl = null;
let busy = false;
let historyKey = '';

function show(viewId) {
  for (const id of ['view-loading', 'view-lobby', 'view-paused', 'view-clue', 'view-finished', 'view-ended']) {
    $(id).hidden = id !== viewId;
  }
}

function showError(message, canRetry) {
  $('submit-error-text').textContent = message;
  $('retry-button').hidden = !canRetry;
  $('submit-error').hidden = !message;
}

function setStatus(text, percent) {
  $('upload-progress').hidden = !text;
  $('upload-status').textContent = text || '';
  $('upload-bar').style.width = `${percent || 0}%`;
}

function setPhoto(file) {
  photoFile = file;
  photoUrl = null;
  $('photo-preview').src = file ? URL.createObjectURL(file) : '';
  $('photo-frame').hidden = !file;
  $('photo-empty').hidden = Boolean(file);
}

async function load() {
  if (busy) return;
  try {
    state = await api('/api/team/state');
    $('connection').hidden = true;
    render();
  } catch (err) {
    if (err.status === 401) location.href = '/';
    $('connection').textContent = 'Connection lost. Retrying…';
    $('connection').hidden = false;
  }
}

function render() {
  $('team-name').textContent = state.teamName;
  $('progress-text').textContent = `COMPLETED: ${state.completed} / ${state.total}`;
  $('progress-bar').style.width = state.total ? `${(state.completed / state.total) * 100}%` : '0';
  $('state-badge').textContent = state.state;
  $('state-badge').className = `badge ${state.state}`;
  $('broadcast').hidden = !state.broadcast;
  $('broadcast-text').textContent = state.broadcast;

  if (state.state === 'waiting') show('view-lobby');
  else if (state.state === 'paused') show('view-paused');
  else if (state.state === 'ended') showEnded();
  else if (!state.clue) show('view-finished');
  else showClue();

  const key = `${state.completed}-${Boolean(state.submission)}`;
  if (key !== historyKey) {
    historyKey = key;
    loadHistory();
  }
}

function showClue() {
  show('view-clue');
  const clue = state.clue;
  if (clue.id !== shownClueId) {
    shownClueId = clue.id;
    $('answer').value = '';
    setPhoto(null);
    showError('');
  }
  $('clue-position').textContent = `CLUE ${clue.position} OF ${state.total}`;
  $('clue-points').textContent = `+${clue.points} pts`;
  $('clue-title').textContent = clue.title;
  $('clue-prompt').textContent = clue.prompt;

  const compulsory = clue.photoMode === 'compulsory';
  $('photo-badge').textContent = compulsory ? 'Compulsory' : 'Optional';
  $('photo-badge').className = `badge ${clue.photoMode}`;
  $('photo-hint-text').textContent = compulsory ? 'Photo required to submit.' : 'Photo optional for this clue.';

  $('hint-box').hidden = !clue.hasHint || (state.submission && !clue.hintText);
  $('hint-button').hidden = Boolean(clue.hintText);
  $('hint-cost').textContent = clue.hintPenalty ? `−${clue.hintPenalty} PTS` : 'FREE';
  $('hint-revealed').hidden = !clue.hintText;
  $('hint-text').textContent = clue.hintText || '';

  $('answer-form').hidden = Boolean(state.submission);
  $('receipt').hidden = !state.submission;
  if (state.submission) {
    $('receipt-code').textContent = state.submission.code;
    $('receipt-answer').textContent = state.submission.answerText;
    $('receipt-photo').textContent = state.submission.hasPhoto ? 'Attached' : 'Not attached';
    $('receipt-time').textContent = fmtTime(state.submission.submittedAt);
  }
}

async function showEnded() {
  show('view-ended');
  $('ended-text').textContent = state.leaderboardPublished
    ? 'Final results have been published.'
    : 'Submissions are closed. Judges are reviewing all answers. Results will appear here when ready.';
  $('final-board').hidden = !state.leaderboardPublished;
  if (state.leaderboardPublished) {
    const board = await api('/api/public/leaderboard');
    $('final-board-body').innerHTML = board.rows
      .map((r) => `<tr${r.teamName === state.teamName ? ' class="me"' : ''}><td>#${r.rank}</td><td>${esc(r.teamName)}</td><td>${r.total}</td></tr>`)
      .join('');
  }
}

async function loadHistory() {
  const items = await api('/api/team/history').catch(() => []);
  $('history').innerHTML = items.length
    ? `<ul class="history">${items
        .map((i) => `<li><span>${esc(i.clueTitle)}</span><span class="badge ${i.locked ? 'optional' : 'pending'}">${i.locked ? 'Locked' : 'Not locked'}</span></li>`)
        .join('')}</ul>`
    : 'None yet.';
}

async function submitAnswer() {
  const clue = state.clue;
  const answer = $('answer').value.trim();
  if (!answer) return showError('Enter your answer before submitting.');
  if (clue.photoMode === 'compulsory' && !photoFile) return showError('This clue needs a photo. Take or upload one first.');
  showError('');
  busy = true;
  $('submit-button').disabled = true;
  try {
    if (photoFile && !photoUrl) {
      setStatus('Compressing photo…', 0);
      const blob = await compressImage(photoFile);
      photoUrl = await uploadPhoto(blob, (p) => setStatus(`Uploading photo… ${p}%`, p));
    }
    setStatus('Saving answer…', 100);
    await api('/api/team/submit', 'POST', { clueId: clue.id, answer, photoUrl });
  } catch (err) {
    const canRetry = err.network || !err.status || err.status >= 500;
    showError(canRetry ? `${err.message} Your answer is still here.` : err.message, canRetry);
  }
  setStatus('');
  busy = false;
  $('submit-button').disabled = false;
  load();
}

$('answer-form').onsubmit = (e) => {
  e.preventDefault();
  submitAnswer();
};
$('retry-button').onclick = submitAnswer;

$('next-button').onclick = async () => {
  try {
    await api('/api/team/next', 'POST', { clueId: state.clue.id });
    window.scrollTo(0, 0);
    load();
  } catch (err) {
    $('next-error').textContent = err.message;
    $('next-error').hidden = false;
  }
};

$('hint-button').onclick = async () => {
  const cost = state.clue.hintPenalty ? `This costs ${state.clue.hintPenalty} points.` : 'This hint is free.';
  if (!confirm(`Unlock the hint? ${cost}`)) return;
  try {
    await api('/api/team/hint', 'POST', { clueId: state.clue.id });
    load();
  } catch (err) {
    alert(err.message);
  }
};

$('btn-camera').onclick = () => $('photo-camera').click();
$('btn-gallery').onclick = () => $('photo-gallery').click();
$('photo-camera').onchange = (e) => e.target.files[0] && setPhoto(e.target.files[0]);
$('photo-gallery').onchange = (e) => e.target.files[0] && setPhoto(e.target.files[0]);
$('photo-remove').onclick = () => setPhoto(null);

$('logout').onclick = async () => {
  if (!confirm('Log out?')) return;
  await api('/api/auth/team/logout', 'POST', {});
  location.href = '/';
};

load();
setInterval(load, 8000);
