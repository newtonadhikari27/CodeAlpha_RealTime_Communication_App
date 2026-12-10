"""
Base WebSocket consumer shared by all meeting endpoints.

Responsibilities:
- JWT authentication via ?token=<access> query parameter
- Meeting existence / ended checks
- Meeting membership validation (participants row, removal check)
- Secure room groups per meeting and endpoint kind
- Relay of server-side events broadcast with broadcast_event()
- Error handling for malformed incoming payloads
"""
import logging

from channels.generic.websocket import AsyncJsonWebsocketConsumer

from meetings import ws as ws_utils

logger = logging.getLogger(__name__)


class BaseMeetingConsumer(AsyncJsonWebsocketConsumer):
    group_suffix = None  # must be set by subclasses
    event_map = {}       # {"<client event type>": "handler_name"}

    async def connect(self):
        self.meeting_id = self.scope['url_route']['kwargs']['meeting_id']
        token = ws_utils.extract_token(self.scope)
        user = await ws_utils.get_user_from_token(token)
        if user is None:
            await self.close(code=4401)  # unauthorized: missing/expired JWT
            return
        meeting = await ws_utils.get_meeting(self.meeting_id)
        if meeting is None:
            await self.close(code=4404)  # meeting not found
            return
        if meeting.status == 'ended':
            await self.close(code=4410)  # meeting already ended
            return
        if not await ws_utils.is_meeting_member(user.id, self.meeting_id):
            await self.close(code=4403)  # not a member of this meeting
            return

        self.user = user
        self.meeting = meeting
        await self.channel_layer.group_add(
            ws_utils.group_name(self.meeting_id, self.group_suffix),
            self.channel_name,
        )
        await self.accept()
        try:
            await self.on_authenticated()
        except Exception:
            logger.exception('on_authenticated failed on %s', self.group_suffix)

    async def disconnect(self, code):
        if getattr(self, 'meeting', None):
            await self.channel_layer.group_discard(
                ws_utils.group_name(self.meeting_id, self.group_suffix),
                self.channel_name,
            )
            try:
                await self.on_disconnected(code)
            except Exception:
                logger.exception('on_disconnected failed on %s', self.group_suffix)

    async def receive_json(self, content, **kwargs):
        try:
            msg_type = content.get('type')
        except AttributeError:
            await self.send_json({'kind': 'error', 'detail': 'Payload must be a JSON object.'})
            return
        if not isinstance(msg_type, str):
            await self.send_json({'kind': 'error', 'detail': 'Missing event type.'})
            return
        handler_name = self.event_map.get(msg_type)
        if handler_name:
            try:
                await getattr(self, handler_name)(content)
            except Exception:
                logger.exception('Error handling %s on %s', msg_type, self.group_suffix)
                await self.send_json({'kind': 'error', 'detail': 'Server error while processing event.'})
            return
        if msg_type == 'ping':
            await self.send_json({'kind': 'pong'})
            return
        await self.send_json({'kind': 'error', 'detail': f'Unknown event type: {msg_type}'})

    async def relay_event(self, message):
        """Forward server-broadcast events to this client."""
        await self.send_json(message.get('event', {}))

    async def broadcast(self, payload):
        """Broadcast an event to every client in this endpoint's group."""
        await self.channel_layer.group_send(
            ws_utils.group_name(self.meeting_id, self.group_suffix),
            {'type': 'relay.event', 'event': payload},
        )

    # Subclass hooks ---------------------------------------------------
    async def on_authenticated(self):
        pass

    async def on_disconnected(self, code):
        pass
