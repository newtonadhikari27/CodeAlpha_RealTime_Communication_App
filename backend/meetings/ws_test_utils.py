"""Shared helpers for WebSocket (Django Channels) tests."""
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application

# Real browsers always send an Origin header; the test client sends one that
# matches ALLOWED_HOSTS so the AllowedHostsOriginValidator lets it through.
TEST_HEADERS = [(b'origin', b'http://testserver')]


def make_ws(kind, meeting_id, token=None):
    """Build a WebSocket communicator for the full ASGI application."""
    query = f'?token={token}' if token else ''
    return WebsocketCommunicator(
        application,
        f'/ws/meeting/{meeting_id}/{kind}/{query}',
        headers=TEST_HEADERS,
    )


def token_for(user):
    return str(AccessToken.for_user(user))
