from django.contrib.auth import get_user_model
from django.test import TransactionTestCase

from meetings.models import Meeting
from meetings.ws_test_utils import make_ws, token_for

User = get_user_model()


class ParticipantsConsumerTests(TransactionTestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='Presence meeting')
        self._make_participant(self.host)
        self._make_participant(self.guest)


    def _make_participant(self, user):
        from participants.models import MeetingParticipant
        MeetingParticipant.objects.get_or_create(meeting=self.meeting, user=user)

    async def _connect(self, user):
        communicator = make_ws('participants', self.meeting.meeting_id, token_for(user))
        connected, _ = await communicator.connect()
        return connected, communicator

    async def test_presence_list_and_join_broadcast(self):
        connected, host_ws = await self._connect(self.host)
        self.assertTrue(connected)
        host_list = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(host_list['kind'], 'participants_list')
        self.assertTrue(host_list['me']['is_host'])

        connected, guest_ws = await self._connect(self.guest)
        self.assertTrue(connected)
        guest_list = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(guest_list['kind'], 'participants_list')
        self.assertEqual(len(guest_list['participants']), 2)

        joined = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(joined['kind'], 'participant_joined')
        self.assertEqual(joined['name'], 'guest')

        # Media state update flows to everyone.
        await guest_ws.send_json_to({'type': 'media_state', 'audio': False, 'video': True, 'screen': False})
        host_update = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(host_update['kind'], 'participant_update')
        self.assertFalse(host_update['audio_on'])

        # Disconnect announces participant_left and marks the row inactive.
        await guest_ws.disconnect()
        left = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(left['kind'], 'participant_left')
        from participants.models import MeetingParticipant
        row = MeetingParticipant.objects.get(meeting=self.meeting, user=self.guest)
        self.assertFalse(row.is_active)
        self.assertIsNotNone(row.left_at)
        await host_ws.disconnect()

    async def test_removal_event_reaches_clients(self):
        from meetings.ws import broadcast_event
        connected, host_ws = await self._connect(self.host)
        await host_ws.receive_json_from(timeout=3)
        connected, guest_ws = await self._connect(self.guest)
        await guest_ws.receive_json_from(timeout=3)
        await host_ws.receive_json_from(timeout=3)

        broadcast_event(self.meeting.meeting_id, {
            'kind': 'participant_removed', 'user_id': self.guest.id, 'name': 'guest',
        })
        host_event = await host_ws.receive_json_from(timeout=3)
        guest_event = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(host_event['kind'], 'participant_removed')
        self.assertEqual(guest_event['kind'], 'participant_removed')
        await host_ws.disconnect()
        await guest_ws.disconnect()
