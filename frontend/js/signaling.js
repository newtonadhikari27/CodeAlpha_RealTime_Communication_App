/* ============================================================
   ConnectHub - WebSocket transport for all meeting endpoints.
   Auto-reconnect with exponential backoff + heartbeat ping.
   ============================================================ */
(function () {
  'use strict';

  var MAX_RETRIES = 8;

  class MeetingSocket {
    /**
     * @param {string} kind       'signal' | 'chat' | 'whiteboard' | 'participants'
     * @param {string} meetingId
     * @param {string} token      JWT access token
     * @param {Object} handlers   map of event kind -> callback(message)
     * @param {Function} [statusCb] status callback: connected | reconnecting | offline | closed | unauthorized
     */
    constructor(kind, meetingId, token, handlers, statusCb) {
      this.kind = kind;
      this.meetingId = meetingId;
      this.token = token;
      this.handlers = handlers || {};
      this.statusCb = statusCb || null;
      this.intentionallyClosed = false;
      this.attempts = 0;
      this.connected = false;
      this.queue = [];
      this.pingTimer = null;
      this.connect();
    }

    emitStatus(status) {
      this.status = status;
      if (this.statusCb) {
        try { this.statusCb(status); } catch (e) { /* noop */ }
      }
    }

    url() {
      var proto = App.CONFIG.WS_BASE;
      return proto + '/ws/meeting/' + encodeURIComponent(this.meetingId) + '/' + this.kind +
        '/?token=' + encodeURIComponent(this.token);
    }

    connect() {
      if (this.intentionallyClosed) return;
      var self = this;
      var ws;
      try {
        ws = new WebSocket(this.url());
      } catch (e) {
        this.scheduleReconnect();
        return;
      }
      this.ws = ws;

      ws.onopen = function () {
        self.connected = true;
        self.attempts = 0;
        self.emitStatus('connected');
        self.startPing();
        self.flushQueue();
      };

      ws.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (!msg || typeof msg !== 'object') return;
        if (msg.kind === 'pong') return;
        var handler = self.handlers[msg.kind];
        if (handler) {
          try { handler(msg); } catch (e) { console.error('[' + self.kind + '] handler error for ' + msg.kind, e); }
        }
        // Unknown kinds are ignored on purpose: the server broadcasts global
        // meeting events (meeting_ended, participant_removed, ...) to every
        // endpoint group and only one client-side handler reacts to each.
      };

      ws.onclose = function (ev) {
        self.connected = false;
        self.stopPing();
        if (self.intentionallyClosed) {
          self.emitStatus('closed');
          return;
        }
        if (ev.code === 4401) {
          // JWT rejected: reconnection cannot help until re-login.
          self.emitStatus('unauthorized');
          App.toast('Session expired for the meeting connection. Reloading...', 'warn');
          setTimeout(function () {
            location.href = 'login.html?next=' + encodeURIComponent(location.pathname + location.search);
          }, 1200);
          return;
        }
        if (ev.code === 4410) {
          self.emitStatus('closed');
          return;
        }
        self.emitStatus('reconnecting');
        self.scheduleReconnect();
      };

      ws.onerror = function () { /* onclose follows */ };
    }

    scheduleReconnect() {
      var self = this;
      if (this.intentionallyClosed) return;
      if (this.attempts >= MAX_RETRIES) {
        this.emitStatus('offline');
        App.toast(this.kind === 'signal' ? 'Lost connection to the meeting.' : this.kind + ' connection lost.', 'error');
        return;
      }
      var delay = Math.min(1000 * Math.pow(2, this.attempts), 10000);
      this.attempts++;
      setTimeout(function () { self.connect(); }, delay);
    }

    startPing() {
      var self = this;
      this.stopPing();
      this.pingTimer = setInterval(function () {
        if (self.connected) self.sendRaw({ type: 'ping' });
      }, 25000);
    }

    stopPing() {
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    }

    flushQueue() {
      var self = this;
      while (this.queue.length && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(this.queue.shift()));
      }
    }

    sendRaw(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      }
    }

    send(obj) {
      if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      } else {
        this.queue.push(obj);
        if (this.queue.length > 50) this.queue.shift();
      }
    }

    close() {
      this.intentionallyClosed = true;
      this.stopPing();
      if (this.ws) {
        try { this.ws.close(); } catch (e) { /* noop */ }
      }
    }
  }

  window.MeetingSocket = MeetingSocket;
})();
