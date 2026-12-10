from django.contrib import admin

from .models import ChatMessage


@admin.register(ChatMessage)
class ChatMessageAdmin(admin.ModelAdmin):
    list_display = ['meeting', 'sender', 'short_message', 'created_at']
    list_filter = ['created_at', 'meeting']
    search_fields = ['message', 'sender__username', 'meeting__meeting_id']
    readonly_fields = ['created_at']

    @admin.display(description='Message')
    def short_message(self, obj):
        return obj.message[:60]
