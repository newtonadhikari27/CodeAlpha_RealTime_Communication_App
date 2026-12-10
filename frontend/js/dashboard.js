/* ============================================================
   ConnectHub - user dashboard
   ============================================================ */
(function () {
  'use strict';

  var profile = null;
  var meetings = [];

  async function init() {
    if (!App.requireAuth()) return;
    App.renderNavbar('dashboard');
    await loadProfile();
    loadMeetings();
    loadNotifications();
    loadMyFiles();
    wireActions();
  }

  async function loadProfile() {
    var user = App.session.user;
    document.getElementById('greeting').textContent =
      'Welcome back, ' + ((user && user.display_name) || 'friend') + '!';
    try {
      profile = await App.api('/auth/profile/');
      App.session.save(null, null, profile); // refresh cached user info
      document.getElementById('stat-hosted').textContent = profile.stats.meetings_hosted;
      document.getElementById('stat-joined').textContent = profile.stats.meetings_joined;
      document.getElementById('stat-files').textContent = profile.stats.files_shared;
    } catch (err) {
      console.warn('profile load failed', err);
    }
  }

  async function loadMeetings() {
    var wrap = document.getElementById('recent-meetings');
    try {
      meetings = await App.api('/meetings/?limit=8');
      if (!meetings.length) {
        wrap.innerHTML = '<div class="empty">' + App.icon('video') +
          '<div class="empty-title">No meetings yet</div>' +
          'Create your first meeting and invite someone.</div>';
        return;
      }
      wrap.innerHTML = meetings.map(function (m) {
        var statusBadge = '<span class="badge badge-' + m.status + '">' + m.status.toUpperCase() + '</span>';
        var role = m.host && m.host.id === (profile && profile.id)
          ? ' <span class="badge badge-role">HOST</span>' : '';
        var actions = '';
        if (m.status !== 'ended') {
          actions += '<a class="btn btn-sm btn-primary" href="meeting.html?m=' + encodeURIComponent(m.meeting_id) + '">Join</a>';
        }
        actions += '<button class="btn btn-sm btn-ghost" data-invite="' + App.esc(m.meeting_id) + '">' + App.icon('link') + ' Link</button>';
        return '<div class="row-item">' +
          '<div class="grow">' +
          '<div class="title">' + App.esc(m.title) + ' ' + statusBadge + role + '</div>' +
          '<div class="meta"><span class="mono">' + App.esc(m.meeting_id) + '</span>' +
          '<span>' + App.fmtDateTime(m.created_at) + '</span>' +
          '<span>' + m.participant_count + ' participant(s)</span>' +
          (m.started_at && m.status === 'ended' && m.duration_seconds ? '<span>' + App.fmtClock(m.duration_seconds) + '</span>' : '') +
          '</div></div>' +
          '<div class="row-actions">' + actions + '</div>' +
          '</div>';
      }).join('');

      wrap.querySelectorAll('[data-invite]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var ok = await App.copyText(location.origin + '/meeting.html?m=' + btn.dataset.invite);
          App.toast(ok ? 'Meeting link copied.' : 'Copy failed.', ok ? 'success' : 'warn');
        });
      });
    } catch (err) {
      wrap.innerHTML = '<div class="empty">' + App.icon('warn') +
        '<div class="empty-title">Could not load meetings</div>' + App.esc(err.message) + '</div>';
    }
  }

  /* ---------------- notifications ---------------- */
  async function loadNotifications() {
    var btn = document.getElementById('notif-btn');
    var badge = document.getElementById('notif-badge');
    var panel = document.getElementById('notif-panel');
    if (!btn) return;
    try {
      var data = await App.api('/notifications/');
      renderNotifications(data, badge, panel);
    } catch (err) {
      console.warn('notifications failed', err);
    }
    btn.addEventListener('click', function () {
      panel.classList.toggle('hidden');
    });
    document.addEventListener('click', function (ev) {
      if (!panel.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) {
        panel.classList.add('hidden');
      }
    });
  }

  function renderNotifications(data, badge, panel) {
    if (data.unread > 0) {
      badge.textContent = data.unread > 9 ? '9+' : data.unread;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
    var items = data.notifications || [];
    panel.innerHTML =
      '<div class="notif-head"><strong>Notifications</strong>' +
      '<button class="btn btn-sm btn-ghost" id="notif-read-all">Mark all read</button></div>' +
      (items.length ? items.map(function (n) {
        return '<div class="notif-item ' + (n.is_read ? 'read' : 'unread') + '" data-id="' + n.id + '">' +
          '<div class="dot"></div>' +
          '<div><div class="n-title">' + App.esc(n.title) + '</div>' +
          '<div class="n-msg">' + App.esc(n.message) + '</div>' +
          '<div class="n-time">' + App.fmtDateTime(n.created_at) + '</div></div>' +
          '</div>';
      }).join('') : '<div class="empty small">No notifications yet.</div>');

    panel.querySelector('#notif-read-all').addEventListener('click', async function () {
      await App.api('/notifications/read-all/', { method: 'POST' });
      badge.classList.add('hidden');
      panel.querySelectorAll('.notif-item').forEach(function (item) { item.classList.add('read'); });
    });
    panel.querySelectorAll('.notif-item').forEach(function (item) {
      item.addEventListener('click', async function () {
        var id = item.dataset.id;
        try { await App.api('/notifications/' + id + '/read/', { method: 'POST' }); } catch (e) { /* noop */ }
        item.classList.remove('unread');
        item.classList.add('read');
        if (badge.textContent && Number(badge.textContent) > 0) {
          var left = Number(badge.textContent) - 1;
          if (left <= 0) badge.classList.add('hidden');
          badge.textContent = left > 9 ? '9+' : left;
        }
      });
    });
  }

  /* ---------------- my files ---------------- */
  async function loadMyFiles() {
    var wrap = document.getElementById('my-files');
    if (!wrap) return;
    try {
      var files = await App.api('/files/mine/');
      if (!files.length) {
        wrap.innerHTML = '<div class="empty small">' + App.icon('file') +
          '<div class="empty-title">No files yet</div>Files shared in your meetings appear here.</div>';
        return;
      }
      wrap.innerHTML = files.slice(0, 8).map(function (f) {
        return '<div class="row-item">' +
          '<div class="f-icon" style="width:36px;height:36px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:rgba(99,102,241,.14);color:#a5b4fc;font-weight:800;font-size:.66rem">' +
          App.esc((f.file_name.split('.').pop() || '?').slice(0, 3).toUpperCase()) + '</div>' +
          '<div class="grow">' +
          '<div class="title">' + App.esc(f.file_name) + '</div>' +
          '<div class="meta"><span>' + App.fmtBytes(f.file_size) + '</span>' +
          '<span>' + (f.uploader ? App.esc(f.uploader.display_name) : '') + '</span>' +
          '<span>' + App.fmtDateTime(f.uploaded_at) + '</span></div></div>' +
          (f.download_url ? '<a class="btn btn-sm btn-ghost" href="' + App.esc(f.download_url) + '" download>' + App.icon('download') + '</a>' : '') +
          '</div>';
      }).join('');
    } catch (err) {
      wrap.innerHTML = '<div class="empty small">Could not load files.</div>';
    }
  }

  /* ---------------- create / join ---------------- */
  function wireActions() {
    var createModal = null;
    document.getElementById('btn-create').addEventListener('click', function () {
      createModal = App.openModal(
        '<h3>Create a meeting</h3>' +
        '<p class="modal-sub">A unique meeting ID and shareable invitation link will be generated.</p>' +
        '<form id="create-form">' +
        '<div class="field"><label>Meeting title</label><input type="text" id="m-title" maxlength="120" placeholder="e.g. Sprint Review" required></div>' +
        '<div class="field"><label>Description (optional)</label><textarea id="m-desc" maxlength="500" placeholder="What is this meeting about?"></textarea></div>' +
        '<div class="field"><label class="checkbox-row"><input type="checkbox" id="m-private"> <span>Private meeting (join only with invitation link)</span></label></div>' +
        '<div id="create-error" class="form-error hidden"></div>' +
        '<div class="modal-actions">' +
        '<button type="button" class="btn btn-ghost" data-close>Cancel</button>' +
        '<button type="submit" class="btn btn-primary">' + App.icon('plus') + ' Create meeting</button>' +
        '</div></form>' +
        '<div id="create-result" class="create-result hidden"></div>');
      createModal.querySelector('#create-form').addEventListener('submit', submitCreate);
    });

    async function submitCreate(ev) {
      ev.preventDefault();
      var errorBox = createModal.querySelector('#create-error');
      errorBox.classList.add('hidden');
      try {
        var meeting = await App.api('/meetings/create/', {
          method: 'POST',
          body: {
            title: createModal.querySelector('#m-title').value.trim(),
            description: createModal.querySelector('#m-desc').value.trim(),
            is_private: createModal.querySelector('#m-private').checked,
          },
        });
        var result = createModal.querySelector('#create-result');
        result.classList.remove('hidden');
        createModal.querySelector('#create-form').classList.add('hidden');
        var link = location.origin + '/meeting.html?m=' + encodeURIComponent(meeting.meeting_id) +
          (meeting.invitation_token ? '&invite=' + encodeURIComponent(meeting.invitation_token) : '');
        result.innerHTML =
          '<div class="small muted text-center">Your meeting is ready. Share the meeting ID or link:</div>' +
          '<div class="big-id">' + App.esc(meeting.meeting_id) + '</div>' +
          '<div class="link-box"><span class="link-text">' + App.esc(link) + '</span>' +
          '<button class="btn btn-sm btn-ghost" id="copy-new-link">' + App.icon('copy') + ' Copy</button></div>' +
          '<div class="result-actions">' +
          '<a class="btn btn-primary" href="meeting.html?m=' + encodeURIComponent(meeting.meeting_id) +
          (meeting.invitation_token ? '&invite=' + encodeURIComponent(meeting.invitation_token) : '') + '">' +
          App.icon('video') + ' Enter meeting now</a>' +
          '</div>';
        result.querySelector('#copy-new-link').addEventListener('click', async function () {
          var ok = await App.copyText(link);
          App.toast(ok ? 'Invitation link copied.' : 'Copy failed.', ok ? 'success' : 'warn');
        });
        loadMeetings();
        loadProfile();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.classList.remove('hidden');
      }
    }

    // Join
    function submitJoin() {
      var raw = document.getElementById('join-input').value.trim();
      if (!raw) { App.toast('Enter a meeting ID or link.', 'warn'); return; }
      var match = raw.match(/m=([\w-]+)/);
      var meetingId = match ? match[1] : raw;
      if (!/^[\w-]{3,20}$/.test(meetingId)) {
        App.toast('That does not look like a valid meeting ID.', 'warn');
        return;
      }
      var inviteMatch = raw.match(/invite=([\w-]+)/);
      location.href = 'meeting.html?m=' + encodeURIComponent(meetingId) +
        (inviteMatch ? '&invite=' + encodeURIComponent(inviteMatch[1]) : '');
    }
    document.getElementById('join-go').addEventListener('click', submitJoin);
    document.getElementById('join-input').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') submitJoin();
    });

    // Notifications toggle handled in loadNotifications
  }

  document.addEventListener('DOMContentLoaded', function () {
    init();
  });
})();
