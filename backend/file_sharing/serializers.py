from rest_framework import serializers

from accounts.models import User

from .models import SharedFile


class FileUploaderSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(read_only=True)
    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ['id', 'username', 'display_name', 'avatar_url']

    def get_avatar_url(self, obj):
        url = obj.avatar_url
        request = self.context.get('request')
        return request.build_absolute_uri(url) if (url and request) else url


class SharedFileSerializer(serializers.ModelSerializer):
    uploader = FileUploaderSerializer(read_only=True)
    download_url = serializers.SerializerMethodField()
    mine = serializers.SerializerMethodField()

    class Meta:
        model = SharedFile
        fields = [
            'id', 'meeting', 'file_name', 'file_size', 'extension',
            'uploader', 'uploaded_at', 'download_url', 'mine',
        ]

    def get_download_url(self, obj):
        request = self.context.get('request')
        if not request or not getattr(request, 'user', None) or request.user.is_anonymous:
            return None
        from .tokens import make_download_token
        token = make_download_token(obj.id, request.user.id)
        path = f'/api/files/{obj.id}/download/?t={token}'
        return request.build_absolute_uri(path)

    def get_mine(self, obj):
        request = self.context.get('request')
        return bool(request and getattr(request, 'user', None) and obj.uploader_id == request.user.id)
