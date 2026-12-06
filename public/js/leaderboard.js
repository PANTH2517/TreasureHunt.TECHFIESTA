import { api, $, esc } from './api.js';

const data = await api('/api/public/leaderboard');
$('hidden-note').hidden = data.published;
$('board').hidden = !data.published;
$('rows').innerHTML = data.rows.map((r) => `<tr><td>#${r.rank}</td><td>${esc(r.teamName)}</td><td>${r.total}</td></tr>`).join('');
