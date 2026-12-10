from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from meetings.models import Meeting
from whiteboard.models import Whiteboard, MAX_STROKES
from whiteboard.validators import clean_stroke


def _is_member(meeting, user):
    return (
        meeting.host == user
        or meeting.participants.filter(user=user, was_removed=False).exists()
    )


class WhiteboardView(APIView):
    """
    GET  /api/meetings/<meeting_id>/whiteboard/  -- full canvas snapshot
    PUT  /api/meetings/<meeting_id>/whiteboard/  -- replace snapshot (bulk import)

    Normal live synchronization happens over the whiteboard WebSocket, which
    appends individual strokes; this REST endpoint exposes the full state and
    a bulk replacement path (useful for exports/imports and tooling).
    """

    def get(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if not _is_member(meeting, request.user):
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        board = Whiteboard.get_or_create_for(meeting)
        return Response({
            'meeting_id': meeting_id,
            'strokes': board.strokes,
            'updated_at': board.updated_at.isoformat(),
        })

    def put(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        if not _is_member(meeting, request.user):
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=status.HTTP_403_FORBIDDEN)
        payload = request.data.get('canvas_data')
        strokes = payload.get('strokes') if isinstance(payload, dict) else None
        if not isinstance(strokes, list):
            return Response({'detail': 'Body must be {"canvas_data": {"strokes": [...]}}.'},
                            status=status.HTTP_400_BAD_REQUEST)
        cleaned = []
        for raw in strokes[:MAX_STROKES]:
            stroke = clean_stroke(raw)
            if stroke:
                cleaned.append(stroke)
        board = Whiteboard.get_or_create_for(meeting)
        board.replace_strokes(cleaned)
        return Response({
            'meeting_id': meeting_id,
            'strokes': board.strokes,
            'updated_at': board.updated_at.isoformat(),
        })
