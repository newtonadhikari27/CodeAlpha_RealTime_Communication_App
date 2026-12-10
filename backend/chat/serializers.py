from rest_framework import serializers

from accounts.models import User

from .models import ChatMessage


class ChatSenderSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'display_name', 'avatar_url']

    def get_avatar_url(self, obj):
        url = obj.avatar_url
        request = self.context.get('request')
        return request.build_absolute_uri(url) if (url and request) else url


class ChatMessageSerializer(serializers.ModelSerializer):
    sender = ChatSenderSerializer(read_only=True)

    class Meta:
        model = ChatMessage
        fields = ['id', 'sender', 'message', 'created_at']
        read_only_fields = ['id', 'sender', 'created_at']
