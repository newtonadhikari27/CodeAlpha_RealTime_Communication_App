from django.urls import path

from . import views

urlpatterns = [
    path('meetings/<str:meeting_id>/participants/',
         views.ParticipantListView.as_view(), name='participant-list'),
    path('meetings/<str:meeting_id>/participants/<int:participant_id>/',
         views.ParticipantRemoveView.as_view(), name='participant-remove'),
]
