/* ============================================================
   ConnectHub - core utilities shared by all pages
   API client with JWT refresh, auth session, toasts, modals,
   formatting helpers, navbar rendering.
   ============================================================ */
(function () {
  'use strict';

  var CONFIG = {
    API: '/api',
    WS_BASE: (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host,
    DEFAULT_ICE: [{
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    }],
    MAX_UPLOAD_MB: 25,
  };

  /* ---------------- Session storage ---------------- */
  var session = {
    get access() { return localStorage.getItem('ch_access'); },
    get refresh() { return localStorage.getItem('ch_refresh'); },
    get user() {
      try { return JSON.parse(localStorage.getItem('ch_user') || 'null'); }
      catch (e) { return null; }
    },
    save: function (access, refresh, user) {
      if (access) localStorage.setItem('ch_access', access);
      if (refresh) localStorage.setItem('ch_refresh', refresh);
      if (user) localStorage.setItem('ch_user', JSON.stringify(user));
    },
    clear: function () {
      localStorage.removeItem('ch_access');
      localStorage.removeItem('ch_refresh');
      localStorage.removeItem('ch_user');
    },
  };

  /* ---------------- Helpers ---------------- */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function qs(name) {
    return new URLSearchParams(location.search).get(name);
  }

  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    var out = (parts[0] || '?').charAt(0);
    if (parts.length > 1) out += parts[parts.length - 1].charAt(0);
    return out.toUpperCase();
  }

  function avatarColor(name) {
    var hash = 0;
    var str = String(name || '');
    for (var i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return 'hsl(' + (hash % 360) + ' 55% 42%)';
  }

  function avatarHtml(user, cls) {
    cls = cls || '';
    var name = (user && (user.display_name || user.name || user.username)) || '?';
    var url = user && user.avatar_url;
    if (url) {
      return '<span class="avatar ' + cls + '"><img src="' + esc(url) + '" alt="' + esc(name) + '" loading="lazy"></span>';
    }
    return '<span class="avatar ' + cls + '" style="background:' + avatarColor(name) + '">' + esc(initials(name)) + '</span>';
  }

  function fmtBytes(bytes) {
    bytes = Number(bytes) || 0;
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
  }

  function fmtDateTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) +
      ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function fmtClock(seconds) {
    seconds = Math.max(0, Math.floor(Number(seconds) || 0));
    var h = Math.floor(seconds / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    var s = seconds % 60;
    var mm = (m < 10 ? '0' : '') + m;
    var ss = (s < 10 ? '0' : '') + s;
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  /* ---------------- Icons (inline SVG) ---------------- */
  var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
  var ICONS = {
    mic: S + '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
    micOff: S + '<line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7 7 0 0 0 19 12v-2"/><path d="M12 19v3"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><path d="M15 9.34V5a3 3 0 0 0-5.94-.6"/></svg>',
    cam: S + '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M22 8.5v7l-6-3.5z"/></svg>',
    camOff: S + '<path d="M10.5 10.5a2 2 0 0 0 3 3"/><path d="M16 16.5 22 13v-4.5l-6 3.5"/><path d="M2 8.5c0-1.1.9-2 2-2h6l-8 8"/><path d="M9 18.5h5l-2-2"/><line x1="2" y1="2" x2="22" y2="22"/></svg>',
    screen: S + '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',
    chat: S + '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    users: S + '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    file: S + '<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>',
    board: S + '<rect x="3" y="3" width="18" height="14" rx="2"/><line x1="3" y1="17" x2="21" y2="17"/><line x1="9" y1="21" x2="15" y2="21"/></svg>',
    copy: S + '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    link: S + '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    phone: S + '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    end: S + '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/><line x1="3" y1="3" x2="21" y2="21"/></svg>',
    send: S + '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>',
    close: S + '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    check: S + '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    xCircle: S + '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    info: S + '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    warn: S + '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    download: S + '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    upload: S + '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    bell: S + '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    video: S + '<polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    shield: S + '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    zap: S + '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    lock: S + '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    globe: S + '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    history: S + '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    settings: S + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    logout: S + '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
    plus: S + '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    arrowRight: S + '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
    trash: S + '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    pen: S + '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg>',
    eraser: S + '<path d="M20 20H8L2.7 14.7a1 1 0 0 1 0-1.4L12 4a2 2 0 0 1 2.8 0l5.2 5.2a2 2 0 0 1 0 2.8L13 19"/><line x1="8" y1="20" x2="20" y2="20"/></svg>',
    type: S + '<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
  };

  function icon(name) { return ICONS[name] || ''; }

  /* ---------------- Toasts ---------------- */
  function toast(message, type, timeout) {
    type = type || 'info';
    timeout = timeout || 4200;
    var wrap = document.getElementById('toasts');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'toasts';
      document.body.appendChild(wrap);
    }
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = icon(type === 'success' ? 'check' : type === 'error' ? 'xCircle' : type === 'warn' ? 'warn' : 'info') +
      '<div>' + esc(message) + '</div>';
    wrap.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { el.remove(); }, 300);
    }, timeout);
  }

  /* ---------------- Modal ---------------- */
  function openModal(html, opts) {
    opts = opts || {};
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = '<div class="modal ' + (opts.wide ? 'wide' : '') + '">' + html + '</div>';
    document.body.appendChild(backdrop);
    function close() { backdrop.remove(); }
    backdrop.addEventListener('click', function (ev) {
      if (ev.target === backdrop && !opts.locked) close();
    });
    backdrop.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', close);
    });
    backdrop.close = close;
    return backdrop;
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var modal = openModal(
        '<h3>' + esc(opts.title) + '</h3>' +
        '<p class="modal-sub">' + esc(opts.message || '') + '</p>' +
        '<div class="modal-actions">' +
        '<button class="btn btn-ghost" data-act="cancel">Cancel</button>' +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-act="ok">' + esc(opts.confirmText || 'Confirm') + '</button>' +
        '</div>', { locked: true });
      modal.querySelector('[data-act="cancel"]').addEventListener('click', function () { modal.close(); resolve(false); });
      modal.querySelector('[data-act="ok"]').addEventListener('click', function () { modal.close(); resolve(true); });
    });
  }

  /* ---------------- API client ---------------- */
  function extractError(data, status) {
    if (data && typeof data === 'object') {
      if (data.detail) return typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
      var first = null;
      Object.keys(data).some(function (key) {
        var val = data[key];
        if (typeof val === 'string') { first = val; return true; }
        if (Array.isArray(val) && typeof val[0] === 'string') { first = key + ': ' + val[0]; return true; }
        return false;
      });
      if (first) return first;
    }
    return 'Request failed (' + status + ')';
  }

  async function refreshAccessToken() {
    var refresh = session.refresh;
    if (!refresh) return false;
    try {
      var res = await fetch(CONFIG.API + '/auth/refresh/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refresh }),
      });
      if (!res.ok) { session.clear(); return false; }
      var data = await res.json();
      session.save(data.access, data.refresh || refresh, null);
      return true;
    } catch (e) {
      return false;
    }
  }

  var PUBLIC_PAGES = ['index.html', 'login.html', 'register.html'];

  async function api(path, opts) {
    opts = opts || {};
    var headers = opts.headers ? Object.assign({}, opts.headers) : {};
    var body = opts.body;
    if (opts.form) {
      // body is a FormData instance
    } else if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    var token = session.access;
    if (token && !opts.noAuth) headers['Authorization'] = 'Bearer ' + token;

    var res = await fetch(CONFIG.API + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: body,
    });

    if (res.status === 401 && !opts.retried && session.refresh) {
      var refreshed = await refreshAccessToken();
      if (refreshed) {
        return api(path, Object.assign({}, opts, { retried: true }));
      }
      handleAuthLoss();
      var err = new Error('Your session expired. Please log in again.');
      err.status = 401;
      throw err;
    }

    var data = null;
    if (res.status !== 204) {
      data = await res.json().catch(function () { return null; });
    }
    if (!res.ok) {
      var error = new Error(extractError(data, res.status));
      error.status = res.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function handleAuthLoss() {
    if (PUBLIC_PAGES.indexOf(location.pathname.split('/').pop()) !== -1) return;
    session.clear();
    toast('Session expired, please log in again.', 'warn');
    setTimeout(function () {
      location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search);
    }, 800);
  }

  /* ---------------- Auth guard ---------------- */
  function isLoggedIn() { return Boolean(session.access); }

  function requireAuth() {
    if (!isLoggedIn()) {
      location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search);
      return false;
    }
    return true;
  }

  function logout() {
    var refresh = session.refresh;
    session.clear();
    if (refresh) {
      fetch(CONFIG.API + '/auth/logout/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refresh }),
      }).catch(function () { /* best effort */ });
    }
    location.href = 'index.html';
  }

  /* ---------------- Navbar ---------------- */
  function renderNavbar(active) {
    var el = document.getElementById('navbar');
    if (!el) return;
    var user = session.user;
    var links = [
      { href: 'index.html', label: 'Home', key: 'home' },
      { href: 'dashboard.html', label: 'Dashboard', key: 'dashboard', auth: true },
      { href: 'meeting-history.html', label: 'History', key: 'history', auth: true },
    ];
    var linksHtml = links.map(function (l) {
      if (l.auth && !user) return '';
      return '<a href="' + l.href + '"' + (active === l.key ? ' class="active"' : '') + '>' + l.label + '</a>';
    }).join('');

    var right;
    if (user) {
      right =
        '<button class="btn btn-sm btn-ghost" id="nav-logout" title="Log out">' + icon('logout') + '</button>' +
        '<a class="nav-user" href="profile.html">' + avatarHtml(user, 'sm') + '<span class="nav-user-name">' + esc(user.display_name || user.username) + '</span></a>';
    } else {
      right =
        '<a class="btn btn-sm btn-ghost" href="login.html">Log in</a>' +
        '<a class="btn btn-sm btn-primary" href="register.html">Sign up</a>';
    }

    el.innerHTML =
      '<div class="container nav-inner">' +
      '<a class="brand" href="index.html">' +
      '<svg class="logo" viewBox="0 0 48 48" fill="none"><rect x="4" y="8" width="26" height="22" rx="7" fill="url(#g1)"/><path d="M30 15l10-5v20l-10-5v-10z" fill="#22d3ee"/><circle cx="14" cy="19" r="3.4" fill="#fff" opacity=".92"/><circle cx="22" cy="19" r="3.4" fill="#fff" opacity=".65"/><defs><linearGradient id="g1" x1="4" y1="8" x2="30" y2="30"><stop stop-color="#6366f1"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs></svg>' +
      '<span>Connect<span class="grad">Hub</span></span></a>' +
      '<nav class="nav-links">' + linksHtml + '</nav>' +
      '<div class="nav-right">' + right + '</div>' +
      '</div>';

    var logoutBtn = document.getElementById('nav-logout');
    if (logoutBtn) logoutBtn.addEventListener('click', function () {
      logout();
    });
  }

  /* ---------------- Exports ---------------- */
  window.App = {
    CONFIG: CONFIG,
    session: session,
    icon: icon,
    esc: esc,
    qs: qs,
    api: api,
    toast: toast,
    openModal: openModal,
    confirmDialog: confirmDialog,
    copyText: copyText,
    avatarHtml: avatarHtml,
    avatarColor: avatarColor,
    initials: initials,
    fmtBytes: fmtBytes,
    fmtDateTime: fmtDateTime,
    fmtClock: fmtClock,
    isLoggedIn: isLoggedIn,
    requireAuth: requireAuth,
    logout: logout,
    renderNavbar: renderNavbar,
    refreshAccessToken: refreshAccessToken,
  };
})();
