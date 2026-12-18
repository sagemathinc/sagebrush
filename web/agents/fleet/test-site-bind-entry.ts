// The browser half of test-site-bind.mjs: the site key module as the fleet page loads it.
import * as sk from "../../workspace/fleet-site-key";
// (window.open recorded: each attempt's window name and the window itself, so a test sees both are its own)
const opened: { name: string; win: Window | null }[] = [];
const realOpen = window.open.bind(window);
window.open = ((url?: string | URL, name?: string, features?: string) => { const win = realOpen(url, name, features); opened.push({ name: String(name), win }); return win; }) as typeof window.open;
(window as any).opened = opened;
(window as any).sk = sk;
(window as any).ready = true;
