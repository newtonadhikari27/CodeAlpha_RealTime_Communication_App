from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """
    Custom user model extending Django's built-in user with a unique email,
    a profile picture and a created_at timestamp.
    """
    email = models.EmailField('email address', unique=True)
    profile_picture = models.ImageField(
        'profile picture',
        upload_to='profile_pictures/%Y/%m/',
        blank=True,
        null=True,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    REQUIRED_FIELDS = ['email']

    class Meta:
        ordering = ['username']
        verbose_name = 'user'
        verbose_name_plural = 'users'

    def __str__(self):
        return self.username

    @property
    def display_name(self):
        full = self.get_full_name()
        return full or self.username

    @property
    def avatar_url(self):
        if self.profile_picture:
            return self.profile_picture.url
        return None
