# Controls

## Keys

| Key | Action |
|---|---|
| `→` `↓` `Space` `PageDown` | Next slide |
| `←` `↑` `Shift`+`Space` `PageUp` | Previous slide |
| Swipe left / right (touch) | Next / previous, same as `→` / `←` (not on sliders or scene views) |
| `Home` / `End` | First / last slide |
| `M` | Open or close the slide list (`Esc` also closes it) |
| `F` | Toggle full screen |
| `L` | Turn the deck sideways on a phone whose auto-rotate is off (full screen and landscape lock; Android browsers, not iPhone) |
| `A` | Lock or unlock the aspect ratio |
| `H` | Pin the bottom bar, or let it auto-hide |
| `P` | Export to PDF |
| `T` | Switch light / dark theme |

Arrow keys go to a slider while you drag it; release it and they control the deck again. The URL hash keeps the current
slide (`#slide-id`), so a reload or a shared link opens at the same place.

On the first visit from a touch screen, a hint shows how to swipe. Add `?hint` to the address to see it again.

## Bottom bar

The ☰ menu holds every command above (slide list, export to PDF, full screen, landscape, aspect lock, auto-hide bar,
dark theme) with its key, and a check mark on the ones that are on. Choices are remembered in this browser.

Landscape appears only on phones whose browser can lock the screen sideways. On any phone, turning it sideways with
auto-rotate on fills the screen too.

The clock shows time since the first move (click it to restart), and **Back** / **Next** step through the slides. Each
slide after the first shows its page number bottom right.

## Top navigation

Every slide except title slides has a navigation band along the top: every section on the left, and the subsections
of the current section on the right. Each tab has a line above it: orange for where you are, dark for sections already
covered, light for the rest. Click any tab to jump there.

In the content files, each `divider(...)` or `section(...)` starts a section and each `subsection('Name')` starts a
subsection. A section without `subsection()` calls gets one tab per slide, named by `nav=` or the slide title.
`TOP_NAV = False` in `src/deck.py` removes the band and its top margin.

## Auto-hide bar

The bar is pinned by default (`BAR_AUTOHIDE` in `src/deck.py`). In auto-hide mode the slides use the whole window, a
thin progress line stays on the bottom edge, and the bar slides up when the pointer reaches the bottom edge or a bar
control has keyboard focus. On touch screens the bar always stays pinned.

## Locked aspect ratio

On by default (`LOCK_ASPECT` and `ASPECT` in `src/deck.py`, 16:9). The deck is drawn as a fixed-shape stage, centred
and letterboxed, and text, images, plots and 3D views all scale with it. A slide looks the same on a laptop, an
external monitor or a projector. Unlocked, the slides fill the whole window and switch to a stacked layout on narrow
screens.
