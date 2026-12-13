// Where the 3D view's hooks are offered (Open in 3D in the file browser, a .space.json in the Agents chat): a build with
// them (web/build.ts SPACE_DEFINE, SAGEBRUSH_SPACE), on a host of web/build.ts SPACE_HOSTS ("*": every host of the
// site), and never in the desktop app or the CLI's notebook page. Both reuse the site's page without its viewer.
import { inApp } from "../tauri-ipc";

declare const __SB_SPACE__: boolean | undefined;
declare const __SB_SPACE_HOSTS__: "*" | string[] | undefined;

export function spaceOffered(hostname = location.hostname): boolean {
  if (typeof __SB_SPACE__ === "undefined" || !__SB_SPACE__ || typeof __SB_SPACE_HOSTS__ === "undefined") return false;
  if ((globalThis as any).__SAGEBRUSH_LOCAL__ || (globalThis as any).__SB_DESKTOP_APP__ === true || inApp()) return false;
  return __SB_SPACE_HOSTS__ === "*" || __SB_SPACE_HOSTS__.includes(hostname);
}
