// The Agents page (web/agents/page.ts): the account at the sidebar's foot (William, Dec 19: "as ChatGPT, Claude and
// CoCalc have it"): Sign in across the sidebar, or the account's initial and name with its menu; hidden where the site
// has no accounts. The control itself is the notebook page's and the board's (web/workspace/account.ts), in its side
// panel form (`side`, the prototype's): its menu opens upward.
import { mountAccount } from "../../workspace/account";
import { olderSync } from "../../workspace/page-sync";
import { accountHash } from "../../sync-protocol/protocol";
import type { OMThread } from "../om/label";
import { bringers, foldersAway } from "./away-browser";
import { openDeleteAccount } from "./delete-account";
import { codeReady } from "./host-drive";
import { browsersLook, myBrowsers, onMyFiles, setAccount } from "./my-files";
import { openBringBack } from "./put-away";
import { save, state } from "./session";
import { sideRead, watchSignedOut } from "./signed-out";
import { openSettings, settingsInMenu } from "./settings";
import { openAbout } from "./about";
import { workspace } from "./state";

/** The notebook page (web/build.ts SITE_MOVED: /notebook where this page is the first one). */
const NOTEBOOK_PAGE = () => (location.pathname === "/" ? "/notebook" : "/");

let mounted = false, signedInName: string | null = null;
/** The account in the sidebar's foot (#acctslot), once. */
export function mountSideAccount(beforeNavigate: () => Promise<boolean>, stayed: () => void) {
  const slot = document.getElementById("acctslot");
  if (mounted || !slot) return;
  mounted = true;
  let now: ReturnType<typeof mountAccount> | null = null;
  /** who it names (their hash), "" nobody, null: the site said nothing, or only what is older than what is known here, so it's
   *  read again by and by (signed-out.ts); undefined: being read */
  let shows: string | null | undefined;
  const read = () => {
    shows = undefined;
    const m = (now = mountAccount(slot, { side: true, beforeNavigate, stayed, browsers: myBrowsers, settings: (b) => openSettings(() => b), about: (b) => openAbout(() => b), deleteAccount: (o) => void openDeleteAccount(o, { threads: () => state.threads, models: () => state.threads.flatMap((t) => (t as OMThread).openModel ?? []), save, code: codeReady, away: async () => { const names = await foldersAway(); return { names, back: [], ...(names.length ? { more: bringers().then((l) => l.map((r) => ({ name: r.name, open: () => openBringBack(r) }))) } : {}) }; } }), older: () => (workspace && olderSync(workspace) ? () => void window.open(NOTEBOOK_PAGE(), "_blank", "noopener") : null) }));
    m.look(browsersLook());
    void m.ready.then((a) => {
      if (now !== m) return;
      settingsInMenu(a.state === "in");
      signedInName = a.state === "in" ? a.name : null;
      if (a.state === "in" && a.id) setAccount(a.id, a.email);
      void (async () => {
        const who = a.state === "out" ? "" : a.state === "in" && a.id && !a.older ? await accountHash(a.id) : null;
        if (now === m) { shows = who; sideRead(); }
      })();
    }, () => { if (now === m) settingsInMenu(false); });
  };
  read();
  onMyFiles(() => now?.look(browsersLook()));
  // (a sign-in that ends while the page is open)
  watchSignedOut({ shows: () => shows, named: () => signedInName !== null, read: () => { now?.destroy(); read(); } });
}
/** The signed-in person's name as the account shows it, or null (not signed in, or not known yet): who an agent's
 *  changes are for, in history (S6). */
export const personName = () => signedInName;
