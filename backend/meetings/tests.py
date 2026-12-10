from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from meetings.models import Meeting, MeetingInvitation

User = get_user_model()


class MeetingAPITests(APITestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.token = self._login('host')
        self.guest_token = self._login('guest')

    def _login(self, username):
        response = self.client.post(
            '/api/auth/login/', {'username': username, 'password': 'Str0ng-Passw0rd!'},
            format='json')
        return response.json()['access']

    def _auth(self, token):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')

    def _create_meeting(self, token, **kwargs):
        self._auth(token)
        payload = {'title': 'Standup', 'description': 'daily', 'is_private': False}
        payload.update(kwargs)
        response = self.client.post('/api/meetings/create/', payload,
                                    format='json')
        return response

    def test_create_meeting_generates_unique_id_and_invitation(self):
        response = self._create_meeting(self.token)
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertRegex(data['meeting_id'], r'^\w{3}-\w{4}-\w{3}$')
        self.assertEqual(data['status'], 'scheduled')
        self.assertEqual(data['host']['username'], 'host')
        self.assertTrue(data['invitation_token'])
        self.assertEqual(Meeting.objects.count(), 1)

    def test_join_public_meeting_and_participant_record(self):
        meeting_id = self._create_meeting(self.token).json()['meeting_id']
        self._auth(self.guest_token)
        response = self.client.post(f'/api/meetings/{meeting_id}/join/')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['me']['is_host'], False)
        self.assertEqual(data['meeting']['status'], 'live')  # started on first join
        from participants.models import MeetingParticipant
        self.assertEqual(MeetingParticipant.objects.filter(
            meeting__meeting_id=meeting_id, user=self.guest, is_active=True).count(), 1)

    def test_private_meeting_requires_invitation_token(self):
        meeting = self._create_meeting(self.token, is_private=True).json()
        meeting_id = meeting['meeting_id']
        self._auth(self.guest_token)
        denied = self.client.post(f'/api/meetings/{meeting_id}/join/')
        self.assertEqual(denied.status_code, 403)
        allowed = self.client.post(
            f'/api/meetings/{meeting_id}/join/',
            {'invitation_token': meeting['invitation_token']},
            format='json')
        self.assertEqual(allowed.status_code, 200)

    def test_leave_and_end(self):
        meeting_id = self._create_meeting(self.token).json()['meeting_id']
        self._auth(self.guest_token)
        self.client.post(f'/api/meetings/{meeting_id}/join/')
        left = self.client.post(f'/api/meetings/{meeting_id}/leave/')
        self.assertEqual(left.status_code, 200)
        self._auth(self.guest_token)
        forbidden = self.client.post(f'/api/meetings/{meeting_id}/end/')
        self.assertEqual(forbidden.status_code, 403)
        self._auth(self.token)
        ended = self.client.post(f'/api/meetings/{meeting_id}/end/')
        self.assertEqual(ended.status_code, 200)
        self.assertEqual(ended.json()['status'], 'ended')
        rejoin = self.client.post(f'/api/meetings/{meeting_id}/join/',
                                  format='json')
        self.assertEqual(rejoin.status_code, 400)

    def test_history_and_meeting_list(self):
        self._create_meeting(self.token)
        self._auth(self.guest_token)
        self.assertEqual(self.client.get('/api/meetings/').status_code, 200)
        self._auth(self.token)
        history = self.client.get('/api/meetings/history/')
        self.assertEqual(history.status_code, 200)
        self.assertEqual(len(history.json()), 1)
        self.assertEqual(history.json()[0]['role'], 'host')

    def test_remove_participant_host_only_and_removed_cannot_rejoin(self):
        meeting = self._create_meeting(self.token).json()
        meeting_id = meeting['meeting_id']
        self._auth(self.guest_token)
        self.client.post(f'/api/meetings/{meeting_id}/join/')
        from participants.models import MeetingParticipant
        participant = MeetingParticipant.objects.get(
            meeting__meeting_id=meeting_id, user=self.guest)
        # guest cannot remove
        self._auth(self.guest_token)
        denied = self.client.delete(
            f'/api/meetings/{meeting_id}/participants/{participant.id}/')
        self.assertEqual(denied.status_code, 403)
        # host removes the guest
        self._auth(self.token)
        removed = self.client.delete(
            f'/api/meetings/{meeting_id}/participants/{participant.id}/')
        self.assertEqual(removed.status_code, 200)
        # removed guest cannot rejoin
        self._auth(self.guest_token)
        rejoin = self.client.post(f'/api/meetings/{meeting_id}/join/')
        self.assertEqual(rejoin.status_code, 403)
