/* ============================================================
   ConnectHub - WebRTC mesh engine (real P2P media, no server relay)

   - One RTCPeerConnection per remote peer (mesh topology).
   - The newly joined peer initiates offers to all existing peers.
   - Perfect-negotiation (polite/impolite) guards against offer
     collisions from ICE restarts and renegotiations.
   - Media travels peer-to-peer (DTLS-SRTP encrypted). Only
     signaling messages ever touch the server.
   ============================================================ */
(function () {
  'use strict';

  class WebRTCManager {
    /**
     * @param {Object} opts
     *   signaling   MeetingSocket ('signal' kind) with .send()
     *   localStream MediaStream|null  (null when no camera/mic permission)
     *   iceServers  array of RTCIceServer
     *   callbacks: { onRemoteStream(peerId, stream, track),
     *                onRemoteTrackState(peerId, kind, muted),
     *                onPeerState(peerId, state),
     *                onLocalPeerId(peerId) }
     */
    constructor(opts) {
      this.signaling = opts.signaling;
      this.localStream = opts.localStream || null;
      this.iceServers = opts.iceServers && opts.iceServers.length
        ? opts.iceServers : App.CONFIG.DEFAULT_ICE;
      this.callbacks = opts.callbacks || {};
      this.peers = new Map();       // peerId -> peer state
      this.myPeerId = null;
      this.restartTimers = new Map();
    }

    setLocalPeerId(peerId) {
      this.myPeerId = peerId;
      if (this.callbacks.onLocalPeerId) this.callbacks.onLocalPeerId(peerId);
    }

    hasAudio() { return Boolean(this.localStream && this.localStream.getAudioTracks().length); }
    hasVideo() { return Boolean(this.localStream && this.localStream.getVideoTracks().length); }

    /* ---------------- peer lifecycle ---------------- */

    createPeer(peerId, initiator) {
      if (this.peers.has(peerId)) return this.peers.get(peerId);
      var self = this;
      var pc = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
      var state = {
        pc: pc,
        polite: this.myPeerId < peerId, // deterministic role split
        makingOffer: false,
        ignoreOffer: false,
        settingRemoteAnswerPending: false,
        stream: new MediaStream(),
        videoSender: null,
        initiator: Boolean(initiator),
      };
      this.peers.set(peerId, state);

      // Attach local media (or recvonly transceivers when we have none,
      // so we can still *receive* audio/video from the remote peer).
      if (this.localStream && this.localStream.getTracks().length) {
        this.localStream.getTracks().forEach(function (track) {
          var sender = pc.addTrack(track, self.localStream);
          if (track.kind === 'video') state.videoSender = sender;
        });
      }
      if (!this.hasAudio()) pc.addTransceiver('audio', { direction: 'recvonly' });
      if (!this.hasVideo()) pc.addTransceiver('video', { direction: 'recvonly' });

      pc.onicecandidate = function (ev) {
        if (ev.candidate) {
          self.signaling.send({ type: 'ice', to: peerId, candidate: ev.candidate.toJSON() });
        }
      };

      pc.ontrack = function (ev) {
        var stream = ev.streams && ev.streams[0] ? ev.streams[0] : state.stream;
        if (stream !== state.stream) {
          state.stream.getTracks().forEach(function (t) { stream.addTrack(t); });
          state.stream = stream;
        }
        if (self.callbacks.onRemoteStream) self.callbacks.onRemoteStream(peerId, stream, ev.track);
        ev.track.onmute = function () {
          if (self.callbacks.onRemoteTrackState) self.callbacks.onRemoteTrackState(peerId, ev.track.kind, true);
        };
        ev.track.onunmute = function () {
          if (self.callbacks.onRemoteTrackState) self.callbacks.onRemoteTrackState(peerId, ev.track.kind, false);
        };
      };

      pc.onconnectionstatechange = function () {
        var st = pc.connectionState;
        if (self.callbacks.onPeerState) self.callbacks.onPeerState(peerId, st);
        if (st === 'failed') self.scheduleIceRestart(peerId);
      };

      if (initiator) {
        // Fire the first offer once tracks/transceivers are queued.
        setTimeout(function () { self.ensureOffer(peerId); }, 0);
      }
      return state;
    }

    connectToPeers(peers) {
      var self = this;
      (peers || []).forEach(function (peer) {
        if (peer.peer_id === self.myPeerId) return;
        self.createPeer(peer.peer_id, true);
      });
    }

    removePeer(peerId) {
      var state = this.peers.get(peerId);
      if (!state) return;
      try { state.pc.close(); } catch (e) { /* noop */ }
      this.peers.delete(peerId);
      var timer = this.restartTimers.get(peerId);
      if (timer) { clearTimeout(timer); this.restartTimers.delete(peerId); }
      if (this.callbacks.onPeerRemoved) this.callbacks.onPeerRemoved(peerId);
    }

    destroy() {
      var self = this;
      this.peers.forEach(function (_state, peerId) { self.removePeer(peerId); });
      this.myPeerId = null;
    }

    peerCount() { return this.peers.size; }

    peerUserIds() {
      var ids = new Set();
      this.peers.forEach(function (_state, peerId) {
        var userId = peerId.split(':')[0];
        if (userId) ids.add(userId);
      });
      return ids;
    }

    /* ---------------- signaling handling ---------------- */

    handleSignal(msg) {
      if (msg.to !== this.myPeerId) return; // not for us
      if (msg.kind === 'sdp') {
        this.handleDescription(msg.from, msg.sdp);
      } else if (msg.kind === 'ice') {
        this.handleCandidate(msg.from, msg.candidate);
      }
    }

    async handleDescription(peerId, description) {
      var state = this.peers.get(peerId) || this.createPeer(peerId, false);
      var pc = state.pc;
      try {
        var readyForOffer = !state.makingOffer &&
          (pc.signalingState === 'stable' || state.settingRemoteAnswerPending);
        var offerCollision = description.type === 'offer' && !readyForOffer;
        state.ignoreOffer = !state.polite && offerCollision;
        if (state.ignoreOffer) {
          console.info('[webrtc] ignoring colliding offer from', peerId);
          return;
        }
        state.settingRemoteAnswerPending = description.type === 'answer';
        if (offerCollision && state.polite) {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(description);
        state.settingRemoteAnswerPending = false;
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          this.signaling.send({ type: 'sdp', to: peerId, sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
        }
      } catch (err) {
        console.error('[webrtc] description handling failed for', peerId, err);
      }
    }

    async handleCandidate(peerId, candidate) {
      var state = this.peers.get(peerId);
      if (!state) state = this.createPeer(peerId, false);
      try {
        if (candidate) await state.pc.addIceCandidate(candidate);
      } catch (err) {
        if (!state.ignoreOffer) console.warn('[webrtc] addIceCandidate failed', err);
      }
    }

    /* ---------------- offers / renegotiation ---------------- */

    async ensureOffer(peerId) {
      var state = this.peers.get(peerId);
      if (!state) return;
      var pc = state.pc;
      if (pc.signalingState !== 'stable' || state.makingOffer) {
        state.pendingOffer = true; // retried on stable
        return;
      }
      try {
        state.makingOffer = true;
        await pc.setLocalDescription(await pc.createOffer());
        this.signaling.send({ type: 'sdp', to: peerId, sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
      } catch (err) {
        console.error('[webrtc] createOffer failed for', peerId, err);
      } finally {
        state.makingOffer = false;
        if (state.pendingOffer && pc.signalingState === 'stable') {
          state.pendingOffer = false;
          this.ensureOffer(peerId);
        }
      }
    }

    scheduleIceRestart(peerId) {
      var self = this;
      if (this.restartTimers.has(peerId)) return;
      var timer = setTimeout(function () {
        self.restartTimers.delete(peerId);
        var state = self.peers.get(peerId);
        if (!state) return;
        console.info('[webrtc] attempting ICE restart for', peerId);
        try { state.pc.restartIce(); } catch (e) { /* noop */ }
        if (state.polite) self.ensureOffer(peerId); // only one side re-offers
      }, 3000);
      this.restartTimers.set(peerId, timer);
    }

    /* ---------------- local media controls ---------------- */

    toggleLocalTrack(kind, enabled) {
      if (!this.localStream) return false;
      var track = kind === 'audio'
        ? this.localStream.getAudioTracks()[0]
        : this.localStream.getVideoTracks()[0];
      if (!track) return false;
      track.enabled = enabled;
      return true;
    }

    /** Start sharing: replace camera with screen (or add if no camera). */
    async publishScreenTrack(screenTrack) {
      var self = this;
      var jobs = [];
      this.peers.forEach(function (state, peerId) {
        jobs.push((async function () {
          try {
            if (state.videoSender) {
              await state.videoSender.replaceTrack(screenTrack);
            } else {
              state.videoSender = state.pc.addTrack(screenTrack, new MediaStream([screenTrack]));
              state.needsRenegotiation = true;
            }
          } catch (err) {
            console.error('[webrtc] publish screen track failed for', peerId, err);
          }
        })());
      });
      await Promise.all(jobs);
      this.renegotiateIfNeeded();
    }

    renegotiateIfNeeded() {
      var self = this;
      this.peers.forEach(function (state, peerId) {
        if (state.needsRenegotiation) {
          state.needsRenegotiation = false;
          self.ensureOffer(peerId);
        }
      });
    }

    /** Stop sharing: restore camera track, or remove the video sender when
     * there is no camera. Removing a sender requires renegotiation. */
    async restoreCameraTrack() {
      var self = this;
      var cameraTrack = this.hasVideo() ? this.localStream.getVideoTracks()[0] : null;
      var jobs = [];
      this.peers.forEach(function (state, peerId) {
        jobs.push((async function () {
          try {
            if (!state.videoSender) return;
            if (cameraTrack) {
              await state.videoSender.replaceTrack(cameraTrack);
            } else {
              state.pc.removeTrack(state.videoSender);
              state.videoSender = null;
              state.needsRenegotiation = true;
            }
          } catch (err) {
            console.error('[webrtc] restore camera track failed for', peerId, err);
          }
        })());
      });
      await Promise.all(jobs);
      this.renegotiateIfNeeded();
    }
  }

  window.WebRTCManager = WebRTCManager;
})();
