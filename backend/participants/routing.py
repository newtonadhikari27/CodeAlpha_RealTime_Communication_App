from django.urls import re_path

from .consumers import ParticipantsConsumer

websocket_urlpatterns = [
    re_path(r'ws/meeting/(?P<meeting_id>[\w-]+)/participants/',
            ParticipantsConsumer.as_asgi()),
]
