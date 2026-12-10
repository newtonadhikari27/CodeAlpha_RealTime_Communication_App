from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from meetings.models import Meeting

from .models import ChatMessage
from .serializers import ChatMessageSerializer


class MessageListView(APIView):
    """GET /api/meetings/<meeting_id>/messages/?limit=100"""

    def get(self, request, meeting_id):
        meeting = get_object_or_404(Meeting, meeting_id=meeting_id)
        is_member = (
            request.user == meeting.host
            or meeting.participants.filter(user=request.user, was_removed=False).exists()
        )
        if not is_member:
            return Response({'detail': 'You are not a member of this meeting.'},
                            status=403)
        try:
            limit = max(1, min(int(request.query_params.get('limit', 100)), 500))
        except ValueError:
            limit = 100
        qs = meeting.messages.select_related('sender')[:limit]
        data = ChatMessageSerializer(list(reversed(qs)), many=True, context={'request': request}).data
        return Response({'count': meeting.messages.count(), 'messages': data})
