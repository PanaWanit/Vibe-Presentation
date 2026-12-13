"""Order and groups of the template gallery (uv run src/dev.py templates, or uv run src/build.py templates).
Every folder in templates/ with a slide.py must be listed here exactly once; the full gallery build checks it."""

GROUPS = [
    ('Slide kinds', ['3d', 'slider', 'signal', 'pointer', 'zoom', 'player', 'code-step', 'pseudocode',
                     'audio', 'synced-text', 'image', 'data', '3d-twin']),
    ('Layouts', ['title', 'text', 'figure', 'twin', 'stack', 'main-strip', 'main-pair', 'divider']),
]
