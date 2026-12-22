// Part of "always listen": the Desktop icon in the Startup folder of this user, with one word more, so that only the small bar comes and no window. The owner switches it himself. The agent has no tool for it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { ROOTS } from './computer';
import { isLocal } from './local';

const ICON = 'Seifo CRM.lnk', here = () => isLocal() && process.platform === 'win32';
const startup = () => join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', ICON);
export const startsWithWindows = () => here() && existsSync(startup());
export function setStart(on: boolean) {
  if (!here()) throw new Error('This works in the app on your own Windows laptop');
  if (!on) return rmSync(startup(), { force: true });
  const icon = ROOTS().filter((d) => basename(d) === 'Desktop').map((d) => join(d, ICON)).find((p) => existsSync(p));
  if (!icon) throw new Error('The Seifo CRM icon is not on your Desktop. Run npm run desktop once, then try again');
  copyFileSync(icon, startup());
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:SEIFO_LINK); if ($s.Arguments -notmatch ' quiet$') { $s.Arguments += ' quiet'; $s.Save() }"], { windowsHide: true, env: { ...process.env, SEIFO_LINK: startup() } });
}
