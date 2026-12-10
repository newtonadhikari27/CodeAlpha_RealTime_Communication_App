from django.conf import settings
from django.db import models
from django.utils import timezone
from datetime import timedelta

from meetings.models import Meeting


class SignalPeer(models.Model):
    """
    Registry of currently-connected WebRTC peers for a meeting.

    Each browser tab / socket connection registers one row so that:
    - a newly connected participant can discover the existing peers,
    - peers are visible across channel-layer backends (Redis or in-memory),
    - stale rows (crashed workers) can be garbage-collected by age.

    peer_id is unique per socket connection, so the same user joining from
    two tabs is treated as two independent peers.
    """
    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='signal_peers',
    )
    peer_id = models.CharField(max_length=40, unique=True, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='signal_peers',
    )
    display_name = models.CharField(max_length=150)
    channel_name = models.CharField(max_length=128)
    joined_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['joined_at']

    def __str__(self):
        return f'{self.peer_id} ({self.display_name})'

    @classmethod
    def list_active(cls, meeting, exclude_peer_id=None, max_age_hours=2):
        """
        Peers currently connected. Rows older than max_age_hours are treated
        as stale leftovers from a crashed worker and pruned on read.
        """
        cutoff = timezone.now() - timedelta(hours=max_age_hours)
        cls.objects.filter(meeting=meeting, joined_at__lt=cutoff).delete()
        qs = cls.objects.filter(meeting=meeting).exclude(peer_id=exclude_peer_id or '')
        return qs.select_related('user')
