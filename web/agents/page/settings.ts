// Settings opens from the account menu or, when signed out, from the foot of the sidebar. The window is a file of its own
// (web/agents/settings/view.ts), fetched when it's first opened; here is what of the page it reads and changes.
import { onTheme, setTheme, theme } from "../../workspace/theme";
import { hostRecords } from "../../workspace/hostlink/hosts";
import { HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden } from "../../workspace/hostlink/sign-out";
import { signedInHere } from "../../workspace/signed-in";
import { DICTATION_COPY, dictationOn, onDictationChange, setDictation } from "../dictation";
import { toast } from "./dom";
import { hooks } from "./hooks";
import { onTermLook, setTermLook, termLook } from "./host-term";
import { openHostsDialog } from "./hosts";
import { fileMode, leavePlaces, overPlace } from "./home";
import { myBrowsers } from "./my-files";
import { changeOpenModel, hasOpenModel } from "./open-models";
import { NOTICES, noticeChoice } from "./notices";
import { mayUse } from "./plus-menu";
import { sideInSight } from "./side";
import { state } from "./session";
import { newChatHere } from "./sidebar";
import { dictation, hostAgents } from "./state";
import { uiNext } from "./ui-flag";

type Mod = typeof import("../settings/view");
let mod: Mod | null = null, loading: Promise<Mod | null> | null = null, open: HTMLDialogElement | null = null;
const load = () => (loading ??= (import(new URL("./settings.js", import.meta.url).href) as Promise<Mod>).then((m) => (mod = m), () => { loading = null; return null; }));
const hasHosts = () => { try { return (JSON.parse(localStorage.getItem(HOSTS_KEY) ?? "[]") as unknown[]).length > 0; } catch { return false; } };

let asked = 0;
/** whether the window that is open names any of them */
let named = false;
export async function openSettings(returnTo: () => HTMLElement | null) {
  document.body.classList.remove("nav-open");
  const mine = ++asked, m = mod ?? (await load());
  // (pressed again while it was on its way: opened once)
  if (mine !== asked || open?.open) return;
  if (!m) { toast("Settings couldn't be loaded. Check your connection, then try again.", 5000); return; }
  named = !hostsHidden() && hostRecords().length > 0;
  open = m.openSettings({
    theme: { now: theme, set: setTheme, on: onTheme },
    terminal: hasHosts() ? { now: termLook, set: setTermLook, on: (f) => { onTermLook.add(f); return () => void onTermLook.delete(f); } } : null,
    // (turned off while it listens: it stops, and what was heard is in the draft, as by its own Turn off)
    voice: dictation?.available ? { now: dictationOn, set: (on) => { if (!on) dictation.finish(); setDictation(on); }, on: onDictationChange, about: DICTATION_COPY.ask } : null,
    notices: { choice: noticeChoice, words: NOTICES },
    live: () => {
      // (at Home, on the board and on Bookmarks no chat is shown)
      const chat = fileMode || overPlace() ? null : state.current;
      return { hosts: hostsHidden() ? [] : hostRecords(), hostAgents, hostPanel: hooks.hostPanel, menu: hooks.sideMenuItems, thread: state.threads.find((t) => t.id === chat) ?? null, chat, mayUse: chat === null ? null : mayUse(),
        openModel: chat === null ? () => void newChatHere().then((made) => { if (!made) return; leavePlaces(true); void changeOpenModel(); }) : hostAgents?.has(chat) || hasOpenModel(chat) ? null : () => void changeOpenModel(), recovery: !!myBrowsers(), side: sideInSight, addHost: openHostsDialog };
    },
    changed: (f) => {
      // (the chat's header is drawn with every change of the chat shown; its agent's line comes later, with that file; the
      //  body's class says Home, and the two rows the places over the chats)
      const seen = new MutationObserver(f), on = (e: Element | null, o: MutationObserverInit) => { if (e) seen.observe(e, o); };
      hooks.headerRender.push(f);
      on(document.getElementById("agent-opts"), { childList: true, attributes: true, attributeFilter: ["hidden"] });
      on(document.body, { attributes: true, attributeFilter: ["class"] });
      for (const id of ["side-marks", "side-board"]) on(document.getElementById(id), { attributes: true, attributeFilter: ["aria-current"] });
      return () => { seen.disconnect(); hooks.headerRender.splice(hooks.headerRender.indexOf(f), 1); };
    },
  }, returnTo);
}

/** Its row at the sidebar's foot: for who has no account's menu to open it from. */
export function mountSettings() {
  const b = document.getElementById("side-settings");
  if (!b || !uiNext()) return;
  b.onclick = () => void openSettings(() => b);
  // (signed out, here or in another tab: the names of an account's computers go)
  addEventListener(HOSTS_FORGOTTEN, () => { asked++; if (named) open?.close(); });
  // Match the first paint while the account is being read.
  b.hidden = !!signedInHere();
}

/** Once the site has answered, the menu itself decides, even if the last sign-in is still remembered. */
export function settingsInMenu(shown: boolean) {
  const b = document.getElementById("side-settings");
  if (b && uiNext()) b.hidden = shown;
}
