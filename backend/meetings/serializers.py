from django.conf import settings
from rest_framework import serializers

from accounts.models import User
from accounts.serializers import UserSerializer

from .models import Meeting, MeetingInvitation


class HostBriefSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'display_name', 'avatar_url']

    def get_avatar_url(self, obj):
        url = obj.avatar_url
        request = self.context.get('request')
        return request.build_absolute_uri(url) if (url and request) else url


class MeetingSerializer(serializers.ModelSerializer):
    host = serializers.SerializerMethodField()
    participant_count = serializers.SerializerMethodField()

    class Meta:
        model = Meeting
        fields = [
            'id', 'meeting_id', 'title', 'description', 'is_private',
            'status', 'host', 'participant_count',
            'created_at', 'started_at', 'ended_at',
        ]

    def get_host(self, obj):
        return HostBriefSerializer(obj.host, context=self.context).data

    def get_participant_count(self, obj):
        return obj.active_participants_count()


class MeetingDetailSerializer(MeetingSerializer):
    """Full meeting data; includes the invitation token for members."""
    invitation_token = serializers.SerializerMethodField()

    class Meta(MeetingSerializer.Meta):
        fields = MeetingSerializer.Meta.fields + ['invitation_token']

    def get_invitation_token(self, obj):
        request = self.context.get('request')
        if not request or not getattr(request, 'user', None):
            return None
        user = request.user
        is_member = (
            user == obj.host
            or obj.participants.filter(user=user, was_removed=False).exists()
        )
        if not is_member:
            return None
        invitation = obj.invitations.filter(expires_at__isnull=True).first() \
            or obj.invitations.first()
        return invitation.invitation_token if invitation else None


class HistoryMeetingSerializer(MeetingSerializer):
    role = serializers.SerializerMethodField()
    duration_seconds = serializers.IntegerField(read_only=True)

    class Meta(MeetingSerializer.Meta):
        fields = MeetingSerializer.Meta.fields + ['role', 'duration_seconds']

    def get_role(self, obj):
        return 'host' if obj.host_id == self.context['request'].user.id else 'participant'


class JoinMeetingSerializer(serializers.Serializer):
    invitation_token = serializers.CharField(required=False, allow_blank=True, default='')
