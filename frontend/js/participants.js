/* ============================================================
   ConnectHub - participant presence panel
   Presence socket: join/leave events, media state mirroring,
   host controls (remove participant), meeting lifecycle events.
   ============================================================ */
(function () {
  'use strict';

  class ParticipantsPanel {
    /**
     * @param {Object} meeting { id, myUserId, isHost }
     * @param {string} token
     * @param {Object} els { list, count, hostChip }
     * @param {Object} hooks { onRemoved, onMeetingEnded, onFileShared, onEventToast, onStatesChanged }
     */
    constructor(meeting, token, els, hooks) {
      this.meeting = meeting;
      this.token = token;
      this.els = els;
      this.hooks = hooks || {};
      this.participants = []; // latest list from the server

      var self = this;
      this.socket = new MeetingSocket('participants', meeting.id, token, {
        participants_list: function (msg) { self.handleList(msg); },
        participant_joined: function (msg) { self.handleJoined(msg); },
        participant_left: function (msg) { self.handleLeft(msg); },
        participant_update: function (msg) { self.handleUpdate(msg); },
        participant_removed: function (msg) { self.handleRemoved(msg); },
        meeting_ended: function (msg) { if (self.hooks.onMeetingEnded) self.hooks.onMeetingEnded(msg); },
        file_shared: function (msg) { if (self.hooks.onFileShared) self.hooks.onFileShared(msg); },
      }, function (status) {
        self.status = status;
      });
    }

    /* ---------------- incoming events ---------------- */

    handleList(msg) {
      this.participants = msg.participants || [];
      this.render();
      this.hooks.onStatesChanged && this.hooks.onStatesChanged(this.participants);
    }

    handleJoined(msg) {
      if (msg.user_id === this.meeting.myUserId) return; // self echo
      this.hooks.onEventToast && this.hooks.onEventToast('<b>' + App.esc(msg.name) + '</b> joined the meeting', 'join');
      this.refreshList();
    }

    handleLeft(msg) {
      if (msg.user_id === this.meeting.myUserId) return;
      this.hooks.onEventToast && this.hooks.onEventToast('<b>' + App.esc(msg.name) + '</b> left the meeting', 'leave');
      this.refreshList();
    }

    handleUpdate(msg) {
      var self = this;
      this.participants = this.participants.map(function (p) {
        if (p.user && p.user.id === msg.user_id) {
          return Object.assign({}, p, {
            audio_on: msg.audio_on, video_on: msg.video_on, screen_sharing: msg.screen_sharing,
          });
        }
        return p;
      });
      this.render();
      this.hooks.onStatesChanged && this.hooks.onStatesChanged(this.participants, msg.user_id);
    }

    handleRemoved(msg) {
      if (msg.user_id === this.meeting.myUserId) {
        this.hooks.onRemoved && this.hooks.onRemoved(msg);
        return;
      }
      this.hooks.onEventToast && this.hooks.onEventToast(
        '<b>' + App.esc(msg.name) + '</b> was removed by the host', 'remove');
      this.refreshList();
    }

    async refreshList() {
      var self = this;
      try {
        var rows = await App.api('/meetings/' + encodeURIComponent(this.meeting.id) + '/participants/');
        this.participants = rows;
        this.render();
        this.hooks.onStatesChanged && this.hooks.onStatesChanged(this.participants);
      } catch (err) {
        console.warn('[participants] refresh failed', err);
      }
    }

    /* ---------------- outgoing actions ---------------- */

    sendMediaState(state) {
      this.socket.send({
        type: 'media_state',
        audio: Boolean(state.audio),
        video: Boolean(state.video),
        screen: Boolean(state.screen),
      });
    }

    async removeParticipant(participantId) {
      var url = '/meetings/' + encodeURIComponent(this.meeting.id) +
        '/participants/' + encodeURIComponent(participantId) + '/';
      await App.api(url, { method: 'DELETE' });
    }

    /* ---------------- rendering ---------------- */

    render() {
      var list = this.els.list;
      if (!list) return;
      var self = this;
      this.participants = this.participants.slice().sort(function (a, b) {
        if (a.is_host !== b.is_host) return a.is_host ? -1 : 1;
        if (a.is_active !== b.is_active) return a.is_active ? -1 : 1;
        return (a.joined_at || '').localeCompare(b.joined_at || '');
      });
      var active = this.participants.filter(function (p) { return p.is_active; }).length;
      if (this.els.count) this.els.count.textContent = active + (active === 1 ? ' participant' : ' participants');

      list.innerHTML = this.participants.map(function (p) {
        var user = p.user || {};
        var isMe = user.id === self.meeting.myUserId;
        var mic = p.audio_on
          ? '<svg class="ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + App.icon('mic').slice(4) + '</svg>'
          : '<svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + App.icon('micOff').slice(4) + '</svg>';
        var cam = p.video_on
          ? '<svg class="ok" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + App.icon('cam').slice(4) + '</svg>'
          : '<svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + App.icon('camOff').slice(4) + '</svg>';
        var presenting = p.screen_sharing ? '<span class="pres">PRESENTING</span>' : '';
        var removeBtn = (self.meeting.isHost && !p.is_host && !isMe)
          ? '<button class="btn btn-sm btn-danger" data-remove="' + p.id + '" title="Remove from meeting">' + App.icon('trash') + '</button>'
          : '';
        return '<div class="person" data-user="' + user.id + '">' +
          App.avatarHtml(user) +
          '<div class="p-name">' + App.esc(user.display_name || user.username) +
          (p.is_host ? ' <span class="badge badge-host">HOST</span>' : '') +
          (isMe ? ' <span class="you">(you)</span>' : '') +
          (p.is_active ? '' : ' <span class="you">(offline)</span>') +
          '</div>' +
          '<div class="p-status">' + presenting + mic + cam + '</div>' +
          removeBtn +
          '</div>';
      }).join('');

      list.querySelectorAll('[data-remove]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.dataset.remove;
          var target = self.participants.find(function (p) { return String(p.id) === String(id); });
          var ok = await App.confirmDialog({
            title: 'Remove participant?',
            message: (target && target.user.display_name || 'This participant') + ' will be removed from the meeting and cannot rejoin.',
            confirmText: 'Remove',
            danger: true,
          });
          if (!ok) return;
          try {
            await self.removeParticipant(id);
            App.toast('Participant removed.', 'success');
          } catch (err) {
            App.toast(err.message, 'error');
          }
        });
      });
    }

    close() { this.socket.close(); }
  }

  window.ParticipantsPanel = ParticipantsPanel;
})();
