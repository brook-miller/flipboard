# Flipboard

A split-flap (Solari) board for a spare monitor or TV. It shows:

- **Daily tasks** from a plain markdown file. Click a row to check it off and the file is updated.
- **Meetings from several calendars** (Outlook, Google, iCloud: anything with an ICS link), with
  NOW / NXT markers, tomorrow's list, and a full week view.
- **Your own background photos**, rotating with a slow pan and crossfade. A set of 121 mountain
  and surf photos from Wikimedia Commons is one command away if you don't have your own.

It runs full screen on a second display, or in an ordinary window on your main screen.
Windows and macOS. (macOS support is newer and less tested than Windows; please open an issue if
something is off.)

![Board](screenshots/01-bright.png)
![Week view](screenshots/07-week.png)

## Setup

These steps are written so you can hand this README to Claude (or any coding assistant) and say
"set this up for me". Each step says how to check it worked.

**Requirements:** [Node.js](https://nodejs.org) 20 or newer, and git.

### 1. Install

```
git clone https://github.com/brook-miller/flipboard.git
cd flipboard
npm install
```

Check: `npm test` prints `tasks.js ok` and `calendar test ok`.

### 2. First run

```
npm start
```

The first run creates your data folder, **`~/.flipboard`** (on Windows
`C:\Users\<you>\.flipboard`), with:

| File | What it is |
|---|---|
| `config.json` | Settings (copied from `examples/config.example.json`) |
| `tasks.md` | A sample task file |
| `photos/` | Background photos (empty at first) |
| `flipboard.log` | Log, including the list of displays it found |

Everything personal lives there, never in the repo folder. To keep it somewhere else, set the
environment variable `FLIPBOARD_HOME` to another folder.

Check: the board appears, on your largest secondary display (or on the main one if you have only
one), showing the sample tasks. Quit with **Ctrl+Shift+Q** (**Cmd+Shift+Q** on a Mac); click the
board first so it has focus.

### 3. Choose where it shows

Edit `~/.flipboard/config.json`:

- **Full screen on a second monitor or TV** (default): `"mode": "fullscreen"` and set `display`.
  Run `npm run displays` to list what Electron sees, then use one of:
  - `"auto"`: the largest display that isn't your main one
  - `{ "label": "LG" }`: part of the monitor's name
  - `2`: an index from the `npm run displays` list
- **A normal window on your main screen:** `"mode": "window"`, and optionally
  `"windowSize": [1280, 800]`. Resize it like any window; closing it quits the app.

Display numbers in Windows Settings don't match Electron's order; trust `npm run displays`.

Check: restart (`Ctrl+Shift+Q`, then `npm start`) and the board is where you want it.

### 4. Point it at your tasks

Set `"tasksFile"` in `config.json` to any markdown file. Relative paths are inside
`~/.flipboard`; `~/` means your home folder. It works well with a note in Obsidian, Logseq,
iA Writer, or any synced folder:

```markdown
## Today
- [ ] open item
- [x] finished item

## Projects
- [ ] something bigger
```

Every `## Heading` becomes a section; every `- [ ]` / `- [x]` line under it becomes a row.
Links show as their text. The file is watched, so edits appear within a second. Clicking a row
flips its checkbox and changes nothing else in the file.

Check: edit the file and watch the board change.

### 5. Add calendars (optional)

Copy `examples/calendars.example.json` to `~/.flipboard/calendars.json` and put in your
calendars' ICS links. `name` is a short tag (3 letters fits best). Get the links from:

- **Outlook / Microsoft 365:** Settings → Calendar → Shared calendars → Publish a calendar →
  "Can view all details" → copy the **ICS** link.
- **Google Calendar:** Settings → your calendar → Integrate calendar → **Secret address in iCal
  format**.
- **iCloud:** Calendar app → share the calendar → Public Calendar → copy the link (change
  `webcal://` to `https://`).

These links give read access to your calendar, so keep them private. They live only in
`~/.flipboard/calendars.json`, are never logged, and are refreshed every 5 minutes. Recurring
meetings, moved instances and cancellations are handled; a meeting on several calendars is shown
once.

Check: a **Meetings** section appears on the board. In its caption, **TMRW ›** shows tomorrow
and **WEEK ›** opens the week view (Monday to Sunday, half-hour rows, ‹ PREV / NEXT ›; it
closes itself after 2 minutes). The log says `calendar: N event(s) today`.

### 6. Background photos

Put any `.jpg`, `.png`, `.webp` or `.avif` files in `~/.flipboard/photos` (or set `"photosDir"`
to an existing folder, such as `"~/Pictures/Wallpapers"`). New files join the rotation without a
restart. Landscape images at least as wide as the screen look best.

To show a place caption and credit for your own photos, add a `manifest.json` in that folder:

```json
{ "photos": [ { "file": "beach.jpg", "caption": "Cannon Beach, Oregon", "author": "Me" } ] }
```

Or download the bundled set of 121 Commons photos (about 250 MB; Commons rate-limits, so it takes
a while, and you can stop and re-run it to resume):

```
npm run photos
```

Most of those photos are CC BY or CC BY-SA, which require attribution. Keep `"showCredit": true`
and the board shows each one's author and licence.

**Rate photos from the board.** Next to the place caption, **‹ ›** step back and forward through
photos, and below them are a thumbs up and a thumbs down:

- **Thumbs down** takes the photo out of the rotation at once. The file is moved to
  `~/.flipboard/rejected/` (not deleted), and `npm run photos` never downloads it again.
- **Thumbs up** marks it as one you like. Liked photos are listed in `~/.flipboard/ratings.json`,
  so you (or Claude) can search for more like them: see "Finding more photos" below.

### 7. Start at login

```
npm run install-login       # Windows: Startup folder + Desktop shortcut. macOS: a LaunchAgent.
npm run uninstall-login     # remove
```

These point at this folder, so re-run after moving the repo. Launching the app again while it
runs brings the board back to full screen, as does **Ctrl+Alt+Shift+B** (Cmd+Alt+Shift+B on a
Mac) from any app.

## Finding more photos

`scripts/find-candidates.mjs` searches Wikimedia Commons for freely licensed photos 3000+ pixels
wide and saves thumbnails to review. To look for more like the ones you thumbed up:

1. Read the `liked` entries in `~/.flipboard/ratings.json` (caption, photographer, source page) and
   write a search list in the same shape as `scripts/places.json`.
2. `PLACES=<that file> ID_START=<above the highest id in scripts/candidates.json> node scripts/find-candidates.mjs <folder>`
3. Look at `<folder>/thumbs/`, copy the entries you want from `<folder>/candidates.json` into
   `scripts/candidates.json`, and add their ids to `scripts/picks.json` (the value overrides the caption).
4. `npm run photos` downloads the new picks. Check them at full size; soft phone shots look bad on a TV.

## Keys

| Key (Windows / Mac) | Does |
|---|---|
| Ctrl+Shift+Q / Cmd+Shift+Q | Quit (board must have focus) |
| Ctrl+Shift+N / Cmd+Shift+N | Next photo |
| Ctrl+Shift+R / Cmd+Shift+R | Reload the board |
| Ctrl+Alt+Shift+B / Cmd+Alt+Shift+B | Bring the board back (works from any app) |
| ← → Esc | Week view: previous / next week, close |

In full-screen mode the window has no taskbar button, stays out of Alt-Tab, never takes focus,
and ignores Esc, F11, Alt+F4 and Ctrl+W.

## config.json

| Key | Default | Meaning |
|---|---|---|
| `mode` | `"fullscreen"` | `"fullscreen"` on `display`, or `"window"` |
| `windowSize` | `[1280, 800]` | Window mode only |
| `display` | `"auto"` | See step 3. If a named display isn't connected, the board waits hidden until it is. |
| `tasksFile` | `"tasks.md"` | Markdown task file |
| `photosDir` | `"photos"` | Background photo folder |
| `photoIntervalMinutes` | `15` | Time per photo |
| `crossfadeSeconds` | `5` | Crossfade length |
| `kenBurns` | `true` | Slow pan and zoom |
| `clock24h` | `false` | `16:42` instead of `4:42 PM` |
| `sound` | `false` | Soft clack while tiles flip |
| `showCredit` | `true` | Photo credit line |
| `alwaysOnTop` | `false` | Keep the board above other windows |
| `bringBackHotkey` | `"CommandOrControl+Alt+Shift+B"` | Global hotkey ([Electron accelerator](https://www.electronjs.org/docs/latest/api/accelerator)) |
| `board.side` | `"right"` | `"left"` or `"right"`; the photo caption takes the other corner |
| `board.vertical` | `"bottom"` | `"top"`, `"middle"` or `"bottom"` |
| `board.columns` | `44` | Characters per row; fewer = bigger tiles |
| `board.widthPct` | `50` | Board width as a percentage of the screen |
| `board.flipMs` | `80` | Time per character flip |

Restart after editing. Paths: relative = inside `~/.flipboard`, `~/` = your home folder.

## Troubleshooting

- **Nothing appears:** look at `~/.flipboard/flipboard.log`. If it says `target display not
  connected; waiting`, `display` names a monitor that isn't plugged in; use `"auto"` or fix it
  with `npm run displays`.
- **`TASK FILE NOT FOUND` on the board:** `tasksFile` is wrong.
- **`CALENDAR OFFLINE`:** none of the ICS links could be fetched; the log names which calendar
  failed (not its link).
- **Board went missing behind other windows:** press the bring-back hotkey or launch it again.
- **Crashes or hangs:** a crashed renderer is rebuilt after 1 second, and a hung one after 2
  minutes.

## Development

```
npm test          # markdown parsing, byte-exact checkbox toggle, calendar expansion
npm run e2e       # offscreen: clicks a row on a temp task file, checks board and file
npm run shot      # renders sample-data screenshots at 3840x2160 into screenshots/ (nothing shown)
npm run shot -- --only=bright,midflip,dark,full,empty,tomorrow,week
```

```
src/main.js            Electron main: display pick, window modes, file watching, toggle, watchdog
src/paths.js           data folder (~/.flipboard) and first-run setup
src/tasks.js           markdown parsing and byte-exact checkbox toggle
src/calendar.js        ICS fetch and recurring-event expansion
src/shot.js            offscreen screenshots and e2e test (made-up sample data)
src/renderer/flap.js   split-flap tile engine
src/renderer/app.js    board layout, clock, meetings, photo rotation
src/renderer/week.js   week view
scripts/               photo download, start-at-login, tests
examples/              config, calendars and task file templates
fonts/                 Barlow Condensed / Semi Condensed (SIL Open Font License 1.1)
```

## License

MIT, see [LICENSE](LICENSE). Fonts: SIL Open Font License 1.1 ([fonts/OFL.txt](fonts/OFL.txt)).
Bundled photo list: each photo keeps its own Wikimedia Commons licence, recorded in the
`manifest.json` that `npm run photos` writes.
