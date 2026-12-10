from django.contrib import admin

from .models import Whiteboard


@admin.register(Whiteboard)
class WhiteboardAdmin(admin.ModelAdmin):
    list_display = ['meeting', 'stroke_count', 'updated_at']
    readonly_fields = ['updated_at']

    @admin.display(description='Strokes')
    def stroke_count(self, obj):
        return len(obj.strokes)
