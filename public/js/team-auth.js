import { api, $ } from './api.js';

function showTab(login) {
  $('login-form').hidden = !login;
  $('register-form').hidden = login;
  $('tab-login').setAttribute('aria-selected', login);
  $('tab-register').setAttribute('aria-selected', !login);
}

async function submit(path, body, errorId) {
  $(errorId).hidden = true;
  try {
    await api(path, 'POST', body);
    location.href = '/play';
  } catch (err) {
    $(errorId).textContent = err.message;
    $(errorId).hidden = false;
  }
}

$('tab-login').onclick = () => showTab(true);
$('tab-register').onclick = () => showTab(false);

$('login-form').onsubmit = (e) => {
  e.preventDefault();
  submit('/api/auth/team/login', { name: $('login-name').value, password: $('login-password').value }, 'login-error');
};

$('register-form').onsubmit = (e) => {
  e.preventDefault();
  if ($('reg-password').value !== $('reg-confirm').value) {
    $('register-error').textContent = 'Passwords do not match.';
    $('register-error').hidden = false;
    return;
  }
  submit('/api/auth/team/register', { name: $('reg-name').value, password: $('reg-password').value }, 'register-error');
};

api('/api/auth/team/me').then(() => (location.href = '/play')).catch(() => {});
