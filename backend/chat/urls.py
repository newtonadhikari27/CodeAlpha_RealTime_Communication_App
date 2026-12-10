from django.urls import path

from . import views

urlpatterns = [
    path('meetings/<str:meeting_id>/messages/',
         views.MessageListView.as_view(), name='message-list'),
]
