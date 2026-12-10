from django.contrib.auth import get_user_model
from django.test import TransactionTestCase

from meetings.models import Meeting
from meetings.ws_test_utils import make_ws, token_for

User = get_user_model()


async def wait_for(communicator, kind, exclude_peer_ids=(), timeout=3):
    """Read events until one of the requested kind arrives, skipping
    self-events (every peer also receives its own join/leave broadcasts)."""
    while True:
        message = await communicator.receive_json_from(timeout=timeout)
        if message.get('kind') != kind:
            continue
        self_peer = message.get('peer_id') or message.get('peer', {}).get('peer_id')
        if self_peer in exclude_peer_ids:
            continue
        return message


class SignalingConsumerTests(TransactionTestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.stranger = User.objects.create_user(
            username='stranger', email='s@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='Signal meeting')
        self.meeting_id = self.meeting.meeting_id
        self._make_participant(self.host)
        self._make_participant(self.guest)

    def _make_participant(self, user):
        from participants.models import MeetingParticipant
        MeetingParticipant.objects.get_or_create(meeting=self.meeting, user=user)

    async def _connect(self, kind, user, token='__default__'):
        if token == '__default__':
            token = token_for(user)
        communicator = make_ws(kind, self.meeting_id, token)
        connected, _ = await communicator.connect()
        return connected, communicator

    async def test_missing_token_rejected(self):
        connected, communicator = await self._connect('signal', self.guest, token=None)
        self.assertFalse(connected)

    async def test_invalid_token_rejected(self):
        connected, communicator = await self._connect('signal', self.guest, token='garbage')
        self.assertFalse(connected)

    async def test_non_member_rejected(self):
        connected, communicator = await self._connect('signal', self.stranger)
        self.assertFalse(connected)

    async def test_ready_and_peer_discovery_and_relay(self):
        # Host connects first: ready with an empty peer list.
        connected, host_ws = await self._connect('signal', self.host)
        self.assertTrue(connected)
        ready = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(ready['kind'], 'ready')
        self.assertEqual(ready['peers'], [])
        self.assertTrue(ready['ice_servers'])
        host_peer_id = ready['peer_id']

        # Guest connects: gets the host as an existing peer.
        connected, guest_ws = await self._connect('signal', self.guest)
        self.assertTrue(connected)
        guest_ready = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(guest_ready['kind'], 'ready')
        self.assertEqual([p['peer_id'] for p in guest_ready['peers']], [host_peer_id])
        guest_peer_id = guest_ready['peer_id']

        # Host is informed about the new peer. (Peers also receive their own
        # join broadcast; clients ignore events for their own peer_id.)
        joined = await wait_for(host_ws, 'peer_joined', exclude_peer_ids=(host_peer_id,))
        self.assertEqual(joined['peer']['peer_id'], guest_peer_id)
        self.assertEqual(joined['peer']['name'], 'guest')

        # SDP offer relay from guest to host only.
        await guest_ws.send_json_to({'type': 'sdp', 'to': host_peer_id,
                                  'sdp': {'type': 'offer', 'sdp': 'v=0 fake'}})
        sdp = await wait_for(host_ws, 'sdp')
        self.assertEqual(sdp['from'], guest_peer_id)
        self.assertEqual(sdp['sdp']['type'], 'offer')

        # ICE candidate relay from host to guest.
        await host_ws.send_json_to({'type': 'ice', 'to': guest_peer_id,
                                 'candidate': {'candidate': 'candidate:1', 'sdpMid': '0'}})
        ice = await wait_for(guest_ws, 'ice', exclude_peer_ids=(guest_peer_id,))
        self.assertEqual(ice['candidate']['candidate'], 'candidate:1')

        # Invalid payload -> explicit error event.
        await guest_ws.send_json_to({'type': 'sdp', 'to': host_peer_id, 'sdp': {'type': 'bogus'}})
        error = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(error['kind'], 'error')

        # Peer left broadcast on disconnect (skip the host's own leave event).
        await guest_ws.disconnect()
        left = await wait_for(host_ws, 'peer_left', exclude_peer_ids=(host_peer_id,))
        self.assertEqual(left['peer_id'], guest_peer_id)
        await host_ws.disconnect()
