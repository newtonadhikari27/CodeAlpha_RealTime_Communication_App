import mimetypes

from django.core.exceptions import ValidationError
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from meetings.models import Meeting
from meetings.ws import broadcast_event
from notifications.models import Notification

from .models import SharedFile, sanitize_filename, validate_upload
from .serializers import SharedFileSerializer
from .tokens import read_download_token


def _is_member(meeting, user):
    return (
        meeting.host == user
        or meeting.participants.filter(user=user, was_removed=False).exists()
    )


class FileUploadView(APIView):
    """POST /api/meetings/<meeting_id>/files/upload/ (multipart, field: file)"""
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if not _is_member(meeting, request.user):
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        upload = request.FILES.get('file')
        if upload is None:
            return Response({'detail': 'No file provided (multipart field "file").'},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            name = validate_upload(upload)
        except ValidationError as exc:
            return Response({'detail': exc.messages[0]},
                            status=status.HTTP_400_BAD_REQUEST)
        shared = SharedFile.objects.create(
            meeting=meeting,
            uploader=request.user,
            file=upload,
            file_name=name,
            file_size=upload.size,
        )
        data = SharedFileSerializer(shared, context={'request': request}).data
        broadcast_event(meeting_id, {
            'kind': 'file_shared',
            'file': {
                'id': shared.id,
                'file_name': shared.file_name,
                'file_size': shared.file_size,
                'download_url': data['download_url'],
            },
            'uploader': {
                'user_id': request.user.id,
                'name': request.user.display_name,
            },
        })
        for participant in meeting.participants.filter(is_active=True).exclude(user=request.user):
            Notification.objects.create(
                recipient=participant.user,
                meeting=meeting,
                type=Notification.Type.FILE_SHARED,
                title='File shared',
                message=f'{request.user.display_name} shared "{shared.file_name}" in "{meeting.title}".',
            )
        return Response(data, status=status.HTTP_201_CREATED)


class FileListView(APIView):
    """GET /api/meetings/<meeting_id>/files/"""

    def get(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if not _is_member(meeting, request.user):
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        files = meeting.files.select_related('uploader')
        return Response(SharedFileSerializer(files, many=True, context={'request': request}).data)


class MyFilesView(APIView):
    """GET /api/files/mine/ -- files uploaded by me or in my meetings."""

    def get(self, request):
        my_meetings = Meeting.objects.filter(
            participants__user=request.user, participants__was_removed=False,
        ) | Meeting.objects.filter(host=request.user)
        files = SharedFile.objects.filter(
            meeting__in=my_meetings
        ).distinct().select_related('uploader', 'meeting')[:30]
        return Response(SharedFileSerializer(files, many=True, context={'request': request}).data)


class FileDownloadView(APIView):
    """
    GET /api/files/<id>/download/?t=<signed-token>

    Protected with a short-lived signed token bound to the requesting user:
    browsers cannot send Authorization headers on plain <a> downloads, so the
    frontend requests signed URLs that expire after 5 minutes. The token also
    proves the user is a member of the meeting that owns the file.
    """
    permission_classes = [AllowAny]

    def get(self, request, pk):
        token = request.query_params.get('t', '')
        payload = read_download_token(token)
        if not payload:
            return Response({'detail': 'Invalid or expired download link.'},
                            status=status.HTTP_403_FORBIDDEN)
        file_id, user_id = payload
        if file_id != int(pk):
            return Response({'detail': 'Invalid download link.'},
                            status=status.HTTP_403_FORBIDDEN)
        shared = get_object_or_404(
            SharedFile.objects.select_related('meeting', 'uploader'), id=file_id,
        )
        from django.contrib.auth import get_user_model
        User = get_user_model()
        user = User.objects.filter(id=user_id, is_active=True).first()
        if not user or not _is_member(shared.meeting, user):
            return Response({'detail': 'You are not allowed to download this file.'},
                            status=status.HTTP_403_FORBIDDEN)
        if not shared.file.storage.exists(shared.file.name):
            return Response({'detail': 'File is missing from storage.'},
                            status=status.HTTP_404_NOT_FOUND)
        content_type = mimetypes.guess_type(shared.file_name)[0] or 'application/octet-stream'
        return FileResponse(
            shared.file.open('rb'),
            as_attachment=True,
            filename=shared.file_name,
            content_type=content_type,
        )
