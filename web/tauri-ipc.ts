// The app's IPC, for this site's own modules only: what they called window.__TAURI__ before.  The desktop app no
// longer puts that global in its pages (tauri.conf.json withGlobalTauri: false): a page's script reaches the app
// through this module, which builds the three parts it uses (core.invoke, event.listen, window.getCurrentWindow) on
// Tauri's own __TAURI_INTERNALS__, as @tauri-apps/api does.  That object is in every page of the app whatever the
// setting, so this is no boundary in itself: what a page may call is the capability's (app/src-tauri/capabilities,
// for the page's exact origin only, src/nav.rs), each command's own checks, and the page's CSP, which keeps any script
// but this site's own from running at all (tauri.conf.json, web/csp-policy.mts appPolicy).
// The phone apps keep the global (tauri.android.conf.json, tauri.ios.conf.json: their pages use the fs and dialog
// plugins' parts of it): where it is there it is used as it is.  Outside the app (the site, the CLI's page): null.

export type TauriEvent = { event: string; id: number; payload: any };
export type Tauri = {
  core: { invoke: (cmd: string, args?: any, options?: any) => Promise<any> };
  event: { listen: (event: string, handler: (ev: TauriEvent) => void) => Promise<() => Promise<void>> };
  window: { getCurrentWindow: () => { label: string; setTitle: (title: string) => Promise<void> } };
  [plugin: string]: any;
};

export function tauri(w: any = globalThis): Tauri | null {
  if (w.__TAURI__) return w.__TAURI__;
  const i = w.__TAURI_INTERNALS__;
  if (!i || typeof i.invoke !== "function") return null;
  const invoke = (cmd: string, args?: any, options?: any) => i.invoke(cmd, args, options);
  const label = () => i.metadata?.currentWebview?.label ?? i.metadata?.currentWindow?.label ?? "main";
  return {
    core: { invoke },
    event: {
      listen: (event, handler) =>
        invoke("plugin:event|listen", { event, target: { kind: "Any" }, handler: i.transformCallback(handler) }).then((id: number) => async () => {
          w.__TAURI_EVENT_PLUGIN_INTERNALS__?.unregisterListener?.(event, id);
          await invoke("plugin:event|unlisten", { event, eventId: id });
        }),
    },
    window: { getCurrentWindow: () => ({ label: label(), setTitle: (title: string) => invoke("plugin:window|set_title", { label: label(), value: title }) }) },
  };
}

// Whether this page is in one of the apps (the desktop's or a phone's).
export const inApp = (w: any = globalThis) => tauri(w) !== null;
