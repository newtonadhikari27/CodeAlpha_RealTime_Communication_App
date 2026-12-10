from django.core import signing
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner

DOWNLOAD_TOKEN_SALT = 'connecthub.file-download'
DOWNLOAD_TOKEN_MAX_AGE = 300  # seconds


def make_download_token(file_id, user_id):
    """Short-lived signed token binding a file download to a specific user."""
    signer = TimestampSigner(salt=DOWNLOAD_TOKEN_SALT)
    return signer.sign(f'{file_id}:{user_id}')


def read_download_token(token):
    """
    Return (file_id, user_id) if the token is valid and unexpired, else None.
    """
    try:
        raw = TimestampSigner(salt=DOWNLOAD_TOKEN_SALT).unsign(
            token, max_age=DOWNLOAD_TOKEN_MAX_AGE,
        )
        file_id, user_id = raw.split(':')
        return int(file_id), int(user_id)
    except (BadSignature, SignatureExpired, ValueError):
        return None
