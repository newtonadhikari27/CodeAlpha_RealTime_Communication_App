from django.urls import re_path

from .consumers import WhiteboardConsumer

websocket_urlpatterns = [
    re_path(r'ws/meeting/(?P<meeting_id>[\w-]+)/whiteboard/', WhiteboardConsumer.as_asgi()),
]
