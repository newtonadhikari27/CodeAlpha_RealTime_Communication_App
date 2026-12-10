"""
Shared helpers used by REST views and WebSocket consumers across apps:
channel group naming, event broadcasting and WebSocket JWT authentication.
"""
import logging
from urllib.parse import parse_qs

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import close_old_connections
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken

from django.contrib.auth import get_user_model

from .models import Meeting

logger = logging.getLogger(__name__)

User = get_user_model()

# Channel-layer group suffixes, one per WebSocket endpoint kind.
SUFFIXES = ('signal', 'chat', 'whiteboard', 'participants')


def group_name(meeting_id, suffix):
    return f'meet_{meeting_id}_{suffix}'


def broadcast_event(meeting_id, payload, suffixes=SUFFIXES):
    """
    Send {"type": "relay.event", "event": payload} to every WebSocket group
    of the meeting. Safe to call from synchronous Django views.
    """
    layer = get_channel_layer()
    if layer is None:
        return
    message = {'type': 'relay.event', 'event': payload}
    for suffix in suffixes:
        try:
            async_to_sync(layer.group_send)(group_name(meeting_id, suffix), message)
        except RuntimeError:
            logger.warning('Event loop unavailable while broadcasting to %s', suffix)


# ---------------------------------------------------------------------------
# WebSocket authentication / membership helpers (async, for consumers)
# ---------------------------------------------------------------------------

def _authenticate_token(token):
    close_old_connections()
    try:
        access = AccessToken(token)
        user_id = access.get('user_id')
        return User.objects.filter(id=user_id, is_active=True).first()
    except (TokenError, KeyError, ValueError):
        return None


def _get_meeting(meeting_id):
    close_old_connections()
    return (
        Meeting.objects.select_related('host')
        .filter(meeting_id=meeting_id).first()
    )


def _is_member(user_id, meeting_id):
    close_old_connections()
    from participants.models import MeetingParticipant  # local import (circular)
    return MeetingParticipant.objects.filter(
        meeting__meeting_id=meeting_id, user_id=user_id, was_removed=False,
    ).exists()


def extract_token(scope):
    """Read the JWT from the WS query string: ws/.../?token=<access>."""
    query = parse_qs(scope.get('query_string', b'').decode('utf-8'))
    values = query.get('token')
    return values[0] if values else None


async def get_user_from_token(raw_token):
    from channels.db import database_sync_to_async
    if not raw_token:
        return None
    return await database_sync_to_async(_authenticate_token)(raw_token)


async def get_meeting(meeting_id):
    from channels.db import database_sync_to_async
    return await database_sync_to_async(_get_meeting)(meeting_id)


async def is_meeting_member(user_id, meeting_id):
    from channels.db import database_sync_to_async
    return await database_sync_to_async(_is_member)(user_id, meeting_id)
