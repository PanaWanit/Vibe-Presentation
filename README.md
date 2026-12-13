# Vibe Presentation

Interactive slides for maths and computer science talks, built with a coding agent: code that runs line by line, 3D
the audience can turn, signals you can hear, algorithms you can scrub through.

> [!TIP]
> **TL;DR:** you write slides in Python, a coding agent writes the live scenes, and you get one web page that runs in
> any browser. For a quick look, open the **[live demo](https://panawanit.github.io/Vibe-Presentation/)** (no install). Use
> the arrow keys or swipe to move, and drag anything that looks like it moves.

| Code whose lit line drives the scene | A 3D view the audience can turn | An algorithm you play, step and scrub |
|---|---|---|
| <img src="docs/templates/code-step.gif" width="260" alt="A lit line of a summing loop beside the array and running total"> | <img src="docs/templates/3d.gif" width="260" alt="A knot mesh in a 3D view with shape, detail and wireframe controls"> | <img src="docs/templates/player.gif" width="260" alt="Bubble sort bars mid-run with a frame slider"> |

See all [20 slides from the example talk](docs/examples.md) and all [21 templates](docs/templates.md).

## Quick start

You need [uv](https://docs.astral.sh/uv/getting-started/installation/) (`brew install uv` on macOS). There is no npm
and no Python package to install.

    uv run src/dev.py                          # example talk at http://localhost:8000, reloads on save
    uv run src/dev.py templates                # every template, one slide each
    uv run src/new.py slider learning-rate     # add a slide from a template
    uv run src/build.py --single               # dist/talk.html: one file, runs offline
    uv run src/pdf.py                          # dist/talk.pdf: vector, one page per slide (needs Chrome)

## How it works

A slide is a short Python file with a heading and a few words on the left and a live panel on the right. The panel is
plain JavaScript (canvas or Three.js) with sliders, buttons and readouts. The build makes one web page with light and
dark themes, a 16:9 stage that scales to any screen, and PDF export.

## What a slide is for

A slide doesn't need to hold everything you know about a topic. It is there to make your talk easier to follow: one
picture, one idea, a few words while you speak. The explanation is yours, said out loud. Nobody masters a topic by
reading slides, so keep them light and let the talk carry the detail.

## Write the outline yourself

Please don't start by asking the agent to "make slides from" your project, paper, lecture notes or old deck. You will
get a deck that looks finished and says little. Work like this instead:

1. Write an outline by hand: what you need to say, in what order, one idea per slide.
2. Read it back, cut and reorder. Do it again until the story holds.
3. Build one slide at a time with the agent. It writes the canvas and Three.js code; you decide what the audience sees.
4. Review every page yourself: check each number, cut words, rehearse out loud. Then go round again.

> Simplicity is a great virtue but it requires hard work to achieve it and education to appreciate it. And to make
> matters worse: complexity sells better.
>
> Edsger W. Dijkstra, [*On the nature of Computing Science*](https://www.cs.utexas.edu/~EWD/transcriptions/EWD08xx/EWD896.html) (EWD896, 1984)

## Docs

| Page | Covers |
|---|---|
| [Guide](docs/guide.md) | Start a talk, add and write slides, present and share, project layout |
| [Controls](docs/controls.md) | Keys, the ☰ menu, top navigation, auto-hide bar, aspect lock |
| [Templates](docs/templates.md) | Every slide kind and layout, with previews |
| [Examples](docs/examples.md) | Slides from the example talk in `src/content/` |
| [CLAUDE.md](CLAUDE.md) | The full rules a coding agent reads first |

## Made with Claude

> [!NOTE]
> Most of this project, code and docs, was written by Claude (Anthropic's AI model) in Claude Code. I reviewed the
> format and checked that things work and look right, but I haven't read every line, so parts of the code have not had
> a human review yet. If you find a bug, a confusing bit, or a better way to do something, issues and pull requests are
> very welcome.

## License

MIT, see [LICENSE](LICENSE). Bundled: [three.js](https://threejs.org/) r170 in `vendor/` (MIT, see
[vendor/LICENSE](vendor/LICENSE)). The fonts (Satoshi from Fontshare, Geist from Google Fonts) load from their CDNs at
view time and are not part of this repository. Media sources are listed in `img/NOTICE.md` and `audio/NOTICE.md`.
