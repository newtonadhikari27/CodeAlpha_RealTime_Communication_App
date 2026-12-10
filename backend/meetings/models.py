import secrets
from django.db import models
from django.conf import settings
from django.utils import timezone

# Consonant-friendly alphabet (no l / o) for readable meeting codes.
MEETING_ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz'


def generate_meeting_id():
    """Google-Meet style meeting code: xxx-yyyy-zzz."""
    groups = [
        ''.join(secrets.choice(MEETING_ID_ALPHABET) for _ in range(length))
        for length in (3, 4, 3)
    ]
    return '-'.join(groups)


class Meeting(models.Model):
    """A meeting room created by a host."""

    class Status(models.TextChoices):
        SCHEDULED = 'scheduled', 'Scheduled'
        LIVE = 'live', 'Live'
        ENDED = 'ended', 'Ended'

    host = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='hosted_meetings',
    )
    meeting_id = models.CharField(
        max_length=16, unique=True, db_index=True,
        default=generate_meeting_id, editable=False,
    )
    title = models.CharField(max_length=120)
    description = models.TextField(blank=True, default='')
    is_private = models.BooleanField(default=False)
    status = models.CharField(
        max_length=10, choices=Status.choices,
        default=Status.SCHEDULED, db_index=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                check=~models.Q(title=''),
                name='meeting_title_not_empty',
            ),
        ]

    def __str__(self):
        return f'{self.title} ({self.meeting_id})'

    @property
    def is_live(self):
        return self.status == self.Status.LIVE

    @property
    def duration_seconds(self):
        if not self.started_at:
            return 0
        end = self.ended_at or timezone.now()
        return max(0, int((end - self.started_at).total_seconds()))

    def start_if_needed(self):
        """Move a scheduled meeting to live and return True if it started now."""
        if self.status == self.Status.SCHEDULED:
            self.status = self.Status.LIVE
            self.started_at = timezone.now()
            self.save(update_fields=['status', 'started_at'])
            return True
        return False

    def active_participants_count(self):
        return self.participants.filter(is_active=True).count()


class MeetingInvitation(models.Model):
    """A shareable invitation token for a meeting."""

    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='invitations',
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='sent_invitations',
    )
    invitation_token = models.CharField(
        max_length=64, unique=True, editable=False,
    )
    expires_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'Invitation for {self.meeting.meeting_id}'

    @property
    def is_valid(self):
        return self.expires_at is None or self.expires_at > timezone.now()

    @classmethod
    def find_valid(cls, meeting, token):
        """Return a valid invitation for this meeting/token, or None."""
        if not token:
            return None
        invitation = cls.objects.filter(meeting=meeting, invitation_token=token).first()
        return invitation if (invitation and invitation.is_valid) else None

    @classmethod
    def create_for_meeting(cls, meeting, invited_by):
        import uuid
        return cls.objects.create(
            meeting=meeting,
            invited_by=invited_by,
            invitation_token=uuid.uuid4().hex,
        )
