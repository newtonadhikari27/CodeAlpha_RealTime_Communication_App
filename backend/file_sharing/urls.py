from django.urls import path

from . import views

urlpatterns = [
    path('meetings/<str:meeting_id>/files/upload/',
         views.FileUploadView.as_view(), name='file-upload'),
    path('meetings/<str:meeting_id>/files/',
         views.FileListView.as_view(), name='file-list'),
    path('files/mine/', views.MyFilesView.as_view(), name='my-files'),
    path('files/<int:pk>/download/', views.FileDownloadView.as_view(), name='file-download'),
]
