/* ============================================================
   ConnectHub - login & registration pages
   ============================================================ */
(function () {
  'use strict';

  var page = document.body.dataset.page;

  function fieldError(id, message) {
    var el = document.getElementById(id);
    if (el) { el.textContent = message || ''; }
  }

  function showFormError(container, message) {
    var box = document.getElementById(container);
    if (!box) return;
    box.textContent = message;
    box.classList.toggle('hidden', !message);
  }

  function redirectToNext() {
    var next = App.qs('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) {
      location.href = next;
    } else {
      location.href = 'dashboard.html';
    }
  }

  /* ---------------- Login ---------------- */
  function initLogin() {
    if (App.isLoggedIn()) { redirectToNext(); return; }
    var form = document.getElementById('login-form');
    if (!form) return;

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      showFormError('form-error', '');
      var username = document.getElementById('username').value.trim();
      var password = document.getElementById('password').value;
      if (!username || !password) {
        showFormError('form-error', 'Please enter your username/email and password.');
        return;
      }
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        var data = await App.api('/auth/login/', { method: 'POST', body: { username: username, password: password } });
        App.session.save(data.access, data.refresh, data.user);
        App.toast('Welcome back, ' + (data.user.display_name || data.user.username) + '!', 'success');
        redirectToNext();
      } catch (err) {
        showFormError('form-error', err.message);
        btn.disabled = false;
      }
    });

    var toggle = document.getElementById('pw-toggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var input = document.getElementById('password');
        input.type = input.type === 'password' ? 'text' : 'password';
        toggle.textContent = input.type === 'password' ? 'Show' : 'Hide';
      });
    }

    // Fill demo credentials helper
    document.querySelectorAll('[data-demo-user]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        document.getElementById('username').value = chip.dataset.demoUser;
        document.getElementById('password').value = 'Demo@1234';
      });
    });
  }

  /* ---------------- Register ---------------- */
  function initRegister() {
    if (App.isLoggedIn()) { location.href = 'dashboard.html'; return; }
    var form = document.getElementById('register-form');
    if (!form) return;

    function validate() {
      var ok = true;
      var username = document.getElementById('username').value.trim();
      var email = document.getElementById('email').value.trim();
      var password = document.getElementById('password').value;
      var confirm = document.getElementById('confirm-password').value;
      fieldError('username-error', '');
      fieldError('email-error', '');
      fieldError('password-error', '');
      fieldError('confirm-error', '');
      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
        fieldError('username-error', '3-30 characters: letters, numbers, dots, dashes, underscores.');
        ok = false;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        fieldError('email-error', 'Enter a valid email address.');
        ok = false;
      }
      if (password.length < 8) {
        fieldError('password-error', 'Password must be at least 8 characters.');
        ok = false;
      } else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
        fieldError('password-error', 'Include at least one letter and one number.');
        ok = false;
      }
      if (confirm !== password) {
        fieldError('confirm-error', 'Passwords do not match.');
        ok = false;
      }
      return ok;
    }

    form.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      showFormError('form-error', '');
      if (!validate()) return;
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        var data = await App.api('/auth/register/', {
          method: 'POST',
          body: {
            username: document.getElementById('username').value.trim(),
            email: document.getElementById('email').value.trim(),
            password: document.getElementById('password').value,
          },
        });
        App.session.save(data.access, data.refresh, data.user);
        App.toast('Account created. Welcome to ConnectHub!', 'success');
        redirectToNext();
      } catch (err) {
        showFormError('form-error', err.message);
        if (err.data) {
          Object.keys(err.data).forEach(function (key) {
            var val = err.data[key];
            var msg = Array.isArray(val) ? val[0] : (typeof val === 'string' ? val : '');
            var map = { username: 'username-error', email: 'email-error', password: 'password-error' };
            if (map[key] && msg) fieldError(map[key], msg);
          });
        }
        btn.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (page === 'login') initLogin();
    if (page === 'register') initRegister();
  });
})();
