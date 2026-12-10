"""
WebSocket endpoint: ws/meeting/<meeting_id>/participants/?token=<jwt>

Handles participant presence, join/leave notifications, live media state
(microphone / camera / screen share) and end-of-meeting / removal events.
"""
import logging

from channels.db import database_sync_to_async
from django.utils import timezone

from meetings.base_consumer import BaseMeetingConsumer
from meetings.ws import broadcast_event
from notifications.models import Notification

logger = logging.getLogger(__name__)


class ParticipantsConsumer(BaseMeetingConsumer):
    group_suffix = 'participants'
    event_map = {
        'media_state': 'handle_media_state',
        'ping': 'handle_ping',
    }

    # --- helpers ------------------------------------------------------

    @database_sync_to_async
    def _sync_presence_connect(self):
        """
        Register this socket as a presence connection. Returns
        (participant_row, announce_join) - announce_join is True only on the
        user's first presence socket for this meeting.
        """
        from participants.models import MeetingParticipant, PresenceSocket
        row, _created = MeetingParticipant.objects.get_or_create(
            meeting=self.meeting, user=self.user,
        )
        if row.was_removed:
            return None
        row.is_active = True
        row.left_at = None
        row.save(update_fields=['is_active', 'left_at'])
        first = not PresenceSocket.objects.filter(
            meeting=self.meeting, user=self.user,
        ).exists()
        PresenceSocket.objects.get_or_create(
            meeting=self.meeting, user=self.user,
            channel_name=self.channel_name,
        )
        return row, first

    @database_sync_to_async
    def _sync_presence_disconnect(self):
        """Unregister this socket; announce a leave only when it was the
        user's last presence socket."""
        from participants.models import MeetingParticipant, PresenceSocket
        PresenceSocket.objects.filter(channel_name=self.channel_name).delete()
        still_connected = PresenceSocket.objects.filter(
            meeting=self.meeting, user=self.user,
        ).exists()
        if still_connected:
            return None
        row = MeetingParticipant.objects.filter(
            meeting=self.meeting, user=self.user,
        ).first()
        if not row or not row.is_active or row.was_removed:
            return None
        if self.meeting.status == 'ended':
            return None
        row.is_active = False
        row.left_at = timezone.now()
        row.save(update_fields=['is_active', 'left_at'])
        return row

    @database_sync_to_async
    def _participant_list(self):
        from participants.serializers import MeetingParticipantSerializer
        rows = self.meeting.participants.select_related('user').order_by('joined_at')
        me = rows.filter(user=self.user).first()
        return (
            MeetingParticipantSerializer(rows, many=True).data,
            {'participant_id': me.id if me else None,
             'is_host': self.meeting.host_id == self.user.id},
        )

    @database_sync_to_async
    def _update_media_state(self, audio, video, screen):
        from participants.models import MeetingParticipant
        row = MeetingParticipant.objects.filter(
            meeting=self.meeting, user=self.user,
        ).first()
        if row and not row.was_removed:
            row.audio_on = audio
            row.video_on = video
            row.screen_sharing = screen
            row.save(update_fields=['audio_on', 'video_on', 'screen_sharing'])
            return True
        return False

    # --- lifecycle ----------------------------------------------------

    async def on_authenticated(self):
        result = await self._sync_presence_connect()
        if result is None:
            # Removed members cannot hold presence; close the socket.
            await self.close(code=4403)
            return
        row, announced = result
        participants, me = await self._participant_list()
        await self.send_json({
            'kind': 'participants_list',
            'participants': participants,
            'me': me,
            'meeting': {
                'meeting_id': self.meeting_id,
                'status': self.meeting.status,
                'started_at': self.meeting.started_at.isoformat() if self.meeting.started_at else None,
            },
        })
        if announced:
            await self.broadcast({
                'kind': 'participant_joined',
                'user_id': self.user.id,
                'name': self.user.display_name,
                'avatar_url': self.user.avatar_url or '',
                'participant_id': row.id,
            })
            # Notify the host that somebody joined their meeting.
            if self.meeting.host_id != self.user.id:
                await self._notify_host(row)

    @database_sync_to_async
    def _notify_host(self, row):
        if Notification.objects.filter(
            meeting=self.meeting,
            recipient=self.meeting.host,
            type=Notification.Type.JOINED,
            message__contains=f'{self.user.display_name} joined',
            created_at__gte=timezone.now() - timezone.timedelta(minutes=1),
        ).exists():
            return
        Notification.objects.create(
            recipient=self.meeting.host,
            meeting=self.meeting,
            type=Notification.Type.JOINED,
            title='Participant joined',
            message=f'{self.user.display_name} joined "{self.meeting.title}".',
        )

    async def on_disconnected(self, code):
        row = await self._sync_presence_disconnect()
        if row:
            await self.broadcast({
                'kind': 'participant_left',
                'participant_id': row.id,
                'user_id': self.user.id,
                'name': self.user.display_name,
            })

    # --- client events ------------------------------------------------

    async def handle_media_state(self, content):
        def flag(value):
            return bool(value) if isinstance(value, bool) else None

        audio = flag(content.get('audio'))
        video = flag(content.get('video'))
        screen = flag(content.get('screen'))
        if audio is None or video is None or screen is None:
            await self.send_json({'kind': 'error',
                                  'detail': 'media_state requires boolean audio, video and screen.'})
            return
        ok = await self._update_media_state(audio, video, screen)
        if ok:
            await self.broadcast({
                'kind': 'participant_update',
                'user_id': self.user.id,
                'audio_on': audio,
                'video_on': video,
                'screen_sharing': screen,
            })

    async def handle_ping(self, content):
        await self.send_json({'kind': 'pong'})
