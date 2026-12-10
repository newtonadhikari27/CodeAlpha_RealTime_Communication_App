from django.contrib import admin

from participants.models import MeetingParticipant

from .models import Meeting, MeetingInvitation


class MeetingParticipantInline(admin.TabularInline):
    model = MeetingParticipant
    extra = 0
    fields = ['user', 'joined_at', 'left_at', 'is_active', 'was_removed']
    readonly_fields = ['joined_at']
    show_change_link = True


class InvitationInline(admin.TabularInline):
    model = MeetingInvitation
    extra = 0
    readonly_fields = ['invitation_token', 'created_at']


@admin.register(Meeting)
class MeetingAdmin(admin.ModelAdmin):
    list_display = [
        'title', 'meeting_id', 'host', 'status', 'is_private',
        'participant_count', 'created_at', 'started_at', 'ended_at',
    ]
    list_filter = ['status', 'is_private', 'created_at']
    search_fields = ['title', 'meeting_id', 'host__username']
    readonly_fields = ['meeting_id', 'created_at', 'started_at', 'ended_at']
    inlines = [MeetingParticipantInline, InvitationInline]

    @admin.display(description='Participants')
    def participant_count(self, obj):
        return obj.active_participants_count()


@admin.register(MeetingInvitation)
class MeetingInvitationAdmin(admin.ModelAdmin):
    list_display = ['meeting', 'invited_by', 'invitation_token', 'expires_at', 'created_at']
    search_fields = ['meeting__meeting_id', 'invitation_token', 'invited_by__username']
    readonly_fields = ['invitation_token', 'created_at']
