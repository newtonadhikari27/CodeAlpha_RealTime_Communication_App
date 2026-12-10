from django.contrib.auth import get_user_model
from django.test import TransactionTestCase

from meetings.models import Meeting
from meetings.ws_test_utils import make_ws, token_for

User = get_user_model()


class WhiteboardConsumerTests(TransactionTestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='Board meeting')
        self._make_participant(self.host)
        self._make_participant(self.guest)


    def _make_participant(self, user):
        from participants.models import MeetingParticipant
        MeetingParticipant.objects.get_or_create(meeting=self.meeting, user=user)

    async def _connect(self, user):
        communicator = make_ws('whiteboard', self.meeting.meeting_id, token_for(user))
        connected, _ = await communicator.connect()
        return connected, communicator

    async def test_state_sync_and_persistence(self):
        connected, host_ws = await self._connect(self.host)
        self.assertTrue(connected)
        state = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(state['kind'], 'wb_state')
        self.assertEqual(state['strokes'], [])

        connected, guest_ws = await self._connect(self.guest)
        await guest_ws.receive_json_from(timeout=3)

        stroke = {'tool': 'pen', 'color': '#3366ff', 'size': 4,
                  'points': [[0.1, 0.1], [0.4, 0.4], [0.7, 0.2]], 'id': 's1'}
        await guest_ws.send_json_to({'type': 'stroke', 'stroke': stroke})

        host_event = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(host_event['kind'], 'stroke')
        self.assertEqual(host_event['stroke']['points'][-1], [0.7, 0.2])
        guest_event = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(guest_event['kind'], 'stroke')

        # Progress events broadcast but never persisted.
        await guest_ws.send_json_to({'type': 'progress', 'stroke': {**stroke, 'id': 's2'}})
        progress = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(progress['kind'], 'progress')

        # A newly connecting client receives the persisted stroke list.
        from whiteboard.models import Whiteboard
        board = Whiteboard.get_or_create_for(self.meeting)
        self.assertEqual(len(board.strokes), 1)

        # Clear synchronizes and wipes persistence.
        await host_ws.send_json_to({'type': 'clear'})
        cleared_host = await host_ws.receive_json_from(timeout=3)
        cleared_guest = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(cleared_host['kind'], 'clear')
        self.assertEqual(cleared_guest['kind'], 'clear')
        board.refresh_from_db()
        self.assertEqual(board.strokes, [])

        # Invalid stroke rejected.
        await guest_ws.send_json_to({'type': 'stroke', 'stroke': {'tool': 'hacker'}})
        error = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(error['kind'], 'error')

        await host_ws.disconnect()
        await guest_ws.disconnect()
