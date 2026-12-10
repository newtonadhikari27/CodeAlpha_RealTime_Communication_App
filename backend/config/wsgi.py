"""
WSGI entrypoint (traditional HTTP-only servers).

For real-time features you must serve the application through ASGI
(Daphne/Uvicorn) instead -- see config/asgi.py and README.md.
"""
import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')

application = get_wsgi_application()
