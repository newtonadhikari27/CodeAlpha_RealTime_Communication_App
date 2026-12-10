from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from meetings.models import Meeting

User = get_user_model()


class ChatTests(APITestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.outsider = User.objects.create_user(
            username='out', email='out@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='Chat meeting')
        self.token = self.client.post(
            '/api/auth/login/', {'username': 'host', 'password': 'Str0ng-Passw0rd!'},
            format='json').json()['access']

    def test_member_can_read_messages(self):
        from chat.models import ChatMessage
        ChatMessage.objects.create(meeting=self.meeting, sender=self.host, message='hello team')
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.token}')
        response = self.client.get(f'/api/meetings/{self.meeting.meeting_id}/messages/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['count'], 1)
        self.assertEqual(data['messages'][0]['message'], 'hello team')
        self.assertEqual(data['messages'][0]['sender']['username'], 'host')

    def test_non_member_forbidden(self):
        token = self.client.post(
            '/api/auth/login/', {'username': 'out', 'password': 'Str0ng-Passw0rd!'},
            format='json').json()['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        response = self.client.get(f'/api/meetings/{self.meeting.meeting_id}/messages/')
        self.assertEqual(response.status_code, 403)
