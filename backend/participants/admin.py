from django.contrib import admin

from .models import MeetingParticipant


@admin.register(MeetingParticipant)
class MeetingParticipantAdmin(admin.ModelAdmin):
    list_display = [
        'user', 'meeting', 'joined_at', 'left_at',
        'is_active', 'was_removed', 'audio_on', 'video_on', 'screen_sharing',
    ]
    list_filter = ['is_active', 'was_removed', 'screen_sharing']
    search_fields = ['user__username', 'meeting__meeting_id', 'meeting__title']
    readonly_fields = ['joined_at']
