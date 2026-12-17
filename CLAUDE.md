# Flipboard: notes for coding assistants

- Setting someone up: follow README.md "Setup" step by step; each step has a check.
- Personal data (config, calendar ICS links, task file, photos, log) lives in `~/.flipboard`
  or `$FLIPBOARD_HOME`, never in this repo. Never copy any of it into the repo, never commit or
  print calendar URLs, and keep screenshot fixtures (`src/shot.js`) made-up.
- After a change: `npm test`, `npm run e2e`, and `npm run shot` (look at the PNGs in
  `screenshots/`), then restart the running board.
- Editing `config.json` on Windows: PowerShell `Set-Content -Encoding utf8` writes a BOM. The
  loader strips it, but prefer node or an editor.
- "Find more photos like the ones I liked": follow README "Finding more photos". The likes are in
  `~/.flipboard/ratings.json` (`liked`); never re-add anything in `disliked`. Review thumbnails by
  eye, then check picks at 100% crop before keeping them.
- Geometry constants in `src/renderer/app.js` and `week.js` must match `style.css` (tile 0.68,
  gap 0.07, row gap 0.13, in tile heights).
