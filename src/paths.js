'use strict';
// Where everything personal lives: config, calendar links, task file, photos, log.
// Defaults to ~/.flipboard; set FLIPBOARD_HOME to use another folder. Nothing in here is
// ever inside the repo, so none of it can be committed by accident.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const REPO = path.join(__dirname, '..');
const HOME = path.resolve(process.env.FLIPBOARD_HOME || path.join(os.homedir(), '.flipboard'));

/** Resolve a path from config: "~/x" is the user's home, relative paths are inside HOME. */
function resolve(p) {
  if (!p) return p;
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(1));
  return path.resolve(HOME, p);
}

/**
 * First run: create HOME with a working setup (example config, sample task file, empty photo
 * folder). Existing files are never touched. Returns the list of files it created.
 */
function ensureHome() {
  const made = [];
  fs.mkdirSync(path.join(HOME, 'photos'), { recursive: true });
  for (const [src, dest] of [['config.example.json', 'config.json'], ['tasks.example.md', 'tasks.md']]) {
    const to = path.join(HOME, dest);
    if (!fs.existsSync(to)) { fs.copyFileSync(path.join(REPO, 'examples', src), to); made.push(to); }
  }
  return made;
}

module.exports = {
  REPO, HOME, resolve, ensureHome,
  CONFIG: path.join(HOME, 'config.json'),
  CALENDARS: path.join(HOME, 'calendars.json'),
  RATINGS: path.join(HOME, 'ratings.json'),     // thumbs up / down on photos
  REJECTED: path.join(HOME, 'rejected'),        // thumbed-down photos are moved here, not deleted
  LOG: path.join(HOME, 'flipboard.log'),
};
