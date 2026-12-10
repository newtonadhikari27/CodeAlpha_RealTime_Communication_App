/* ============================================================
   ConnectHub - screen sharing via getDisplayMedia + WebRTC
   ============================================================ */
(function () {
  'use strict';

  class ScreenShareManager {
    /**
     * @param {Object} opts
     *   webrtc       WebRTCManager
     *   participants ParticipantsPanel (to broadcast media_state)
     *   onStarted(stream) / onStopped(reason) callbacks
     */
    constructor(opts) {
      this.webrtc = opts.webrtc;
      this.participants = opts.participants;
      this.onStarted = opts.onStarted || function () {};
      this.onStopped = opts.onStopped || function () {};
      this.sharing = false;
      this.screenStream = null;
    }

    isSupported() {
      return Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
    }

    async start() {
      if (this.sharing) return;
      if (!this.isSupported()) {
        throw new Error('Screen sharing is not supported by this browser.');
      }
      var self = this;
      var stream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 15 },
          audio: false,
        });
      } catch (err) {
        if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
          throw new Error('Screen sharing permission was denied.');
        }
        if (err && err.name === 'NotSupportedError') {
          throw new Error('Screen sharing is not supported on this device/browser.');
        }
        throw new Error('Could not start screen sharing: ' + (err.message || err.name));
      }

      this.screenStream = stream;
      var track = stream.getVideoTracks()[0];
      this.sharing = true;

      // Browser "Stop sharing" button ends the track -> clean up.
      track.addEventListener('ended', function () {
        self.stop('browser');
      });

      await this.webrtc.publishScreenTrack(track);
      if (this.participants) {
        this.participants.sendMediaState({ screen: true });
      }
      this.onStarted(stream);
    }

    async stop(reason) {
      if (!this.sharing) return;
      var self = this;
      this.sharing = false;
      if (this.screenStream) {
        this.screenStream.getTracks().forEach(function (t) { t.stop(); });
        this.screenStream = null;
      }
      try {
        await this.webrtc.restoreCameraTrack();
      } catch (err) {
        console.error('[screen] restore camera failed', err);
      }
      if (this.participants) {
        this.participants.sendMediaState({ screen: false });
      }
      this.onStopped(reason || 'user');
    }

    toggle() {
      var self = this;
      if (this.sharing) {
        return this.stop('user').then(function () { return false; });
      }
      return this.start().then(function () { return true; });
    }
  }

  window.ScreenShareManager = ScreenShareManager;
})();
