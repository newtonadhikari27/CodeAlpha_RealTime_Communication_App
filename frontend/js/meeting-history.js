/* ============================================================
   ConnectHub - meeting history page
   ============================================================ */
(function () {
  'use strict';

  var meetings = [];
  var scope = 'all';
  var statusFilter = 'all';

  async function init() {
    if (!App.requireAuth()) return;
    App.renderNavbar('history');
    await load();
    wireFilters();
  }

  async function load() {
    var tbody = document.getElementById('history-body');
    tbody.innerHTML = '<tr><td colspan="6"><div class="spinner" style="margin:18px auto"></div></td></tr>';
    try {
      meetings = await App.api('/meetings/history/');
      render();
    } catch (err) {
      tbody.innerHTML = '<tr><td colspan="6" class="muted">Could not load history: ' + App.esc(err.message) + '</td></tr>';
    }
  }

  function render() {
    var tbody = document.getElementById('history-body');
    var rows = meetings.filter(function (m) {
      if (scope === 'hosted' && m.role !== 'host') return false;
      if (scope === 'joined' && m.role !== 'participant') return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      return true;
    });
    document.getElementById('history-count').textContent = rows.length + ' meeting(s)';

    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6"><div class="empty">' + App.icon('history') +
        '<div class="empty-title">No meetings found</div>' +
        'Meetings you host or join will appear here.</div></td></tr>';
      return;
    }

    tbody.innerHTML = rows.map(function (m) {
      var duration = m.duration_seconds && m.status === 'ended' ? App.fmtClock(m.duration_seconds) : '-';
      return '<tr data-id="' + App.esc(m.meeting_id) + '" style="cursor:pointer">' +
        '<td class="title" style="font-weight:600">' + App.esc(m.title) + '</td>' +
        '<td class="history-id">' + App.esc(m.meeting_id) + '</td>' +
        '<td><span class="badge badge-' + m.status + '">' + m.status.toUpperCase() + '</span></td>' +
        '<td><span class="badge badge-role">' + m.role.toUpperCase() + '</span>' +
        (m.is_private ? ' <span class="badge badge-private">PRIVATE</span>' : '') + '</td>' +
        '<td>' + App.fmtDateTime(m.started_at || m.created_at) + '</td>' +
        '<td class="duration-cell">' + duration + '</td>' +
        '</tr>';
    }).join('');

    tbody.querySelectorAll('tr[data-id]').forEach(function (row) {
      row.addEventListener('click', function () {
        var meeting = meetings.find(function (m) { return m.meeting_id === row.dataset.id; });
        if (meeting) showDetail(meeting);
      });
    });
  }

  function showDetail(meeting) {
    var modal = App.openModal(
      '<h3>' + App.esc(meeting.title) + '</h3>' +
      '<p class="modal-sub"><span class="mono">' + App.esc(meeting.meeting_id) + '</span> - ' +
      App.fmtDateTime(meeting.created_at) + '</p>' +
      '<div id="detail-body"><div class="spinner" style="margin:18px auto"></div></div>' +
      '<div class="modal-actions">' +
      (meeting.status !== 'ended'
        ? '<a class="btn btn-primary" href="meeting.html?m=' + encodeURIComponent(meeting.meeting_id) + '">' + App.icon('video') + ' Open meeting</a>'
        : '') +
      '<button class="btn btn-ghost" data-close>Close</button>' +
      '</div>', { wide: true });

    var body = modal.querySelector('#detail-body');
    (async function () {
      try {
        var rows = await App.api('/meetings/' + encodeURIComponent(meeting.meeting_id) + '/participants/');
        body.innerHTML = '<div class="card-title">Participants (' + rows.length + ')</div>' +
          (rows.length ? rows.map(function (p) {
            return '<div class="person">' + App.avatarHtml(p.user) +
              '<div class="p-name">' + App.esc(p.user.display_name) +
              (p.is_host ? ' <span class="badge badge-host">HOST</span>' : '') +
              (p.was_removed ? ' <span class="badge badge-private">REMOVED</span>' : '') + '</div>' +
              '<div class="meta small muted">' + App.fmtDateTime(p.joined_at) + '</div></div>';
          }).join('') : '<div class="empty small">No participant records.</div>');
      } catch (err) {
        body.innerHTML = '<div class="empty small">' + App.esc(err.message) + '</div>';
      }
    })();
  }

  function wireFilters() {
    document.querySelectorAll('[data-scope]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        scope = chip.dataset.scope;
        document.querySelectorAll('[data-scope]').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        render();
      });
    });
    document.querySelectorAll('[data-status]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        statusFilter = chip.dataset.status;
        document.querySelectorAll('[data-status]').forEach(function (c) { c.classList.remove('active'); });
        chip.classList.add('active');
        render();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    init();
  });
})();
