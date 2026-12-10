from django.conf import settings
from django.db import models

from meetings.models import Meeting


class Notification(models.Model):
    """In-app notification for a specific user (dashboard bell)."""

    class Type(models.TextChoices):
        JOINED = 'joined', 'Participant joined'
        LEFT = 'left', 'Participant left'
        REMOVED = 'removed', 'Removed from meeting'
        FILE_SHARED = 'file_shared', 'File shared'
        MEETING_STARTED = 'meeting_started', 'Meeting started'
        MEETING_ENDED = 'meeting_ended', 'Meeting ended'

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications',
    )
    meeting = models.ForeignKey(
        Meeting, on_delete=models.SET_NULL, null=True, blank=True,
        related_name='notifications',
    )
    type = models.CharField(max_length=20, choices=Type.choices, db_index=True)
    title = models.CharField(max_length=120)
    message = models.CharField(max_length=255)
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.recipient.username}: {self.title}'
