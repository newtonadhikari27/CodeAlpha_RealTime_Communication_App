/* ============================================================
   ConnectHub - meeting room orchestrator

   Join flow: REST join -> media setup -> 4 WebSockets (presence,
   signaling, chat, whiteboard) -> WebRTC mesh -> UI.
   ============================================================ */
(function () {
  'use strict';

  var state = {
    meetingId: null,
    inviteToken: null,
    data: null,          // meeting payload from join API
    me: null,            // {participant_id, is_host}
    isHost: false,
    myPeerId: null,
    localStream: null,
    media: { audio: true, video: true, screen: false },
    webrtc: null,
    signaling: null,
    participantsPanel: null,
    chat: null,
    whiteboard: null,
    files: null,
    screenShare: null,
    iceServers: null,
    peerInfo: new Map(), // peerId -> {user_id, name, avatar}
    tiles: new Map(),    // peerId -> {el, video, overlay, name, dots...}
    startedAt: null,
    timerInterval: null,
    socketStatus: {},
    leaving: false,
  };

  var el = {};

  /* ================= entry ================= */

  async function init() {
    if (!App.requireAuth()) return;

    cacheEls();
    App.renderNavbar('meeting');
    wireToolbar();

    state.meetingId = App.qs('m');
    state.inviteToken = App.qs('invite');
    if (!state.meetingId) {
      showOverlay('error', 'No meeting specified', 'Open a valid meeting link or enter a meeting code from the dashboard.', false);
      return;
    }

    showOverlay('loading', 'Joining meeting...', 'Authenticating and preparing your room.');
    await joinMeeting();
  }

  function cacheEls() {
    el = {
      overlay: document.getElementById('join-overlay'),
      overlayInner: document.getElementById('overlay-inner'),
      grid: document.getElementById('video-grid'),
      banner: document.getElementById('media-banner'),
      meetingTitle: document.getElementById('meeting-title'),
      meetingIdChip: document.getElementById('meeting-id-code'),
      copyIdBtn: document.getElementById('copy-id'),
      copyInviteBtn: document.getElementById('copy-invite'),
      statusBadge: document.getElementById('meeting-status'),
      timer: document.getElementById('meeting-timer'),
      connection: document.getElementById('connection-pill'),
      events: document.getElementById('meeting-events'),
      btnMic: document.getElementById('btn-mic'),
      btnCam: document.getElementById('btn-cam'),
      btnShare: document.getElementById('btn-share'),
      btnChat: document.getElementById('btn-chat'),
      btnPeople: document.getElementById('btn-people'),
      btnFiles: document.getElementById('btn-files'),
      btnBoard: document.getElementById('btn-board'),
      btnLeave: document.getElementById('btn-leave'),
      btnEnd: document.getElementById('btn-end'),
      // panels
      chatPanel: document.getElementById('chat-panel'),
      chatMessages: document.getElementById('chat-messages'),
      chatForm: document.getElementById('chat-form'),
      chatInput: document.getElementById('chat-input'),
      chatSend: document.getElementById('chat-send'),
      chatTyping: document.getElementById('typing-indicator'),
      chatCount: document.getElementById('chat-count'),
      peoplePanel: document.getElementById('participants-panel'),
      peopleList: document.getElementById('participants-list'),
      peopleCount: document.getElementById('people-count'),
      filesPanel: document.getElementById('files-panel'),
      filesList: document.getElementById('files-list'),
      fileInput: document.getElementById('file-input'),
      fileDrop: document.getElementById('file-drop-zone'),
      fileProgress: document.getElementById('upload-progress'),
      fileProgressBar: document.getElementById('upload-progress-bar'),
      // whiteboard
      wbPanel: document.getElementById('wb-panel'),
      wbCanvas: document.getElementById('wb-canvas'),
      wbWrap: document.getElementById('wb-canvas-wrap'),
      wbTextInput: document.getElementById('wb-text-input'),
      wbToolPen: document.getElementById('wb-tool-pen'),
      wbToolEraser: document.getElementById('wb-tool-eraser'),
      wbToolText: document.getElementById('wb-tool-text'),
      wbColors: document.getElementById('wb-colors'),
      wbColorPicker: document.getElementById('wb-color-picker'),
      wbSize: document.getElementById('wb-size'),
      wbSizeVal: document.getElementById('wb-size-val'),
      wbClear: document.getElementById('wb-clear'),
      wbDownload: document.getElementById('wb-download'),
      wbClose: document.getElementById('wb-close'),
    };
  }

  /* ================= join ================= */

  async function joinMeeting() {
    try {
      var payload = {};
      if (state.inviteToken) payload.invitation_token = state.inviteToken;
      var result = await App.api('/meetings/' + encodeURIComponent(state.meetingId) + '/join/', {
        method: 'POST',
        body: payload,
      });
      state.data = result.meeting;
      state.me = result.me;
      state.isHost = Boolean(result.me.is_host);
    } catch (err) {
      var title = 'Could not join meeting';
      var message = err.message;
      var warn = false;
      if (err.status === 403) { title = 'Access denied'; warn = true; }
      if (err.status === 400) { title = 'Meeting unavailable'; warn = true; }
      showOverlay('error', title, message, false);
      return;
    }

    setupHeader();
    el.overlay.classList.add('hidden');

    try {
      var cfg = await App.api('/config/ice/');
      state.iceServers = cfg.ice_servers;
    } catch (err) {
      state.iceServers = App.CONFIG.DEFAULT_ICE;
    }

    await setupMedia();
    setupPanels();
    setupSignaling();
    startTimer();
  }

  function setupHeader() {
    el.meetingTitle.textContent = state.data.title || 'Meeting';
    el.meetingIdChip.textContent = state.data.meeting_id;
    var badge = el.statusBadge;
    badge.textContent = state.data.status === 'live' ? 'LIVE' : state.data.status.toUpperCase();
    badge.className = 'badge badge-' + state.data.status;
    if (!state.isHost) el.btnEnd.classList.add('hidden');
    state.startedAt = state.data.started_at ? new Date(state.data.started_at) : null;
  }

  /* ================= media ================= */

  async function setupMedia() {
    var constraintsList = [
      { video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } },
      { video: true, audio: true },
      { video: false, audio: true },
    ];
    var stream = null;
    var lastError = null;
    for (var i = 0; i < constraintsList.length; i++) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraintsList[i]);
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!stream) {
      console.warn('[media] no camera/mic:', lastError);
      showBanner('No camera or microphone available. You can still chat, share files, use the whiteboard and watch others. Check browser permissions and click the camera button to retry.');
      state.media.audio = false;
      state.media.video = false;
    } else {
      state.localStream = stream;
      var hasAudio = stream.getAudioTracks().length > 0;
      var hasVideo = stream.getVideoTracks().length > 0;
      state.media.audio = hasAudio;
      state.media.video = hasVideo;
      if (!hasVideo && hasAudio) showBanner('Camera unavailable - joining with audio only.');
    }

    addTile('local', {
      name: (App.session.user || {}).display_name || 'You',
      avatar: App.session.user,
      self: true,
    });
    if (state.localStream) {
      var video = state.tiles.get('local').video;
      video.srcObject = state.localStream;
      video.muted = true;
    }
    updateToolbarMedia();
  }

  async function retryMedia() {
    try {
      var stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      state.localStream = stream;
      state.media.audio = stream.getAudioTracks().length > 0;
      state.media.video = stream.getVideoTracks().length > 0;
      hideBanner();
      var tile = state.tiles.get('local');
      if (tile) {
        tile.video.srcObject = state.localStream;
        tile.video.muted = true;
        tile.overlay.classList.add('hidden');
      }
      updateToolbarMedia();
      App.toast('Camera and microphone connected.', 'success');
    } catch (err) {
      App.toast('Could not access media devices: ' + err.message, 'error');
    }
  }

  /* ================= panels & sockets ================= */

  function setupPanels() {
    var token = App.session.access;

    // Presence / participants
    state.participantsPanel = new ParticipantsPanel(
      { id: state.meetingId, myUserId: (App.session.user || {}).id, isHost: state.isHost },
      token,
      { list: el.peopleList, count: el.peopleCount },
      {
        onRemoved: handleSelfRemoved,
        onMeetingEnded: handleMeetingEnded,
        onFileShared: function (msg) { if (state.files) state.files.handleShared(msg); },
        onEventToast: showMeetingEvent,
        onStatesChanged: applyParticipantStates,
      }
    );

    // Chat
    state.chat = new ChatPanel(state.meetingId, token, {
      panel: el.chatPanel,
      messages: el.chatMessages,
      input: el.chatInput,
      form: el.chatForm,
      sendBtn: el.chatSend,
      typing: el.chatTyping,
      count: el.chatCount,
    });

    // Files (lazy loading on first open)
    state.files = new FilesPanel(state.meetingId, {
      list: el.filesList,
      input: el.fileInput,
      dropZone: el.fileDrop,
      progressWrap: el.fileProgress,
      progressBar: el.fileProgressBar,
    });

    // Whiteboard
    state.whiteboard = new Whiteboard(state.meetingId, token, {
      panel: el.wbPanel,
      canvas: el.wbCanvas,
      wrap: el.wbWrap,
      textInput: el.wbTextInput,
      toolPen: el.wbToolPen,
      toolEraser: el.wbToolEraser,
      toolText: el.wbToolText,
      colorsWrap: el.wbColors,
      colorPicker: el.wbColorPicker,
      size: el.wbSize,
      sizeVal: el.wbSizeVal,
      clear: el.wbClear,
      download: el.wbDownload,
      close: el.wbClose,
    });

    // Announce our initial media state so others see correct mic/cam icons.
    state.participantsPanel.sendMediaState(state.media);
  }

  function setupSignaling() {
    var token = App.session.access;
    state.signaling = new MeetingSocket('signal', state.meetingId, token, {
      ready: function (msg) {
        state.myPeerId = msg.peer_id;
        state.webrtc = state.webrtc || createWebRTC();
        state.webrtc.setLocalPeerId(msg.peer_id);
        if (state.iceServers && msg.ice_servers && msg.ice_servers.length) {
          state.webrtc.iceServers = msg.ice_servers;
        }
        (msg.peers || []).forEach(function (peer) {
          state.peerInfo.set(peer.peer_id, peer);
        });
        state.webrtc.connectToPeers(msg.peers);
      },
      peer_joined: function (msg) {
        var peer = msg.peer || {};
        if (peer.peer_id && peer.peer_id !== state.myPeerId) {
          state.peerInfo.set(peer.peer_id, peer);
          ensureTile(peer.peer_id, {
            name: peer.name || peer.username || 'Participant',
            avatar: peer,
          });
        }
      },
      peer_left: function (msg) {
        if (msg.peer_id && msg.peer_id !== state.myPeerId) {
          state.peerInfo.delete(msg.peer_id);
          removeTile(msg.peer_id);
        }
      },
      sdp: function (msg) { if (state.webrtc) state.webrtc.handleSignal(msg); },
      ice: function (msg) { if (state.webrtc) state.webrtc.handleSignal(msg); },
    }, function (status) {
      state.socketStatus.signal = status;
      updateConnectionPill();
    });
  }

  function createWebRTC() {
    return new WebRTCManager({
      signaling: state.signaling,
      localStream: state.localStream,
      iceServers: state.iceServers,
      callbacks: {
        onRemoteStream: function (peerId, stream) {
          var tile = ensureTile(peerId, { name: peerName(peerId) });
          tile.video.srcObject = stream;
          tile.video.muted = false;
          tile.overlay.classList.add('hidden');
          tile.video.volume = 1;
        },
        onRemoteTrackState: function (peerId, kind, muted) {
          var tile = state.tiles.get(peerId);
          if (!tile) return;
          if (kind === 'video') {
            tile.overlay.classList.toggle('hidden', !muted);
          }
        },
        onPeerState: function (peerId, connState) {
          var tile = state.tiles.get(peerId);
          if (!tile) return;
          tile.connTag.textContent = '';
          if (connState === 'connecting' || connState === 'new') tile.connTag.textContent = 'Connecting...';
          if (connState === 'disconnected' || connState === 'failed') tile.connTag.textContent = 'Reconnecting...';
        },
        onPeerRemoved: function (peerId) { removeTile(peerId); },
      },
    });
  }

  function peerName(peerId) {
    var info = state.peerInfo.get(peerId);
    return (info && (info.name || info.username)) || 'Participant';
  }

  /* ================= video tiles ================= */

  function ensureTile(peerId, opts) {
    var tile = state.tiles.get(peerId);
    if (tile) return tile;
    tile = buildTile(peerId, opts || {});
    state.tiles.set(peerId, tile);
    el.grid.appendChild(tile.el);
    layoutGrid();
    return tile;
  }

  function addTile(peerId, opts) {
    return ensureTile(peerId, opts);
  }

  function buildTile(peerId, opts) {
    var wrap = document.createElement('div');
    wrap.className = 'video-tile';
    wrap.dataset.peer = peerId;
    var video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    var overlay = document.createElement('div');
    overlay.className = 'tile-overlay';
    overlay.innerHTML = App.avatarHtml(opts.avatar || { display_name: opts.name });
    var info = document.createElement('div');
    info.className = 'tile-info';
    var nameEl = document.createElement('div');
    nameEl.className = 'tile-name';
    nameEl.innerHTML = App.esc(opts.name || 'Participant') +
      (opts.self ? ' <span class="you small muted">(you)</span>' : '');
    info.appendChild(nameEl);
    var status = document.createElement('div');
    status.className = 'tile-status';
    var micDot = document.createElement('div');
    micDot.className = 'dot ok';
    micDot.innerHTML = App.icon('mic');
    status.appendChild(micDot);
    var presentingTag = document.createElement('div');
    presentingTag.className = 'presenting-tag hidden';
    presentingTag.textContent = 'PRESENTING';
    var connTag = document.createElement('div');
    connTag.className = 'conn-tag';

    wrap.appendChild(video);
    wrap.appendChild(overlay);
    wrap.appendChild(status);
    wrap.appendChild(presentingTag);
    wrap.appendChild(connTag);
    wrap.appendChild(info);

    return {
      el: wrap, video: video, overlay: overlay, nameEl: nameEl,
      micDot: micDot, presentingTag: presentingTag, connTag: connTag,
      peerId: peerId, userId: opts.avatar && opts.avatar.user_id,
    };
  }

  function removeTile(peerId) {
    var tile = state.tiles.get(peerId);
    if (!tile) return;
    tile.el.remove();
    state.tiles.delete(peerId);
    layoutGrid();
  }

  function layoutGrid() {
    el.grid.classList.toggle('compact', state.tiles.size > 6);
  }

  /** Mirror mic/cam/presenting state onto tiles (by user id). */
  function applyParticipantStates(participants, changedUserId) {
    var meUserId = (App.session.user || {}).id;
    var meRow = participants.find(function (p) { return p.user && p.user.id === meUserId; });
    if (changedUserId === meUserId && meRow) {
      state.media.audio = meRow.audio_on;
      state.media.video = meRow.video_on;
      state.media.screen = meRow.screen_sharing;
      updateToolbarMedia();
    }
    state.tiles.forEach(function (tile) {
      var userId = tile.userId || (tile.peerId === 'local' ? meUserId : null);
      if (!userId) return;
      var row = participants.find(function (p) { return p.user && p.user.id === userId; });
      if (!row) return;
      tile.micDot.className = 'dot ' + (row.audio_on ? 'ok' : 'off');
      tile.micDot.innerHTML = App.icon(row.audio_on ? 'mic' : 'micOff');
      tile.presentingTag.classList.toggle('hidden', !row.screen_sharing);
      tile.el.classList.toggle('presenting', Boolean(row.screen_sharing));
      if (tile.peerId !== 'local') {
        var hasRemoteVideo = tile.video.srcObject &&
          tile.video.srcObject.getVideoTracks().some(function (t) { return !t.muted; });
        tile.overlay.classList.toggle('hidden', row.video_on && hasRemoteVideo);
      }
    });
  }

  /* ================= toolbar / controls ================= */

  function wireToolbar() {
    el.btnMic.addEventListener('click', toggleMic);
    el.btnCam.addEventListener('click', toggleCam);
    el.btnShare.addEventListener('click', toggleShare);
    el.btnChat.addEventListener('click', function () { togglePanel(el.chatPanel); });
    el.btnPeople.addEventListener('click', function () { togglePanel(el.peoplePanel); });
    el.btnFiles.addEventListener('click', function () {
      togglePanel(el.filesPanel);
      if (el.filesPanel.classList.contains('open') && state.files) state.files.openPanel();
    });
    el.btnBoard.addEventListener('click', function () {
      var opening = !el.wbPanel.classList.contains('open');
      if (opening) { state.whiteboard.show(); el.wbPanel.classList.add('open'); }
      else { state.whiteboard.hide(); el.wbPanel.classList.remove('open'); }
    });
    el.copyIdBtn.addEventListener('click', copyInvite);
    el.copyInviteBtn.addEventListener('click', copyInvite);
    el.btnLeave.addEventListener('click', confirmLeave);
    el.btnEnd.addEventListener('click', confirmEnd);
  }

  function updateToolbarMedia() {
    el.btnMic.classList.toggle('off', !state.media.audio);
    el.btnMic.disabled = !state.localStream || !state.localStream.getAudioTracks().length;
    el.btnCam.classList.toggle('off', !state.media.video);
    el.btnCam.disabled = !state.localStream || !state.localStream.getVideoTracks().length;
    el.btnShare.classList.toggle('active', state.media.screen);
    var localTile = state.tiles.get('local');
    if (localTile) {
      localTile.micDot.className = 'dot ' + (state.media.audio ? 'ok' : 'off');
      localTile.micDot.innerHTML = App.icon(state.media.audio ? 'mic' : 'micOff');
      localTile.presentingTag.classList.toggle('hidden', !state.media.screen);
      localTile.el.classList.toggle('presenting', state.media.screen);
      if (state.localStream) {
        var hasCam = state.localStream.getVideoTracks().some(function (t) { return t.enabled && !t.muted; });
        localTile.overlay.classList.toggle('hidden', hasCam && !state.media.screen);
      }
    }
  }

  function toggleMic() {
    if (!state.webrtc) return;
    if (!state.webrtc.hasAudio()) { retryMedia(); return; }
    var enabled = !state.media.audio;
    state.webrtc.toggleLocalTrack('audio', enabled);
    state.media.audio = enabled;
    updateToolbarMedia();
    if (state.participantsPanel) {
      state.participantsPanel.sendMediaState(state.media);
    }
  }

  function toggleCam() {
    if (!state.webrtc) return;
    if (!state.webrtc.hasVideo()) { retryMedia(); return; }
    var enabled = !state.media.video;
    state.webrtc.toggleLocalTrack('video', enabled);
    state.media.video = enabled;
    updateToolbarMedia();
    if (state.participantsPanel) {
      state.participantsPanel.sendMediaState(state.media);
    }
  }

  function toggleShare() {
    if (!state.screenShare && state.webrtc) {
      state.screenShare = new ScreenShareManager({
        webrtc: state.webrtc,
        participants: state.participantsPanel,
        onStarted: function (stream) {
          var tile = state.tiles.get('local');
          if (tile) { tile.video.srcObject = stream; }
          updateToolbarMedia();
          App.toast('You are sharing your screen.', 'success');
        },
        onStopped: function (reason) {
          var tile = state.tiles.get('local');
          if (tile && state.localStream) tile.video.srcObject = state.localStream;
          updateToolbarMedia();
          if (reason === 'browser') {
            App.toast('Screen sharing stopped.', 'info');
          }
        },
      });
    }
    if (!state.screenShare) return;
    state.screenShare.toggle().catch(function (err) {
      App.toast(err.message, 'error');
    });
  }

  function togglePanel(panel) {
    var wasOpen = panel.classList.contains('open');
    [el.chatPanel, el.peoplePanel, el.filesPanel].forEach(function (p) {
      p.classList.remove('open');
    });
    if (!wasOpen) panel.classList.add('open');
  }

  function inviteLink() {
    var base = location.origin + '/meeting.html?m=' + encodeURIComponent(state.meetingId);
    var token = state.data && state.data.invitation_token;
    return token ? base + '&invite=' + encodeURIComponent(token) : base;
  }

  async function copyInvite() {
    var ok = await App.copyText(inviteLink());
    App.toast(ok ? 'Invitation link copied to clipboard.' : 'Copy failed - link: ' + inviteLink(), ok ? 'success' : 'warn', 6000);
  }

  /* ================= leave / end / eject ================= */

  function confirmLeave() {
    if (state.isHost) {
      var modal = App.openModal(
        '<h3>Leave meeting</h3>' +
        '<p class="modal-sub">You are the host. Do you want to leave the call or end it for everyone?</p>' +
        '<div class="modal-actions">' +
        '<button class="btn btn-ghost" data-close>Cancel</button>' +
        '<button class="btn btn-danger" data-act="leave">Leave</button>' +
        '<button class="btn btn-primary" data-act="end">End for all</button>' +
        '</div>');
      modal.querySelector('[data-act="leave"]').addEventListener('click', function () {
        modal.close();
        leaveMeeting();
      });
      modal.querySelector('[data-act="end"]').addEventListener('click', function () {
        modal.close();
        endMeeting();
      });
    } else {
      leaveMeeting();
    }
  }

  async function leaveMeeting() {
    if (state.leaving) return;
    state.leaving = true;
    teardownConnections();
    try {
      await App.api('/meetings/' + encodeURIComponent(state.meetingId) + '/leave/', { method: 'POST' });
    } catch (err) { /* best effort */ }
    location.href = 'dashboard.html';
  }

  async function confirmEnd() {
    if (!state.isHost) return;
    var ok = await App.confirmDialog({
      title: 'End meeting for everyone?',
      message: 'All participants will be disconnected and the meeting will be recorded as ended.',
      confirmText: 'End meeting',
      danger: true,
    });
    if (!ok) return;
    await endMeeting();
  }

  async function endMeeting() {
    if (state.leaving) return;
    state.leaving = true;
    teardownConnections();
    try {
      await App.api('/meetings/' + encodeURIComponent(state.meetingId) + '/end/', { method: 'POST' });
    } catch (err) { /* best effort */ }
    location.href = 'dashboard.html';
  }

  function handleMeetingEnded() {
    if (state.leaving) return;
    teardownConnections();
    showOverlay('info', 'Meeting ended', 'The host has ended this meeting. Redirecting to your dashboard...', true);
    setTimeout(function () { location.href = 'dashboard.html'; }, 3500);
  }

  function handleSelfRemoved(msg) {
    if (state.leaving) return;
    teardownConnections();
    showOverlay('error', 'You were removed from the meeting',
      (msg.by || 'The host') + ' removed you from this meeting. Redirecting...', false);
    setTimeout(function () { location.href = 'dashboard.html'; }, 4000);
  }

  function teardownConnections() {
    stopTimer();
    if (state.timerInterval) clearInterval(state.timerInterval);
    if (state.signaling) state.signaling.close();
    if (state.participantsPanel) state.participantsPanel.close();
    if (state.chat) state.chat.close();
    if (state.whiteboard) state.whiteboard.close();
    if (state.screenShare) try { state.screenShare.stop('leave'); } catch (e) { /* noop */ }
    if (state.webrtc) state.webrtc.destroy();
    if (state.localStream) {
      state.localStream.getTracks().forEach(function (t) { t.stop(); });
    }
  }

  /* ================= misc UI ================= */

  function startTimer() {
    if (!state.startedAt) return;
    stopTimer();
    var update = function () {
      el.timer.textContent = App.fmtClock((Date.now() - state.startedAt.getTime()) / 1000);
    };
    update();
    state.timerInterval = setInterval(update, 1000);
  }

  function stopTimer() {
    if (state.timerInterval) { clearInterval(state.timerInterval); state.timerInterval = null; }
  }

  function showBanner(message) {
    el.banner.innerHTML = '<span>' + App.icon('warn') + '</span> ' + App.esc(message);
    el.banner.classList.remove('hidden');
  }

  function hideBanner() {
    el.banner.classList.add('hidden');
  }

  function updateConnectionPill() {
    var status = state.socketStatus.signal || 'connecting';
    var pill = el.connection;
    pill.classList.remove('reconnecting', 'offline');
    if (status === 'connected') {
      pill.textContent = 'Connected';
    } else if (status === 'reconnecting') {
      pill.textContent = 'Reconnecting...';
      pill.classList.add('reconnecting');
    } else if (status === 'offline') {
      pill.textContent = 'Offline';
      pill.classList.add('offline');
    } else {
      pill.textContent = 'Connecting...';
      pill.classList.add('reconnecting');
    }
  }

  function showMeetingEvent(html, type) {
    var item = document.createElement('div');
    item.className = 'meeting-event';
    item.innerHTML = html;
    el.events.appendChild(item);
    setTimeout(function () {
      item.classList.add('out');
      setTimeout(function () { item.remove(); }, 350);
    }, 3800);
  }

  function showOverlay(type, title, message, autoRedirect) {
    el.overlay.classList.remove('hidden');
    var iconHtml = '';
    if (type === 'loading') {
      iconHtml = '<div class="spinner"></div>';
    } else {
      iconHtml = '<div class="err-icon ' + (type === 'info' ? 'warn-icon' : '') + '">' +
        App.icon(type === 'info' ? 'info' : 'warn') + '</div>';
    }
    var actions = autoRedirect ? '' :
      '<div class="overlay-actions">' +
      '<a class="btn btn-primary" href="dashboard.html">Go to dashboard</a>' +
      '<a class="btn btn-ghost" href="index.html">Home</a>' +
      '</div>';
    el.overlayInner.innerHTML =
      iconHtml +
      '<h2>' + App.esc(title) + '</h2>' +
      '<p class="m-desc">' + App.esc(message || '') + '</p>' +
      actions;
  }

  // Bootstrap
  document.addEventListener('DOMContentLoaded', function () {
    init();
  });
})();
