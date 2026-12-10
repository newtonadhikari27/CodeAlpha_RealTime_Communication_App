from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from meetings.models import Meeting

User = get_user_model()


class FileSharingTests(APITestCase):
    def setUp(self):
        self.host = User.objects.create_user(
            username='host', email='host@x.dev', password='Str0ng-Passw0rd!')
        self.guest = User.objects.create_user(
            username='guest', email='guest@x.dev', password='Str0ng-Passw0rd!')
        self.outsider = User.objects.create_user(
            username='out', email='out@x.dev', password='Str0ng-Passw0rd!')
        self.meeting = Meeting.objects.create(host=self.host, title='File meeting')
        self.meeting_id = self.meeting.meeting_id

    def _token(self, username):
        return self.client.post(
            '/api/auth/login/', {'username': username, 'password': 'Str0ng-Passw0rd!'},
            format='json').json()['access']

    def _upload(self, token, name='notes.txt', content=b'hello connecthub'):
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        return self.client.post(
            f'/api/meetings/{self.meeting_id}/files/upload/',
            {'file': SimpleUploadedFile(name, content, content_type='text/plain')},
            format='multipart')

    def test_member_upload_and_list(self):
        response = self._upload(self._token('host'))
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data['file_name'], 'notes.txt')
        self.assertEqual(data['file_size'], len(b'hello connecthub'))
        self.assertIn('download_url', data)

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self._token("guest")}')
        self.client.post(f'/api/meetings/{self.meeting_id}/join/')  # guest must join first
        listing = self.client.get(f'/api/meetings/{self.meeting_id}/files/')
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.json()), 1)

    def test_blocked_extension_rejected(self):
        response = self._upload(self._token('host'), name='virus.exe')
        self.assertEqual(response.status_code, 400)

    def test_oversize_file_rejected(self):
        from django.conf import settings
        from django.core.files.uploadedfile import SimpleUploadedFile
        big = SimpleUploadedFile('big.bin', b'0' * (settings.FILE_MAX_MB * 1024 * 1024 + 10))
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self._token("host")}')
        response = self.client.post(
            f'/api/meetings/{self.meeting_id}/files/upload/', {'file': big}, format='multipart')
        self.assertEqual(response.status_code, 400)

    def test_non_member_cannot_upload(self):
        response = self._upload(self._token('out'))
        self.assertEqual(response.status_code, 403)

    def test_download_with_signed_token(self):
        data = self._upload(self._token('host')).json()
        url = data['download_url']
        download = self.client.get(url)
        self.assertEqual(download.status_code, 200)
        self.assertEqual(b''.join(download.streaming_content), b'hello connecthub')
        self.assertIn('attachment', download['Content-Disposition'])

    def test_download_without_token_forbidden(self):
        self._upload(self._token('host'))
        response = self.client.get(f'/api/files/1/download/')
        self.assertEqual(response.status_code, 403)

    def test_tampered_download_token_forbidden(self):
        data = self._upload(self._token('host')).json()
        bad_url = data['download_url'][:-6] + 'xxxxx'
        response = self.client.get(bad_url)
        self.assertEqual(response.status_code, 403)
