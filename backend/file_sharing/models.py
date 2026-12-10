import os

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models

from meetings.models import Meeting


def sanitize_filename(name):
    """Strip directories and dangerous characters from an uploaded filename."""
    base = os.path.basename(name or 'file')
    base = base.replace('\\', '_').replace('/', '_').strip()
    base = ''.join(ch if (ch.isalnum() or ch in ' ._-()[]') else '_' for ch in base)
    base = base.lstrip('.') or 'file'
    return base[:200]


class SharedFile(models.Model):
    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='files',
    )
    uploader = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='shared_files',
    )
    file = models.FileField(upload_to='meeting_files/%Y/%m/')
    file_name = models.CharField(max_length=200)
    file_size = models.PositiveBigIntegerField()
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-uploaded_at']

    def __str__(self):
        return f'{self.file_name} ({self.meeting.meeting_id})'

    @property
    def extension(self):
        return os.path.splitext(self.file_name)[1].lower()


def validate_upload(file_obj):
    """Validate type/size before the file hits storage."""
    max_bytes = settings.FILE_MAX_MB * 1024 * 1024
    if file_obj.size > max_bytes:
        raise ValidationError(f'File too large. Maximum allowed size is {settings.FILE_MAX_MB} MB.')
    name = sanitize_filename(file_obj.name)
    ext = os.path.splitext(name)[1].lower()
    if ext in settings.BLOCKED_FILE_EXTENSIONS:
        raise ValidationError(f'Files of type "{ext}" are not allowed.')
    return name
