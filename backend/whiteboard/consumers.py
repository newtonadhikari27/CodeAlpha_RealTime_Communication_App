"""
WebSocket endpoint: ws/meeting/<meeting_id>/whiteboard/?token=<jwt>

Real-time collaborative whiteboard. Clients send drawing actions (strokes,
live progress, clear); the server validates them, broadcasts to everyone in
the room and appends them to the persistent Whiteboard.canvas_data so new
participants receive a consistent state.

Drawing actions are synchronized as compact vector events -- never as full
canvas bitmaps.
"""
import logging

from channels.db import database_sync_to_async
from django.db import transaction

from meetings.base_consumer import BaseMeetingConsumer
from whiteboard.models import Whiteboard, MAX_STROKES
from whiteboard.validators import clean_stroke

logger = logging.getLogger(__name__)


class WhiteboardConsumer(BaseMeetingConsumer):
    group_suffix = 'whiteboard'
    event_map = {
        'stroke': 'handle_stroke',
        'progress': 'handle_progress',
        'clear': 'handle_clear',
    }

    # --- lifecycle ------------------------------------------------------

    async def on_authenticated(self):
        strokes = await self._load_strokes()
        await self.send_json({'kind': 'wb_state', 'strokes': strokes})

    # --- persistence ------------------------------------------------------

    @database_sync_to_async
    def _load_strokes(self):
        board = Whiteboard.get_or_create_for(self.meeting)
        return board.strokes

    @database_sync_to_async
    def _persist_stroke(self, stroke):
        with transaction.atomic():
            board = (
                Whiteboard.objects.select_for_update()
                .get_or_create(meeting=self.meeting)[0]
            )
            strokes = board.strokes
            strokes.append(stroke)
            if len(strokes) > MAX_STROKES:
                # Keep the most recent strokes when the history cap is hit.
                strokes = strokes[-MAX_STROKES:]
            board.canvas_data = {'strokes': strokes}
            board.save(update_fields=['canvas_data', 'updated_at'])

    @database_sync_to_async
    def _persist_clear(self):
        board = Whiteboard.get_or_create_for(self.meeting)
        board.replace_strokes([])

    # --- client events ------------------------------------------------------

    async def handle_stroke(self, content):
        stroke = clean_stroke(content.get('stroke'))
        if not stroke:
            await self.send_json({'kind': 'error', 'detail': 'Invalid stroke payload.'})
            return
        await self._persist_stroke(stroke)
        await self.broadcast({'kind': 'stroke', 'stroke': stroke, 'by': self.user.id})

    async def handle_progress(self, content):
        # Live in-progress preview: broadcast only, never persisted.
        stroke = clean_stroke(content.get('stroke'))
        if stroke:
            await self.broadcast({'kind': 'progress', 'stroke': stroke, 'by': self.user.id})

    async def handle_clear(self, content):
        await self._persist_clear()
        await self.broadcast({'kind': 'clear', 'by': self.user.id})
