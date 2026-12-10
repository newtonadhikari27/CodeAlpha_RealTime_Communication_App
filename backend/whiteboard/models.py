from django.db import models
from django.utils import timezone

from meetings.models import Meeting

MAX_STROKES = 5000


class Whiteboard(models.Model):
    """Persistent canvas state: the full list of drawing strokes."""

    meeting = models.OneToOneField(
        Meeting, on_delete=models.CASCADE, related_name='whiteboard',
    )
    canvas_data = models.JSONField(
        default=dict,
        help_text='{"strokes": [...], "cleared_at": optional ISO date}',
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Whiteboard'
        verbose_name_plural = 'Whiteboards'

    def __str__(self):
        return f'Whiteboard for {self.meeting.meeting_id}'

    @classmethod
    def get_or_create_for(cls, meeting):
        board, _ = cls.objects.get_or_create(meeting=meeting)
        return board

    @property
    def strokes(self):
        data = self.canvas_data if isinstance(self.canvas_data, dict) else {}
        return data.get('strokes', [])

    def replace_strokes(self, strokes):
        self.canvas_data = {'strokes': strokes, 'cleared_at': timezone.now().isoformat()}
        self.save(update_fields=['canvas_data', 'updated_at'])
