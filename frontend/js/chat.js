/* ============================================================
   ConnectHub - real-time meeting chat (WebSocket + REST history)
   ============================================================ */
(function () {
  'use strict';

  class ChatPanel {
    /**
     * @param {string} meetingId
     * @param {string} token
     * @param {Object} els  { panel, messages, input, form, sendBtn, typing, count }
     */
    constructor(meetingId, token, els) {
      this.meetingId = meetingId;
      this.token = token;
      this.els = els;
      this.myUserId = (App.session.user || {}).id;
      this.typingTimer = null;
      this.lastTypingSent = 0;

      var self = this;
      this.socket = new MeetingSocket('chat', meetingId, token, {
        chat_ready: function (msg) { self.handleReady(msg); },
        message: function (msg) { self.handleMessage(msg); },
        typing: function (msg) { self.handleTyping(msg); },
      }, function (status) {
        self.setStatus(status);
      });

      this.bindUi();
      this.loadHistory();
    }

    setStatus(status) {
      var disabled = status !== 'connected';
      if (this.els.input) this.els.input.disabled = disabled;
      if (this.els.sendBtn) this.els.sendBtn.disabled = disabled;
      if (disabled && this.els.messages) {
        var note = document.createElement('div');
        note.className = 'small muted text-center';
        note.textContent = status === 'reconnecting' ? 'Reconnecting chat...' : 'Chat offline.';
        note.dataset.transient = '1';
        this.els.messages.appendChild(note);
      }
    }

    bindUi() {
      var self = this;
      if (this.els.form) {
        this.els.form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          self.sendCurrent();
        });
      }
      if (this.els.input) {
        this.els.input.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            self.sendCurrent();
          }
        });
        this.els.input.addEventListener('input', function () { self.notifyTyping(); });
      }
      if (this.els.messages) {
        this.els.messages.addEventListener('scroll', function () {
          var el = self.els.messages;
          el.dataset.autoScroll = (el.scrollHeight - el.scrollTop - el.clientHeight) < 60;
        });
      }
    }

    async loadHistory() {
      var self = this;
      try {
        var data = await App.api('/meetings/' + encodeURIComponent(this.meetingId) + '/messages/?limit=100');
        (data.messages || []).forEach(function (message) {
          self.renderMessage(message, false);
        });
        this.scrollToBottom();
      } catch (err) {
        // Non-fatal: live chat still works via the socket.
        console.warn('[chat] history load failed', err);
      }
    }

    handleReady() {
      // Socket history also arrives as fallback if REST failed earlier.
      this.setStatus('connected');
    }

    handleMessage(msg) {
      var mine = msg.sender && msg.sender.user_id === this.myUserId;
      this.renderMessage({
        sender: { display_name: msg.sender.name, id: msg.sender.user_id },
        message: msg.message,
        created_at: msg.created_at,
      }, mine);
    }

    handleTyping(msg) {
      if (msg.user_id === this.myUserId) return;
      var el = this.els.typing;
      if (!el) return;
      el.textContent = msg.name + ' is typing...';
      clearTimeout(this.typingTimer);
      this.typingTimer = setTimeout(function () { el.textContent = ''; }, 2200);
    }

    notifyTyping() {
      var now = Date.now();
      if (now - this.lastTypingSent < 2000) return;
      this.lastTypingSent = now;
      this.socket.send({ type: 'typing' });
    }

    sendCurrent() {
      var input = this.els.input;
      if (!input) return;
      var text = input.value.trim();
      if (!text) return;
      if (text.length > 2000) {
        App.toast('Message too long (max 2000 characters).', 'warn');
        return;
      }
      this.socket.send({ type: 'message', message: text });
      input.value = '';
    }

    renderMessage(message, mine) {
      var wrap = this.els.messages;
      if (!wrap) return;
      var senderName = (message.sender && (message.sender.display_name || message.sender.name)) || 'Unknown';
      var time = '';
      if (message.created_at) {
        var d = new Date(message.created_at);
        time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      }
      var el = document.createElement('div');
      el.className = 'chat-msg' + (mine ? ' self' : '');
      el.innerHTML =
        App.avatarHtml({ display_name: senderName, avatar_url: message.sender && message.sender.avatar_url }, 'sm') +
        '<div class="cm-body">' +
        '<div class="cm-head"><span class="cm-name">' + App.esc(senderName) + '</span>' +
        '<span class="cm-time">' + App.esc(time) + '</span></div>' +
        '<div class="cm-text">' + App.esc(message.message) + '</div>' +
        '</div>';
      wrap.appendChild(el);
      // Remove transient status notes once real messages arrive.
      wrap.querySelectorAll('[data-transient]').forEach(function (n) { n.remove(); });
      if (wrap.dataset.autoScroll !== 'false') this.scrollToBottom();
    }

    scrollToBottom() {
      var wrap = this.els.messages;
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }

    setCount(count) {
      if (this.els.count) this.els.count.textContent = String(count);
    }

    close() { this.socket.close(); }
  }

  window.ChatPanel = ChatPanel;
})();
