from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from meetings.models import Meeting

User = get_user_model()


class WhiteboardAPITests(APITestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='Board meeting')
        self.meeting_id = self.meeting.meeting_id
        self.token = self.client.post(
            '/api/auth/login/', {'username': 'host', 'password': 'Str0ng-Passw0rd!'},
            format='json').json()['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.token}')

    def test_get_returns_empty_state(self):
        response = self.client.get(f'/api/meetings/{self.meeting_id}/whiteboard/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['strokes'], [])

    def test_put_replaces_canvas_data(self):
        stroke = {'tool': 'pen', 'color': '#ff0000', 'size': 4,
                  'points': [[0.1, 0.2], [0.3, 0.4]]}
        response = self.client.put(
            f'/api/meetings/{self.meeting_id}/whiteboard/',
            {'canvas_data': {'strokes': [stroke]}},
            format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['strokes']), 1)
        follow_up = self.client.get(f'/api/meetings/{self.meeting_id}/whiteboard/')
        self.assertEqual(len(follow_up.json()['strokes']), 1)
