"""Deck-wide settings. Edit these first when starting a new talk."""

TITLE = 'vibe-presentation'                 # <title> of the page; also shown after each slide title in the tab
DESCRIPTION = 'A simple presentation website that does what normal slides cannot: interactive 3D, live plots, code that runs step by step.'
SHORT = 'talk slides'                    # tab suffix: "<slide title> — <SHORT>"
LANG = 'en'
SLUG = 'talk'                            # single-file build goes to dist/<SLUG>.html

# Link previews (Open Graph): the picture, title and description chat apps and social sites show when the link is
# shared. SITE_URL is where the deck is hosted (link previews need a full URL for the picture); '' leaves the picture
# out. PREVIEW_IMAGE is a 1280x640 picture in img/.
SITE_URL = 'https://panawanit.github.io/Vibe-Presentation/'
PREVIEW_IMAGE = 'img/preview.png'

SPEAKER = 'You and Your Favorite Coding Agent'
AFFILIATIONS = [
    'Made with Vibe Presentation',
]

# Logos on the title and closing slides, left to right. (src, alt, theme) where theme is
# None (always shown), 'light' or 'dark' (only in that theme, for a mono logo in two colours).
# Put the files in img/. Empty list: no logo row.
LOGOS = []  # e.g. [('img/org.svg', 'Organization logo', None), ('img/lab-dark.svg', 'Lab logo', 'light')]

# Small mark fixed top left on every slide after the first. (light-theme src, dark-theme src), or None.
MARK = None  # e.g. ('img/logo-dark.svg', 'img/logo-white.svg')

# Label in the bottom bar for slides before the first divider.
FIRST_SECTION = 'Introduction'

# Stage shape. With the aspect ratio locked (A key or the ☰ menu), the deck is drawn
# as an ASPECT stage, letterboxed and scaled to fit the window: text, images and scenes all scale
# with it, so a slide looks the same on a laptop and a projector. LOCK_ASPECT is the default; each
# browser remembers its own choice.
ASPECT = (16, 9)
LOCK_ASPECT = True

# Bottom bar. False: pinned, always on screen. True: auto-hide, the slides use the whole window and the
# bar slides up when the pointer reaches the bottom edge. H key or the ☰ menu switches; each browser
# remembers its own choice.
BAR_AUTOHIDE = False

# Favicon (an SVG in img/, inlined into the page) or None for none.
FAVICON = 'img/favicon.svg'

# Web-font stylesheets loaded in the page head. The font families themselves are set in css/tokens.css
# (--font-display, --font-body, --font-outlier), with system fallbacks for offline use.
FONT_LINKS = [
    'https://api.fontshare.com/v2/css?f[]=satoshi@500,700&display=swap',
    'https://fonts.googleapis.com/css2?family=Geist:wght@400;500&family=Geist+Mono&display=swap',
]

# Navigation band along the top of every slide except title slides: section names (one per divider or
# section()) with a dot per slide under each; click either to jump. False removes it and its top margin.
TOP_NAV = True
