"""
URL configuration for ConnectHub.

- /api/...        REST API (JWT protected unless stated otherwise)
- /admin/         Django admin panel
- /media/...      uploaded media (dev; served by Nginx/S3 in production)
- /, /xxx.html    static frontend pages served from ../frontend
- /css/, /js/, /assets/   frontend static assets
"""
from django.conf import settings
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.static import serve

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/', include('meetings.urls')),
    path('api/', include('participants.urls')),
    path('api/', include('chat.urls')),
    path('api/', include('file_sharing.urls')),
    path('api/', include('whiteboard.urls')),
    path('api/', include('notifications.urls')),
]

# Uploaded media files (local development). Use Nginx or cloud storage in production.
re_path(r'^media/(?P<path>.*)$', serve, {'document_root': settings.MEDIA_ROOT}),

# Static frontend pages (vanilla HTML/CSS/JS).
FRONTEND_DIR = settings.FRONTEND_DIR
urlpatterns += [
    path('', serve, {'document_root': FRONTEND_DIR, 'path': 'index.html'}),
    re_path(
        r'^(?P<path>(?:index|login|register|dashboard|meeting|meeting-history|profile)\.html)$',
        serve, {'document_root': FRONTEND_DIR},
    ),
    re_path(r'^(?P<path>(?:css|js|assets)/.*)$', serve, {'document_root': FRONTEND_DIR}),
]
