"""
WebSocket endpoint: ws/meeting/<meeting_id>/chat/?token=<jwt>

Real-time meeting chat. Messages are validated, persisted and broadcast
to everyone in the room. Typing indicators are transient (not persisted).
"""
import logging

from channels.db import database_sync_to_async
from django.utils import timezone

from meetings.base_consumer import BaseMeetingConsumer

logger = logging.getLogger(__name__)

MAX_MESSAGE_LENGTH = 2000
HISTORY_LIMIT = 50


class ChatConsumer(BaseMeetingConsumer):
    group_suffix = 'chat'
    event_map = {
        'message': 'handle_message',
        'typing': 'handle_typing',
    }

    # --- lifecycle ------------------------------------------------------

    async def on_authenticated(self):
        history = await self._recent_messages()
        await self.send_json({
            'kind': 'chat_ready',
            'history': history,
            'you': {'user_id': self.user.id, 'name': self.user.display_name},
        })

    # --- helpers --------------------------------------------------------

    @database_sync_to_async
    def _recent_messages(self):
        from .models import ChatMessage
        qs = self.meeting.messages.select_related('sender')[:HISTORY_LIMIT]
        return [
            {
                'id': msg.id,
                'sender': {
                    'user_id': msg.sender.id,
                    'name': msg.sender.display_name,
                    'username': msg.sender.username,
                },
                'message': msg.message,
                'created_at': timezone.localtime(msg.created_at).isoformat(),
            }
            for msg in reversed(list(qs))
        ]

    @database_sync_to_async
    def _persist_message(self, text):
        from .models import ChatMessage
        msg = ChatMessage.objects.create(
            meeting=self.meeting, sender=self.user, message=text,
        )
        return {
            'id': msg.id,
            'sender': {
                'user_id': self.user.id,
                'name': self.user.display_name,
                'username': self.user.username,
            },
            'message': msg.message,
            'created_at': timezone.localtime(msg.created_at).isoformat(),
        }

    # --- client events ----------------------------------------------------

    async def handle_message(self, content):
        text = content.get('message')
        if not isinstance(text, str):
            await self.send_json({'kind': 'error', 'detail': 'Message must be a string.'})
            return
        text = text.strip()
        if not text:
            await self.send_json({'kind': 'error', 'detail': 'Message cannot be empty.'})
            return
        if len(text) > MAX_MESSAGE_LENGTH:
            await self.send_json({'kind': 'error',
                                  'detail': f'Message too long (max {MAX_MESSAGE_LENGTH} characters).'})
            return
        data = await self._persist_message(text)
        await self.broadcast({'kind': 'message', **data})

    async def handle_typing(self, content):
        await self.broadcast({
            'kind': 'typing',
            'user_id': self.user.id,
            'name': self.user.display_name,
        })
