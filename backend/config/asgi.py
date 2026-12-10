"""
ASGI entrypoint. Serves HTTP (Django) and WebSocket (Django Channels).

Run with Daphne in production:
    daphne -b 0.0.0.0 -p 8000 config.asgi:application
(`python manage.py runserver` also works because the daphne app is installed.)
"""
import os

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

from django.core.asgi import get_asgi_application  # noqa: E402

django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from channels.security.websocket import AllowedHostsOriginValidator  # noqa: E402

import chat.routing  # noqa: E402
import participants.routing  # noqa: E402
import signaling.routing  # noqa: E402
import whiteboard.routing  # noqa: E402

websocket_urlpatterns = (
    signaling.routing.websocket_urlpatterns
    + chat.routing.websocket_urlpatterns
    + whiteboard.routing.websocket_urlpatterns
    + participants.routing.websocket_urlpatterns
)

application = ProtocolTypeRouter({
    'http': django_asgi_app,
    'websocket': AllowedHostsOriginValidator(
        URLRouter(websocket_urlpatterns)
    ),
})
