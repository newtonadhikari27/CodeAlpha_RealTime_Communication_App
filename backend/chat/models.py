from django.conf import settings
from django.db import models

from meetings.models import Meeting


class ChatMessage(models.Model):
    meeting = models.ForeignKey(
        Meeting, on_delete=models.CASCADE, related_name='messages',
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='chat_messages',
    )
    message = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                check=~models.Q(message=''),
                name='chat_message_not_empty',
            ),
        ]

    def __str__(self):
        return f'{self.sender.username}: {self.message[:40]}'
