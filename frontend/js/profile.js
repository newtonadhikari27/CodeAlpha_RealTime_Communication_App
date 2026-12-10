/* ============================================================
   ConnectHub - profile / account settings page
   ============================================================ */
(function () {
  'use strict';

  var profile = null;

  async function init() {
    if (!App.requireAuth()) return;
    App.renderNavbar('profile');
    await load();
    wireForms();
  }

  async function load() {
    try {
      profile = await App.api('/auth/profile/');
      App.session.save(null, null, profile);
      renderProfile();
    } catch (err) {
      App.toast('Could not load profile: ' + err.message, 'error');
    }
  }

  function renderProfile() {
    var head = document.getElementById('profile-head');
    head.innerHTML =
      '<div class="avatar-upload" id="avatar-upload" title="Change picture">' +
      App.avatarHtml(profile, 'lg') +
      '<label class="edit-overlay" for="pic-input">CHANGE</label>' +
      '<input type="file" id="pic-input" accept="image/*">' +
      '</div>' +
      '<div>' +
      '<div class="ph-name">' + App.esc(profile.display_name) + '</div>' +
      '<div class="muted small">@' + App.esc(profile.username) + ' - ' + App.esc(profile.email) + '</div>' +
      '<div class="muted small" style="margin-top:6px">Member since ' + App.fmtDateTime(profile.created_at) + '</div>' +
      '</div>';

    document.getElementById('first_name').value = profile.first_name || '';
    document.getElementById('last_name').value = profile.last_name || '';
    document.getElementById('email').value = profile.email || '';
    document.getElementById('pf-username').textContent = '@' + profile.username;
    document.getElementById('stat-hosted').textContent = profile.stats.meetings_hosted;
    document.getElementById('stat-joined').textContent = profile.stats.meetings_joined;
    document.getElementById('stat-files').textContent = profile.stats.files_shared;

    var upload = document.getElementById('pic-input');
    upload.addEventListener('change', function () {
      if (upload.files && upload.files[0]) saveProfile(upload.files[0]);
    });
  }

  function wireForms() {
    var form = document.getElementById('profile-form');
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      saveProfile(null);
    });

    var pwForm = document.getElementById('password-form');
    pwForm.addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var box = document.getElementById('pw-error');
      box.classList.add('hidden');
      var oldPw = document.getElementById('old_password').value;
      var newPw = document.getElementById('new_password').value;
      var confirm = document.getElementById('confirm_password').value;
      if (newPw !== confirm) {
        box.textContent = 'New passwords do not match.';
        box.classList.remove('hidden');
        return;
      }
      try {
        await App.api('/auth/password/change/', {
          method: 'POST',
          body: { old_password: oldPw, new_password: newPw },
        });
        pwForm.reset();
        App.toast('Password changed successfully.', 'success');
      } catch (err) {
        box.textContent = err.message;
        box.classList.remove('hidden');
      }
    });

    document.getElementById('btn-logout').addEventListener('click', function () {
      App.logout();
    });
  }

  async function saveProfile(file) {
    var box = document.getElementById('profile-error');
    box.classList.add('hidden');
    var form = new FormData();
    form.append('first_name', document.getElementById('first_name').value.trim());
    form.append('last_name', document.getElementById('last_name').value.trim());
    form.append('email', document.getElementById('email').value.trim());
    if (file) form.append('profile_picture', file);
    try {
      var updated = await App.api('/auth/profile/', { method: 'PATCH', form: true, body: form });
      profile = updated;
      App.session.save(null, null, profile);
      renderProfile();
      App.renderNavbar('profile');
      App.toast(file ? 'Profile picture updated.' : 'Profile saved.', 'success');
    } catch (err) {
      box.textContent = err.message;
      box.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    init();
  });
})();
