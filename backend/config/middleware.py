"""
Development helper: disable HTTP caching for the static frontend pages and
assets while DEBUG is on, so code edits are picked up on a simple reload.
In production (DEBUG=False) real caching headers from Nginx/CDN apply.
"""
from django.conf import settings

NO_CACHE_SUFFIXES = ('.html',)
NO_CACHE_PREFIXES = ('/css/', '/js/', '/assets/')


class NoCacheDevAssetsMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if settings.DEBUG:
            path = request.path
            if path.endswith(NO_CACHE_SUFFIXES) or any(path.startswith(p) for p in NO_CACHE_PREFIXES):
                response['Cache-Control'] = 'no-cache, must-revalidate'
        return response
