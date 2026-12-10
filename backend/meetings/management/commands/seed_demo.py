"""
Seed sample users and a demo meeting for testing and evaluation.

Usage:
    python manage.py seed_demo
"""
from django.core.management.base import BaseCommand

from accounts.models import User
from meetings.models import Meeting, MeetingInvitation
from participants.models import MeetingParticipant

DEMO_PASSWORD = 'Demo@1234'
DEMO_USERS = [
    {'username': 'host', 'email': 'host@connecthub.dev', 'first_name': 'Dana', 'last_name': 'Host'},
    {'username': 'alice', 'email': 'alice@connecthub.dev', 'first_name': 'Alice', 'last_name': 'Kumar'},
    {'username': 'bob', 'email': 'bob@connecthub.dev', 'first_name': 'Bob', 'last_name': 'Mehta'},
    {'username': 'carol', 'email': 'carol@connecthub.dev', 'first_name': 'Carol', 'last_name': 'Nair'},
]


class Command(BaseCommand):
    help = 'Create sample users and a demo meeting for local testing.'

    def handle(self, *args, **options):
        created_users = []
        for spec in DEMO_USERS:
            user, created = User.objects.get_or_create(
                username=spec['username'],
                defaults={
                    'email': spec['email'],
                    'first_name': spec['first_name'],
                    'last_name': spec['last_name'],
                },
            )
            if created:
                user.set_password(DEMO_PASSWORD)
                user.save()
            user.email = user.email or spec['email']
            user.save(update_fields=['email'])
            created_users.append((user, created))

        host = User.objects.get(username='host')
        meeting = Meeting.objects.filter(host=host, title='ConnectHub Demo Standup').first()
        if meeting is None:
            meeting = Meeting.objects.create(
                host=host,
                title='ConnectHub Demo Standup',
                description='Sample meeting created by the seed_demo command.',
                is_private=False,
            )
            MeetingInvitation.create_for_meeting(meeting, invited_by=host)
        MeetingParticipant.objects.get_or_create(meeting=meeting, user=host)

        self.stdout.write(self.style.SUCCESS('Demo data ready.'))
        self.stdout.write('')
        self.stdout.write('Users (password: %s):' % DEMO_PASSWORD)
        for user, created in created_users:
            flag = 'created' if created else 'already exists'
            self.stdout.write(f'  - {user.username:<8} ({user.email})  [{flag}]')
        self.stdout.write('')
        self.stdout.write(f'Demo meeting: "{meeting.title}"  meeting_id={meeting.meeting_id}')
        self.stdout.write(
            f'Join link: http://127.0.0.1:8000/meeting.html?m={meeting.meeting_id}'
        )
