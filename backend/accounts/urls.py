from django.urls import path

from . import views

urlpatterns = [
    path('register/', views.RegisterView.as_view(), name='auth-register'),
    path('login/', views.LoginView.as_view(), name='auth-login'),
    path('logout/', views.LogoutView.as_view(), name='auth-logout'),
    path('profile/', views.ProfileView.as_view(), name='auth-profile'),
    path('password/change/', views.ChangePasswordView.as_view(), name='auth-password-change'),
    path('refresh/', views.RefreshView.as_view(), name='auth-refresh'),
]
