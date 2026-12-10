from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from meetings.models import Meeting
from meetings.ws import broadcast_event
from notifications.models import Notification

from .models import MeetingParticipant
from .serializers import MeetingParticipantSerializer


def _is_member(meeting, user):
    return (
        meeting.host == user
        or meeting.participants.filter(user=user, was_removed=False).exists()
    )


class ParticipantListView(APIView):
    """GET /api/meetings/<meeting_id>/participants/"""

    def get(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if not _is_member(meeting, request.user):
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        rows = meeting.participants.select_related('user')
        return Response(MeetingParticipantSerializer(rows, many=True, context={'request': request}).data)


class ParticipantRemoveView(APIView):
    """DELETE /api/meetings/<meeting_id>/participants/<id>/ -- host only."""

    def delete(self, request, meeting_id, participant_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if meeting.host != request.user:
            return Response({'detail': 'Only the host can remove participants.'},
                            status=status.HTTP_403_FORBIDDEN)
        participant = get_object_or_404(
            MeetingParticipant, id=participant_id, meeting=meeting,
        )
        if participant.user == meeting.host:
            return Response({'detail': 'The host cannot be removed. End the meeting instead.'},
                            status=status.HTTP_400_BAD_REQUEST)
        if not participant.was_removed:
            participant.was_removed = True
            participant.is_active = False
            participant.left_at = timezone.now()
            participant.save(update_fields=['was_removed', 'is_active', 'left_at'])
            broadcast_event(meeting_id, {
                'kind': 'participant_removed',
                'participant_id': participant.id,
                'user_id': participant.user_id,
                'name': participant.user.display_name,
                'by': request.user.display_name,
            })
            Notification.objects.create(
                recipient=participant.user,
                meeting=meeting,
                type=Notification.Type.REMOVED,
                title='Removed from meeting',
                message=f'{request.user.display_name} removed you from "{meeting.title}".',
            )
        return Response({'detail': f'{participant.user.display_name} was removed from the meeting.'})
