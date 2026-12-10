"""
WebSocket endpoint: ws/meeting/<meeting_id>/signal/?token=<jwt>

WebRTC signaling relay. The server NEVER touches media: audio/video travel
peer-to-peer over RTCPeerConnection (DTLS-SRTP encrypted). This consumer
only relays session descriptions (offers/answers) and ICE candidates
between authenticated, verified participants of the same meeting.

Protocol (JSON):
  server -> client:
    {"kind": "ready", "peer_id": "...", "peers": [...], "ice_servers": [...]}
    {"kind": "peer_joined", "peer": {...}}
    {"kind": "peer_left", "peer_id": "..."}
    {"kind": "sdp", "from": "...", "to": "...", "sdp": {"type": ..., "sdp": ...}}
    {"kind": "ice", "from": "...", "to": "...", "candidate": {...}}
    {"kind": "pong"}

  client -> server:
    {"type": "sdp", "to": "<peer_id>", "sdp": {"type": "offer"|"answer", "sdp": "..."}}
    {"type": "ice", "to": "<peer_id>", "candidate": {...}|null}
    {"type": "ping"}

Negotiation strategy: the newly connected peer creates the offer for every
existing peer; combined with the polite/impolite perfect-negotiation pattern
on the client this stays robust against offer collisions (e.g. ICE restarts).
"""
import logging
import uuid

from channels.db import database_sync_to_async
from django.conf import settings

from meetings.base_consumer import BaseMeetingConsumer

from .models import SignalPeer

logger = logging.getLogger(__name__)


class SignalingConsumer(BaseMeetingConsumer):
    group_suffix = 'signal'
    event_map = {
        'sdp': 'handle_sdp',
        'ice': 'handle_ice',
    }

    async def on_authenticated(self):
        self.peer_id = uuid.uuid4().hex[:12]
        peers = await self._register_peer()
        await self.send_json({
            'kind': 'ready',
            'peer_id': self.peer_id,
            'peers': peers,
            'ice_servers': settings.ICE_SERVERS,
            'you': {
                'user_id': self.user.id,
                'name': self.user.display_name,
                'username': self.user.username,
            },
        })
        await self.broadcast({
            'kind': 'peer_joined',
            'peer': {
                'peer_id': self.peer_id,
                'user_id': self.user.id,
                'name': self.user.display_name,
                'username': self.user.username,
                'avatar_url': self.user.avatar_url or '',
            },
        })

    # --- registry --------------------------------------------------------

    @database_sync_to_async
    def _register_peer(self):
        peer = SignalPeer.objects.create(
            meeting=self.meeting,
            peer_id=self.peer_id,
            user=self.user,
            display_name=self.user.display_name,
            channel_name=self.channel_name,
        )
        return [
            {
                'peer_id': other.peer_id,
                'user_id': other.user_id,
                'name': other.display_name,
                'username': other.user.username,
                'avatar_url': other.user.avatar_url or '',
            }
            for other in SignalPeer.list_active(self.meeting, exclude_peer_id=self.peer_id)
        ]

    @database_sync_to_async
    def _unregister_peer(self):
        SignalPeer.objects.filter(peer_id=getattr(self, 'peer_id', '')).delete()

    # --- client events ----------------------------------------------------

    async def handle_sdp(self, content):
        target = content.get('to')
        sdp = content.get('sdp')
        if not isinstance(target, str) or not isinstance(sdp, dict) \
                or sdp.get('type') not in ('offer', 'answer') \
                or not isinstance(sdp.get('sdp'), str):
            await self.send_json({'kind': 'error', 'detail': 'Invalid SDP payload.'})
            return
        await self.broadcast({
            'kind': 'sdp',
            'from': self.peer_id,
            'to': target,
            'sdp': {'type': sdp['type'], 'sdp': sdp['sdp']},
        })

    async def handle_ice(self, content):
        target = content.get('to')
        candidate = content.get('candidate')
        if not isinstance(target, str):
            await self.send_json({'kind': 'error', 'detail': 'Invalid ICE payload.'})
            return
        await self.broadcast({
            'kind': 'ice',
            'from': self.peer_id,
            'to': target,
            'candidate': candidate,
        })

    # --- lifecycle ----------------------------------------------------

    async def on_disconnected(self, code):
        await self._unregister_peer()
        await self.broadcast({
            'kind': 'peer_left',
            'peer_id': getattr(self, 'peer_id', None),
        })
