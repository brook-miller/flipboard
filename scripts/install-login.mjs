// Start Flipboard automatically when you log in, and (Windows) put a shortcut on the Desktop.
//   npm run install-login       add
//   npm run uninstall-login     remove
// Windows: "Flipboard.lnk" in the Startup folder and on the Desktop.
// macOS:   a LaunchAgent, ~/Library/LaunchAgents/com.flipboard.board.plist.
// Both point at this folder's Electron, so move the repo and you need to run this again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const remove = process.argv.includes('--remove');

function windows() {
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (!remove && !fs.existsSync(exe)) throw new Error(`Electron not found at ${exe}. Run "npm install" first.`);
  // PowerShell does the .lnk work; paths are passed as arguments, never pasted into the script.
  const ps = `
param($Exe, $Root, $Remove)
foreach ($folder in @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Desktop'))) {
  $lnk = Join-Path $folder 'Flipboard.lnk'
  if ($Remove -eq '1') { if (Test-Path $lnk) { Remove-Item $lnk -Confirm:$false; "removed $lnk" }; continue }
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $s.TargetPath = $Exe
  $s.Arguments = '"' + $Root + '"'
  $s.WorkingDirectory = $Root
  $s.Description = 'Flipboard - start, or bring the board back if it is running'
  $s.WindowStyle = 7
  $s.Save()
  "created $lnk"
}`;
  const file = path.join(os.tmpdir(), 'flipboard-install-login.ps1');
  fs.writeFileSync(file, ps);
  try {
    process.stdout.write(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, exe, root, remove ? '1' : '0'], { encoding: 'utf8' }));
  } finally { fs.unlinkSync(file); }
}

function mac() {
  const label = 'com.flipboard.board';
  const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', `${label}.plist`);
  const unload = () => { try { execFileSync('launchctl', ['unload', plist], { stdio: 'ignore' }); } catch { /* not loaded */ } };
  if (remove) {
    unload();
    if (fs.existsSync(plist)) { fs.unlinkSync(plist); console.log('removed', plist); } else console.log('nothing to remove');
    return;
  }
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
  if (!fs.existsSync(exe)) throw new Error(`Electron not found at ${exe}. Run "npm install" first.`);
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>${esc(exe)}</string><string>${esc(root)}</string></array>
  <key>WorkingDirectory</key><string>${esc(root)}</string>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
`);
  unload();
  execFileSync('launchctl', ['load', plist]);
  console.log('created', plist, '(starts at login; also started now)');
}

try {
  if (process.platform === 'win32') windows();
  else if (process.platform === 'darwin') mac();
  else { console.error('Start-at-login is set up for Windows and macOS only. On Linux, add "npm start" in this folder to your desktop session autostart.'); process.exit(1); }
} catch (e) { console.error(e.message); process.exit(1); }
