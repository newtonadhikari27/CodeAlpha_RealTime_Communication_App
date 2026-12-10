from django.test import TestCase

from accounts.models import User


class AuthFlowTests(TestCase):
    def _register_payload(self, **overrides):
        payload = {
            'username': 'newuser',
            'email': 'newuser@example.com',
            'password': 'Str0ng-Passw0rd!',
        }
        payload.update(overrides)
        return payload

    def test_register_creates_user_and_returns_tokens(self):
        response = self.client.post('/api/auth/register/', self._register_payload(),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertIn('access', data)
        self.assertIn('refresh', data)
        self.assertEqual(data['user']['username'], 'newuser')
        self.assertTrue(User.objects.filter(username='newuser').exists())
        user = User.objects.get(username='newuser')
        self.assertNotEqual(user.password, 'Str0ng-Passw0rd!')  # hashed

    def test_register_rejects_duplicate_email(self):
        self.client.post('/api/auth/register/', self._register_payload(),
                         content_type='application/json')
        response = self.client.post(
            '/api/auth/register/',
            self._register_payload(username='other', email='NEWUSER@example.com'),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 400)

    def test_register_rejects_weak_password(self):
        response = self.client.post('/api/auth/register/',
                                    self._register_payload(password='12345678'),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 400)

    def test_login_with_username_and_email(self):
        self.client.post('/api/auth/register/', self._register_payload(),
                         content_type='application/json')
        by_name = self.client.post('/api/auth/login/',
                                   {'username': 'newuser', 'password': 'Str0ng-Passw0rd!'},
                                   content_type='application/json')
        by_email = self.client.post('/api/auth/login/',
                                    {'username': 'newuser@example.com', 'password': 'Str0ng-Passw0rd!'},
                                    content_type='application/json')
        self.assertEqual(by_name.status_code, 200)
        self.assertEqual(by_email.status_code, 200)
        bad = self.client.post('/api/auth/login/',
                               {'username': 'newuser', 'password': 'wrong'},
                               content_type='application/json')
        self.assertEqual(bad.status_code, 400)

    def test_profile_requires_authentication(self):
        response = self.client.get('/api/auth/profile/')
        self.assertIn(response.status_code, (401, 403))

    def test_profile_get_and_patch(self):
        self.client.post('/api/auth/register/', self._register_payload(),
                         content_type='application/json')
        token = self.client.post('/api/auth/login/',
                                 {'username': 'newuser', 'password': 'Str0ng-Passw0rd!'},
                                 content_type='application/json').json()['access']
        headers = {'HTTP_AUTHORIZATION': f'Bearer {token}'}
        profile = self.client.get('/api/auth/profile/', **headers)
        self.assertEqual(profile.status_code, 200)
        self.assertIn('stats', profile.json())
        patched = self.client.patch('/api/auth/profile/',
                                    {'first_name': 'New', 'last_name': 'User'},
                                    content_type='application/json', **headers)
        self.assertEqual(patched.status_code, 200)
        self.assertEqual(patched.json()['display_name'], 'New User')

    def test_change_password(self):
        self.client.post('/api/auth/register/', self._register_payload(),
                         content_type='application/json')
        token = self.client.post('/api/auth/login/',
                                 {'username': 'newuser', 'password': 'Str0ng-Passw0rd!'},
                                 content_type='application/json').json()['access']
        headers = {'HTTP_AUTHORIZATION': f'Bearer {token}'}
        response = self.client.post('/api/auth/password/change/',
                                    {'old_password': 'Str0ng-Passw0rd!',
                                     'new_password': 'N3w-Secret-Pass!'},
                                    content_type='application/json', **headers)
        self.assertEqual(response.status_code, 200)
        relogin = self.client.post('/api/auth/login/',
                                   {'username': 'newuser', 'password': 'N3w-Secret-Pass!'},
                                   content_type='application/json')
        self.assertEqual(relogin.status_code, 200)
