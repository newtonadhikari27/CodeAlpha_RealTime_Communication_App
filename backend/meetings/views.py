from django.conf import settings
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from notifications.models import Notification
from participants.models import MeetingParticipant
from participants.serializers import MeetingParticipantSerializer

from .models import Meeting, MeetingInvitation
from .serializers import (
    HistoryMeetingSerializer,
    JoinMeetingSerializer,
    MeetingDetailSerializer,
    MeetingSerializer,
)
from .ws import broadcast_event


def _detail(meeting, request):
    return MeetingDetailSerializer(meeting, context={'request': request}).data


class MeetingCreateView(APIView):
    """POST /api/meetings/create/"""

    def post(self, request):
        title = (request.data.get('title') or '').strip()
        if not title:
            return Response({'title': ['Title is required.']},
                            status=status.HTTP_400_BAD_REQUEST)
        if len(title) > 120:
            return Response({'title': ['Title must be 120 characters or fewer.']},
                            status=status.HTTP_400_BAD_REQUEST)
        meeting = Meeting.objects.create(
            host=request.user,
            title=title,
            description=(request.data.get('description') or '').strip()[:500],
            is_private=bool(request.data.get('is_private', False)),
        )
        MeetingInvitation.create_for_meeting(meeting, invited_by=request.user)
        MeetingParticipant.objects.get_or_create(meeting=meeting, user=request.user)
        return Response(_detail(meeting, request), status=status.HTTP_201_CREATED)


class MeetingListView(APIView):
    """GET /api/meetings/ -- meetings the user hosts or joined."""

    def get(self, request):
        limit = min(int(request.query_params.get('limit', 20)), 100)
        hosted = Meeting.objects.filter(host=request.user)
        joined_ids = MeetingParticipant.objects.filter(
            user=request.user, was_removed=False
        ).values_list('meeting_id', flat=True)
        meetings = (hosted | Meeting.objects.filter(id__in=joined_ids)).distinct()
        meetings = meetings.order_by('-created_at')[:limit]
        return Response(MeetingSerializer(meetings, many=True, context={'request': request}).data)


class MeetingDetailView(APIView):
    """GET /api/meetings/<meeting_id>/"""

    def get(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        is_member = (
            request.user == meeting.host
            or meeting.participants.filter(user=request.user, was_removed=False).exists()
        )
        if meeting.is_private and not is_member:
            return Response(
                {'detail': 'This meeting is private. A valid invitation is required.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(_detail(meeting, request))


class MeetingJoinView(APIView):
    """POST /api/meetings/<meeting_id>/join/"""

    def post(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        serializer = JoinMeetingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = serializer.validated_data['invitation_token']

        if meeting.status == Meeting.Status.ENDED:
            return Response({'detail': 'This meeting has already ended.'},
                            status=status.HTTP_400_BAD_REQUEST)

        participant = MeetingParticipant.objects.filter(
            meeting=meeting, user=request.user
        ).first()
        if participant and participant.was_removed:
            return Response({'detail': 'You were removed from this meeting by the host.'},
                            status=status.HTTP_403_FORBIDDEN)

        if meeting.is_private:
            invited = participant is not None or request.user == meeting.host
            if not invited and token:
                invited = MeetingInvitation.find_valid(meeting, token) is not None
            if not invited:
                return Response(
                    {'detail': 'This meeting is private. A valid invitation link is required.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        if participant:
            participant.is_active = True
            participant.left_at = None
            participant.save(update_fields=['is_active', 'left_at'])
        else:
            participant = MeetingParticipant.objects.create(meeting=meeting, user=request.user)

        meeting.start_if_needed()

        others = meeting.participants.filter(is_active=True).exclude(user=request.user)
        data = {
            'meeting': _detail(meeting, request),
            'me': {
                'participant_id': participant.id,
                'is_host': request.user == meeting.host,
            },
            'participants': MeetingParticipantSerializer(
                others.select_related('user'), many=True, context={'request': request},
            ).data,
        }
        return Response(data)


class MeetingLeaveView(APIView):
    """POST /api/meetings/<meeting_id>/leave/"""

    def post(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        participant = MeetingParticipant.objects.filter(
            meeting=meeting, user=request.user
        ).first()
        if participant and participant.is_active:
            participant.is_active = False
            participant.left_at = timezone.now()
            participant.save(update_fields=['is_active', 'left_at'])
            broadcast_event(meeting_id, {
                'kind': 'participant_left',
                'participant_id': participant.id,
                'user_id': request.user.id,
                'name': request.user.display_name,
            }, suffixes=('participants', 'signal'))
        return Response({'detail': 'You left the meeting.'})


class MeetingEndView(APIView):
    """POST /api/meetings/<meeting_id>/end/ -- host only."""

    def post(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if meeting.host != request.user:
            return Response({'detail': 'Only the host can end the meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        if meeting.status == Meeting.Status.ENDED:
            return Response({'detail': 'Meeting already ended.'})

        meeting.status = Meeting.Status.ENDED
        meeting.ended_at = timezone.now()
        meeting.save(update_fields=['status', 'ended_at'])
        active = meeting.participants.filter(is_active=True)
        for participant in active:
            participant.is_active = False
            participant.left_at = meeting.ended_at
        MeetingParticipant.objects.bulk_update(active, ['is_active', 'left_at'])

        broadcast_event(meeting_id, {
            'kind': 'meeting_ended',
            'meeting_id': meeting_id,
            'ended_at': meeting.ended_at.isoformat(),
        })
        for participant in active.exclude(user=meeting.host):
            Notification.objects.create(
                recipient=participant.user,
                meeting=meeting,
                type=Notification.Type.MEETING_ENDED,
                title='Meeting ended',
                message=f'{request.user.display_name} ended "{meeting.title}".',
            )
        return Response(_detail(meeting, request))


class ICEConfigView(APIView):
    """GET /api/config/ice/ -- STUN/TURN servers configured via env vars."""

    def get(self, request):
        return Response({'ice_servers': settings.ICE_SERVERS})


class MeetingHistoryView(APIView):
    """GET /api/meetings/history/ -- meetings the user hosted or joined."""

    def get(self, request):
        scope = request.query_params.get('scope', 'all')
        hosted = Meeting.objects.filter(host=request.user)
        if scope == 'hosted':
            meetings = hosted
        elif scope == 'joined':
            joined_ids = MeetingParticipant.objects.filter(
                user=request.user, was_removed=False
            ).values_list('meeting_id', flat=True)
            meetings = Meeting.objects.filter(id__in=joined_ids).exclude(host=request.user)
        else:
            joined_ids = MeetingParticipant.objects.filter(
                user=request.user, was_removed=False
            ).values_list('meeting_id', flat=True)
            meetings = hosted | Meeting.objects.filter(id__in=joined_ids)
        meetings = meetings.distinct().order_by('-created_at')[:200]
        return Response(
            HistoryMeetingSerializer(meetings, many=True, context={'request': request}).data
        )
