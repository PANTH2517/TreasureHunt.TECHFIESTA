import { api, $ } from './api.js';

$('form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/auth/staff/login', 'POST', { username: $('username').value, password: $('password').value });
    location.href = '/admin/';
  } catch (err) {
    $('error').textContent = err.message;
    $('error').hidden = false;
  }
};
