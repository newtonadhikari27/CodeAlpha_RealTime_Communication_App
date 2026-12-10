from django.contrib.auth import get_user_model
from django.test import TransactionTestCase

from meetings.models import Meeting
from meetings.ws_test_utils import make_ws, token_for

User = get_user_model()


class ChatConsumerTests(TransactionTestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='WS chat meeting')
        self._make_participant(self.host)
        self._make_participant(self.guest)


    def _make_participant(self, user):
        from participants.models import MeetingParticipant
        MeetingParticipant.objects.get_or_create(meeting=self.meeting, user=user)

    async def _connect(self, user):
        communicator = make_ws('chat', self.meeting.meeting_id, token_for(user))
        connected, _ = await communicator.connect()
        return connected, communicator

    async def test_chat_ready_with_history(self):
        from chat.models import ChatMessage
        ChatMessage.objects.create(meeting=self.meeting, sender=self.host, message='earlier message')
        connected, ws = await self._connect(self.host)
        self.assertTrue(connected)
        ready = await ws.receive_json_from(timeout=3)
        self.assertEqual(ready['kind'], 'chat_ready')
        self.assertEqual(ready['history'][0]['message'], 'earlier message')
        await ws.disconnect()

    async def test_message_broadcast_and_persisted(self):
        connected, host_ws = await self._connect(self.host)
        self.assertTrue(connected)
        await host_ws.receive_json_from(timeout=3)  # chat_ready
        connected, guest_ws = await self._connect(self.guest)
        self.assertTrue(connected)
        await guest_ws.receive_json_from(timeout=3)  # chat_ready

        await guest_ws.send_json_to({'type': 'message', 'message': '  hello everyone  '})
        host_msg = await host_ws.receive_json_from(timeout=3)
        guest_msg = await guest_ws.receive_json_from(timeout=3)
        for message in (host_msg, guest_msg):
            self.assertEqual(message['kind'], 'message')
            self.assertEqual(message['message'], 'hello everyone')
            self.assertEqual(message['sender']['name'], 'guest')
            self.assertTrue(message['created_at'])

        from chat.models import ChatMessage
        self.assertEqual(ChatMessage.objects.filter(meeting=self.meeting).count(), 1)

        # Empty message is rejected with an error event.
        await guest_ws.send_json_to({'type': 'message', 'message': '   '})
        error = await guest_ws.receive_json_from(timeout=3)
        self.assertEqual(error['kind'], 'error')
        await host_ws.disconnect()
        await guest_ws.disconnect()

    async def test_typing_broadcast_not_persisted(self):
        connected, host_ws = await self._connect(self.host)
        await host_ws.receive_json_from(timeout=3)
        connected, guest_ws = await self._connect(self.guest)
        await guest_ws.receive_json_from(timeout=3)
        await guest_ws.send_json_to({'type': 'typing'})
        typing = await host_ws.receive_json_from(timeout=3)
        self.assertEqual(typing['kind'], 'typing')
        self.assertEqual(typing['name'], 'guest')
        from chat.models import ChatMessage
        self.assertEqual(ChatMessage.objects.count(), 0)
        await host_ws.disconnect()
        await guest_ws.disconnect()
