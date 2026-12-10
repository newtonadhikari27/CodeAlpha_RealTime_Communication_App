from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    meeting_id = serializers.CharField(source='meeting.meeting_id', read_only=True, default=None)

    class Meta:
        model = Notification
        fields = ['id', 'type', 'title', 'message', 'is_read', 'created_at', 'meeting_id']


class NotificationListView(APIView):
    """GET /api/notifications/?unread=1"""

    def get(self, request):
        qs = request.user.notifications.all()[:50]
        if request.query_params.get('unread') in ('1', 'true'):
            qs = request.user.notifications.filter(is_read=False)[:50]
        unread = request.user.notifications.filter(is_read=False).count()
        return Response({
            'unread': unread,
            'notifications': NotificationSerializer(qs, many=True).data,
        })


class NotificationReadView(APIView):
    """POST /api/notifications/<id>/read/"""

    def post(self, request, pk):
        notification = get_object_or_404(Notification, id=pk, recipient=request.user)
        notification.is_read = True
        notification.save(update_fields=['is_read'])
        return Response({'detail': 'Notification marked as read.'})


class NotificationReadAllView(APIView):
    """POST /api/notifications/read-all/"""

    def post(self, request):
        updated = request.user.notifications.filter(is_read=False).update(is_read=True)
        return Response({'detail': f'{updated} notifications marked as read.'})
