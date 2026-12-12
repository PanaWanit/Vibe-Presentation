# Archived slide: zoom

A random colour pattern on the left with a red box, the box enlarged on the right. It was slide 5.1 in the
"Image and vision" part and is kept here as a template for a two-view 2D scene with a draggable box.

Nothing in `archive/` is built or imported. To use it again:

1. Copy `50_zoom.js` back to `js/extra/` (every file there is imported automatically).
2. Paste the `subsection()` and `scene()` lines from `slide.py` into a file in `src/content/` and give the slide
   its number.
3. Bump `VERSION` in `src/build.py` and rebuild.
