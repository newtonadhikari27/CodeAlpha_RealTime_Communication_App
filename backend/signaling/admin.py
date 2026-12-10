from django.contrib import admin

from .models import SignalPeer


@admin.register(SignalPeer)
class SignalPeerAdmin(admin.ModelAdmin):
    list_display = ['peer_id', 'user', 'meeting', 'joined_at']
    search_fields = ['peer_id', 'user__username', 'meeting__meeting_id']
