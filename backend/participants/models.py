from django.conf import settings
from django.db import models

from meetings.models import Meeting


class MeetingParticipant(models.Model):
    """Links a user to a meeting, tracking presence and media state."""

    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='participants',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='meeting_participations',
    )
    joined_at = models.DateTimeField(auto_now_add=True)
    left_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    was_removed = models.BooleanField(default=False)

    # Live media state (mirrored to all clients via the participants socket).
    audio_on = models.BooleanField(default=True)
    video_on = models.BooleanField(default=True)
    screen_sharing = models.BooleanField(default=False)

    class Meta:
        ordering = ['joined_at']
        constraints = [
            models.UniqueConstraint(
                fields=['meeting', 'user'],
                name='unique_participant_per_meeting',
            ),
        ]

    def __str__(self):
        return f'{self.user.username} in {self.meeting.meeting_id}'

    @property
    def is_host(self):
        return self.meeting.host_id == self.user_id


class PresenceSocket(models.Model):
    """
    Registry of open presence (participants) WebSocket connections.

    Used to announce a join only on the user's first socket for a meeting and
    to announce a leave only after the user's last socket closes - so multi-tab
    users and reconnects do not spam join/leave events.
    """
    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='presence_sockets',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='presence_sockets',
    )
    channel_name = models.CharField(max_length=128, db_index=True)
    connected_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=['meeting', 'user', 'channel_name'],
                name='unique_presence_socket',
            ),
        ]

    def __str__(self):
        return f'{self.user.username}@{self.meeting.meeting_id}'
