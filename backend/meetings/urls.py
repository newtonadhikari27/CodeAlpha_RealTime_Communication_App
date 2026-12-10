from django.urls import path

from . import views

urlpatterns = [
    path('meetings/create/', views.MeetingCreateView.as_view(), name='meeting-create'),
    path('meetings/', views.MeetingListView.as_view(), name='meeting-list'),
    path('meetings/history/', views.MeetingHistoryView.as_view(), name='meeting-history'),
    path('meetings/<str:meeting_id>/join/', views.MeetingJoinView.as_view(), name='meeting-join'),
    path('meetings/<str:meeting_id>/leave/', views.MeetingLeaveView.as_view(), name='meeting-leave'),
    path('meetings/<str:meeting_id>/end/', views.MeetingEndView.as_view(), name='meeting-end'),
    path('meetings/<str:meeting_id>/', views.MeetingDetailView.as_view(), name='meeting-detail'),
    path('config/ice/', views.ICEConfigView.as_view(), name='ice-config'),
]
