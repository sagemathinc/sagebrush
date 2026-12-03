// ci: checks.3 order=151 runner=bun
// The app's IPC for the page's own modules (web/tauri-ipc.ts): the desktop app's pages have no window.__TAURI__
// (tauri.conf.json withGlobalTauri: false), so the three parts the page uses are built on Tauri's own
// __TAURI_INTERNALS__, as @tauri-apps/api builds them; the phone apps' global is used as it is; outside the apps,
// none.  And the desktop app's flag (web/desktop-app.ts) on top of it.
//   bun web/test-tauri-ipc.mjs
import { tauri, inApp } from "./tauri-ipc.ts";
import { desktopApp } from "./desktop-app.ts";

let failures = 0;
const ok = (cond, name) => { console.log((cond ? "ok   " : "FAIL ") + name); if (!cond) failures++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// (Tauri's internals as a page of the desktop app has them: invoke records each call; transformCallback hands out ids)
function internals({ label = "doc-2" } = {}) {
  const calls = [], callbacks = new Map(), unregistered = [];
  let next = 7;
  const w = {
    __TAURI_INTERNALS__: {
      metadata: { currentWebview: { label } },
      transformCallback: (f) => { const id = next++; callbacks.set(id, f); return id; },
      invoke: async (cmd, args, options) => { calls.push({ cmd, args, options }); return cmd === "plugin:event|listen" ? 41 : cmd === "disk_where" ? "/w" : null; },
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: (event, id) => unregistered.push([event, id]) },
  };
  return { w, calls, callbacks, unregistered };
}

{
  const { w, calls } = internals();
  const t = tauri(w);
  ok(!!t && inApp(w), "the desktop app (internals, no global): the IPC is there");
  ok((await t.core.invoke("disk_where")) === "/w" && same(calls.at(-1), { cmd: "disk_where" }), "core.invoke: the command, through Tauri's own invoke");
  const bytes = new Uint8Array([1, 2]);
  await t.core.invoke("folder_write", bytes, { headers: { "Sagebrush-Grant": "g" } });
  ok(calls.at(-1).args === bytes && same(calls.at(-1).options, { headers: { "Sagebrush-Grant": "g" } }), "core.invoke: a raw body and its headers, passed as they are");
}
{
  const { w, calls, callbacks, unregistered } = internals();
  const seen = [];
  const un = await tauri(w).event.listen("sb-disk-changed", (ev) => seen.push(ev.payload));
  const l = calls.at(-1);
  ok(l.cmd === "plugin:event|listen" && l.args.event === "sb-disk-changed" && same(l.args.target, { kind: "Any" }) && typeof l.args.handler === "number", "event.listen: Tauri's listen, for any target, with the handler's callback id");
  callbacks.get(l.args.handler)({ event: "sb-disk-changed", id: 41, payload: { from: "main" } });
  ok(same(seen, [{ from: "main" }]), "event.listen: an event reaches the handler");
  await un();
  ok(same(unregistered, [["sb-disk-changed", 41]]) && same(calls.at(-1), { cmd: "plugin:event|unlisten", args: { event: "sb-disk-changed", eventId: 41 } }), "event.listen's unlisten: the listener dropped here and in the app");
}
{
  const { w, calls } = internals({ label: "doc-3" });
  const win = tauri(w).window.getCurrentWindow();
  await win.setTitle("a.ipynb — Sagebrush");
  ok(win.label === "doc-3" && same(calls.at(-1), { cmd: "plugin:window|set_title", args: { label: "doc-3", value: "a.ipynb — Sagebrush" } }), "window.getCurrentWindow().setTitle: this window's title");
}
{
  // (a phone's page: the global, with its plugins, used as it is)
  const global = { core: { invoke: async () => "phone" }, fs: {}, dialog: {} };
  const t = tauri({ __TAURI__: global, __TAURI_INTERNALS__: internals().w.__TAURI_INTERNALS__ });
  ok(t === global, "a phone's page: its window.__TAURI__ as it is");
}
{
  // (outside the apps: the site, the CLI's page; and internals without an invoke)
  ok(tauri({}) === null && !inApp({}), "no app: none");
  ok(tauri({ __TAURI_INTERNALS__: {} }) === null && tauri({ __TAURI_INTERNALS__: { invoke: "x" } }) === null, "internals without an invoke: none");
}
{
  const { w } = internals();
  ok(desktopApp({ ...w, __SB_DESKTOP_APP__: true }) && !desktopApp(w) && !desktopApp({ __SB_DESKTOP_APP__: true }) && !desktopApp({ ...w, __SB_DESKTOP_APP__: "true" }), "the desktop app's flag: the IPC and __SB_DESKTOP_APP__ === true, both");
  ok(desktopApp({ __TAURI__: { core: {} }, __SB_DESKTOP_APP__: true }), "the desktop app's flag with the global too (the page's tests give it so)");
}

console.log(failures ? `${failures} failed` : "test-tauri-ipc: all passed");
process.exit(failures ? 1 : 0);
