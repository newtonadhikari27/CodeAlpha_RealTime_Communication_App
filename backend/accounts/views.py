from django.contrib.auth import get_user_model
from django.db.models import Q
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView

from meetings.models import Meeting
from participants.models import MeetingParticipant
from file_sharing.models import SharedFile

from .serializers import (
    ChangePasswordSerializer,
    ProfileUpdateSerializer,
    RegisterSerializer,
    UserSerializer,
)

User = get_user_model()


def _issue_tokens(user):
    refresh = RefreshToken.for_user(user)
    return {'access': str(refresh.access_token), 'refresh': str(refresh)}


class RegisterView(APIView):
    """POST /api/auth/register/ -- create an account and receive JWT tokens."""
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        data = {'user': UserSerializer(user, context={'request': request}).data}
        data.update(_issue_tokens(user))
        return Response(data, status=status.HTTP_201_CREATED)


class LoginView(APIView):
    """POST /api/auth/login/ -- authenticate with username OR email."""
    permission_classes = [AllowAny]

    def post(self, request):
        identifier = (request.data.get('username') or '').strip()
        password = request.data.get('password') or ''
        if not identifier or not password:
            return Response(
                {'detail': 'Username/email and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user = User.objects.filter(
            Q(username__iexact=identifier) | Q(email__iexact=identifier)
        ).first()
        if not user or not user.check_password(password):
            return Response(
                {'detail': 'Invalid credentials.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.is_active:
            return Response(
                {'detail': 'This account has been deactivated.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        data = {'user': UserSerializer(user, context={'request': request}).data}
        data.update(_issue_tokens(user))
        return Response(data)


class LogoutView(APIView):
    """POST /api/auth/logout/ -- blacklist the provided refresh token."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        token = request.data.get('refresh')
        if token:
            try:
                RefreshToken(token).blacklist()
            except TokenError:
                pass  # already blacklisted / invalid: logout is idempotent
        return Response({'detail': 'Logged out successfully.'})


class ProfileStatsMixin:
    def _stats(self, user):
        return {
            'meetings_hosted': Meeting.objects.filter(host=user).count(),
            'meetings_joined': MeetingParticipant.objects.filter(
                user=user, was_removed=False
            ).values('meeting').distinct().count(),
            'files_shared': SharedFile.objects.filter(uploader=user).count(),
        }


class ProfileView(ProfileStatsMixin, APIView):
    """GET/PATCH /api/auth/profile/ -- retrieve or update own profile."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        data = UserSerializer(request.user, context={'request': request}).data
        data['stats'] = self._stats(request.user)
        return Response(data)

    def patch(self, request):
        serializer = ProfileUpdateSerializer(
            request.user, data=request.data,
            partial=True, context={'request': request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        data = UserSerializer(request.user, context={'request': request}).data
        data['stats'] = self._stats(request.user)
        return Response(data)


class ChangePasswordView(APIView):
    """POST /api/auth/password/change/ -- change own password."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(instance=request.user, data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({'detail': 'Password changed successfully.'})


class RefreshView(TokenRefreshView):
    """POST /api/auth/refresh/ -- exchange a refresh token for new tokens."""
    serializer_class = TokenRefreshSerializer
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        if response.status_code == 401:
            response.data = {'detail': 'Session expired. Please log in again.'}
        return response
