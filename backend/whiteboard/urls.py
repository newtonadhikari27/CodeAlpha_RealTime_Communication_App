from django.urls import path

from . import views

urlpatterns = [
    path('meetings/<str:meeting_id>/whiteboard/',
         views.WhiteboardView.as_view(), name='whiteboard'),
]
