import re

COLOR_RE = re.compile(r'^#[0-9a-fA-F]{3,8}$')
TOOLS = ('pen', 'eraser', 'text')
MAX_POINTS = 4000
MAX_TEXT_LENGTH = 300


def clean_stroke(raw):
    """
    Validate and normalize a client stroke event. Coordinates are normalized
    to the 0..1 range so every client renders the same geometry regardless of
    window size. Returns the cleaned stroke or None when invalid.
    """
    if not isinstance(raw, dict):
        return None
    tool = raw.get('tool')
    if tool not in TOOLS:
        return None
    color = raw.get('color', '#22d3ee')
    if not isinstance(color, str) or not COLOR_RE.match(color):
        return None
    try:
        size = float(raw.get('size', 4))
    except (TypeError, ValueError):
        return None
    if not (0.5 <= size <= 64):
        return None

    stroke = {
        'tool': tool,
        'color': color,
        'size': round(size, 2),
    }
    stroke_id = raw.get('id')
    if isinstance(stroke_id, str) and stroke_id:
        stroke['id'] = stroke_id[:40]

    def clamp01(value):
        try:
            return round(min(max(float(value), -0.05), 1.05), 5)
        except (TypeError, ValueError):
            return None

    if tool == 'text':
        text = raw.get('text')
        if not isinstance(text, str) or not text.strip():
            return None
        x, y = clamp01(raw.get('x', 0)), clamp01(raw.get('y', 0))
        if x is None or y is None:
            return None
        stroke.update({'x': x, 'y': y, 'text': text.strip()[:MAX_TEXT_LENGTH]})
        return stroke

    points = raw.get('points')
    if not isinstance(points, list) or not points:
        return None
    if len(points) > MAX_POINTS * 2:
        points = points[:MAX_POINTS * 2]

    # Accept flat [x1, y1, x2, y2, ...] or nested [[x1, y1], [x2, y2], ...]
    # and normalize to a flat numeric list (the rendering format).
    first = points[0]
    if isinstance(first, (int, float)):
        coords = points
        if len(coords) % 2 != 0:
            coords = coords[:-1]
    else:
        coords = []
        for point in points:
            if isinstance(point, (list, tuple)) and len(point) == 2:
                coords.extend([point[0], point[1]])
            else:
                return None

    cleaned_points = []
    for index in range(0, len(coords), 2):
        x, y = clamp01(coords[index]), clamp01(coords[index + 1])
        if x is None or y is None:
            return None
        cleaned_points.extend([x, y])
    if not cleaned_points:
        return None
    stroke['points'] = cleaned_points
    return stroke
