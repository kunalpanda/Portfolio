# Kunal Pandya — Portfolio

Personal portfolio built as **one network**. The hero is a dot mesh that spells my name, wired to a map of my real work: every job and build is a node that lights up as the first packet reaches it. Scrolling breaks the mesh apart into packets that drain into a single trunk link (the spine), and each section lights up as traffic reaches it. It reflects my work in test engineering at Siemens RUGGEDCOM.

**Live:** https://kunalpanda.github.io/Portfolio/

## Stack

- HTML + CSS + vanilla JS
- **0 frameworks, 0 dependencies, 0 build step**
- Fonts: Big Shoulders Display, IBM Plex Sans, IBM Plex Mono (Google Fonts)

## Structure

```
index.html       — content (hero, station log, field reports, builds, toolchain, connect)
css/style.css    — design system (flat state colours, spine, readouts, incident replay, switch panel)
js/main.js       — hero mesh, spine, decode, odometer, switch panel, agentic build, incident replay
og-image.png     — 1200×630 link-preview image
```

## Interactions

Adapted from the creative-frontend skill's `references/animations.md`:

- **Hero mesh (recipe 4, particles):** the `<h1>` is sampled into nodes that assemble on load and disintegrate into the spine on scroll.
- **Work map:** a trunk leaves the name and branches to each station (from the Station log) and build (from the project switch). Nodes light up one by one with a decoding label. Hovering a node traces its route in orange; clicking it scrolls to that job or opens that project's port. The map reads its nodes from the page, so it stays in sync with the content. On phones it sits under the buttons.
- **Text decode (12):** the role line and the incident title.
- **Number odometer (13):** the Siemens entry's stats line in the Log (160 → 18, 0 rollbacks, 3/3 subteams).
- **Clip-path reveal (10):** section headings, triggered when traffic on the spine reaches them.
- **Incident replay (line replay):** the production line (test station 1, test station 2, packup) over a SQL database, built from the same dot mesh as the hero. Field reports come right after the full Station log. As the section scrolls in, its frame is already drawn in dim mesh dots, with placeholder blocks where each part will go and a faint ghost of the line, so the screen is never blank. The parts then hand off in order: the header bar decodes into "Siemens RUGGEDCOM · Software Developer", then the incident title, then the caption and controls, and finally dots pour out of the bar to light the ghost line. That intro takes about 80vh of scroll; then scroll scrubs the story for about 1.6 screens, with the caption above the animation: release ships, two stations go down and products queue, a trace walks back to one stored procedure, the fix ships forward, and the queue drains. Each wheel notch moves the story about 7%. The mesh sits on its own 1x canvas and redraws only when the line's state changes. With reduced motion or no JavaScript, the five steps show as a plain list.
- **Edge bounce:** scrolling past the top or bottom of the page stretches it with growing resistance and springs it back (wheel and touch). Normal scrolling stays native; it is off under reduced motion. The spine's traffic front catches up over the last screen, so the spine is full at the end of the page.
- **Switch port panel:** the seven projects are ports on a network switch. Picking a port (click, arrow keys, or prev/next, which wrap around) blinks its LED, runs a patch cable to the screen and wipes the project in with a clip-path. Without JavaScript the projects are a plain list.
- **Scroll:** the hero is not pinned, so every wheel notch moves the page; the mesh breaks apart as the hero leaves the screen.
- **Agentic build (5):** the Testify card assembles itself.

## Performance

Target: 24 fps or better on every state with a 4× CPU slowdown.

- The hero canvas renders at 1× density. Once assembled, the mesh is baked to an offscreen canvas and blitted; only lit nodes, labels and packets redraw.
- Moving dots are batched into a few paths by alpha, not drawn one at a time.
- Adaptive quality: if frames run below 24 fps for half a second, traffic is thinned, then the mesh coarsened.
- The spine updates on scroll only; its packets are a CSS animation.

## Editing content

Everything lives in `index.html`. Update the resume by replacing `Kunal Pandya Resume.pdf`.

## Notes

- Content stays visible without JS. Hidden-until-revealed styles apply only once JS has loaded.
- Respects `prefers-reduced-motion`: the hero mesh is drawn once as a still, and every other effect has a static fallback.
- Responsive down to mobile, where the topology nav becomes a bottom bar.
