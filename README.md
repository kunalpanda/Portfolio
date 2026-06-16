# Kunal Pandya — Portfolio

Personal portfolio, designed as an **engineering drawing sheet**: dimension lines, a revision-history table for experience, a bill of materials for skills, and a sign-off block for contact. The concept bridges my two worlds — systems design engineering (Hitachi, NX, CAN) and software (Testify, distributed systems, CI/CD).

**Live:** https://kunalpanda.github.io/Portfolio/

## Stack

- HTML + CSS + vanilla JS
- **0 frameworks, 0 dependencies, 0 build step** — exactly three files do everything
- Fonts: Big Shoulders Display, IBM Plex Sans, IBM Plex Mono (Google Fonts)

## Structure

```
index.html       — content (zones A–G: title, specs, assemblies, revisions, certification, B.O.M., sign-off)
css/style.css    — full design system (drafting-paper grid, sheet frame, stamps)
js/main.js       — zone rail progress, scroll reveals, spec counters, hero rotator
_archive/        — previous template (gitignored; safe to delete)
```

## Editing content

Everything lives in `index.html` — no build step. Update the resume PDF by replacing `Kunal Pandya Resume.pdf`.

A React + TypeScript port of this site lives in the sibling `portfolio-react` repo for comparison.

## Notes

- Respects `prefers-reduced-motion`
- Responsive down to mobile (zone rail becomes a bottom bar)
- The old template (jQuery/Bootstrap/gulp) was retired in Rev 2.0
