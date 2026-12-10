from django.contrib import admin

from .models import SharedFile


@admin.register(SharedFile)
class SharedFileAdmin(admin.ModelAdmin):
    list_display = ['file_name', 'meeting', 'uploader', 'file_size', 'uploaded_at']
    list_filter = ['uploaded_at', 'meeting']
    search_fields = ['file_name', 'uploader__username', 'meeting__meeting_id']
    readonly_fields = ['uploaded_at']
