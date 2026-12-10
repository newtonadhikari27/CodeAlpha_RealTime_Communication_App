from rest_framework import serializers

from accounts.models import User

from .models import MeetingParticipant


class ParticipantUserSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'display_name', 'avatar_url']

    def get_avatar_url(self, obj):
        url = obj.avatar_url
        request = self.context.get('request')
        return request.build_absolute_uri(url) if (url and request) else url


class MeetingParticipantSerializer(serializers.ModelSerializer):
    user = ParticipantUserSerializer(read_only=True)
    is_host = serializers.SerializerMethodField()

    class Meta:
        model = MeetingParticipant
        fields = [
            'id', 'user', 'is_host', 'joined_at', 'left_at', 'is_active',
            'was_removed', 'audio_on', 'video_on', 'screen_sharing',
        ]

    def get_is_host(self, obj):
        return obj.meeting.host_id == obj.user_id
