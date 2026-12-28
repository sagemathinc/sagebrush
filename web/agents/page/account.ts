// The Agents page (web/agents/page.ts): the account at the sidebar's foot (William, Dec 19: "as ChatGPT, Claude and
// CoCalc have it"): Sign in across the sidebar, or the account's initial and name with its menu; hidden where the site
// has no accounts. The control itself is the notebook page's and the board's (web/workspace/account.ts), in its side
// panel form (`side`, the prototype's): its menu opens upward.
import { mountAccount } from "../../workspace/account";
import { olderSync } from "../../workspace/page-sync";
import { accountHash } from "../../sync-protocol/protocol";
import type { OMThread } from "../om/label";
import { openDeleteAccount } from "./delete-account";
import { browsersLook, myBrowsers, onMyFiles, setAccount } from "./my-files";
import { save, state } from "./session";
import { sideRead, watchSignedOut } from "./signed-out";
import { workspace } from "./state";

/** The notebook page (web/build.ts SITE_MOVED: /notebook where this page is the first one). */
const NOTEBOOK_PAGE = () => (location.pathname === "/" ? "/notebook" : "/");

let mounted = false, signedInName: string | null = null;
/** The account in the sidebar's foot (#acctslot), once. */
export function mountSideAccount(beforeNavigate: () => Promise<boolean>, stayed: () => void) {
  const slot = document.getElementById("acctslot");
  if (mounted || !slot) return;
  mounted = true;
  // (signed in: My files for that account, where the site has it (page/my-files.ts). The account not read (offline, or
  //  the lookup failed): read again when the browser is back online, and every so often (at most RETRY_MAX_MS apart), so
  //  My files starts once it can, with what was made here meanwhile)
  let wait = RETRY_MS;
  let now: ReturnType<typeof mountAccount> | null = null;
  /** who it names (their hash), "" nobody, null: the site said nothing; undefined: being read */
  let shows: string | null | undefined;
  const read = () => {
    shows = undefined;
    const m = (now = mountAccount(slot, { side: true, beforeNavigate, stayed, browsers: myBrowsers, deleteAccount: (o) => void openDeleteAccount(o, { threads: () => state.threads, models: () => state.threads.flatMap((t) => (t as OMThread).openModel ?? []), save }), older: () => (workspace && olderSync(workspace) ? () => void window.open(NOTEBOOK_PAGE(), "_blank", "noopener") : null) }));
    m.look(browsersLook());
    void m.ready.then((a) => {
      signedInName = a.state === "in" ? a.name : null;
      if (a.state === "in" && a.id) setAccount(a.id, a.email);
      void (async () => {
        const who = a.state === "out" ? "" : a.state === "in" && a.id ? await accountHash(a.id) : null;
        if (now === m) { shows = who; sideRead(); }
      })();
      if (a.state !== "none" || now !== m) return;
      let t: ReturnType<typeof setTimeout> | null = null;
      const again = () => { if (t) clearTimeout(t); removeEventListener("online", again); if (now === m) { m.destroy(); read(); } };
      addEventListener("online", again);
      t = setTimeout(again, wait);
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    }, () => {});
  };
  read();
  onMyFiles(() => now?.look(browsersLook()));
  // (a sign-in that ends while the page is open)
  watchSignedOut({ shows: () => shows, read: () => { now?.destroy(); read(); } });
}
const RETRY_MS = 5_000, RETRY_MAX_MS = 120_000;
/** The signed-in person's name as the account shows it, or null (not signed in, or not known yet): who an agent's
 *  changes are for, in history (S6). */
export const personName = () => signedInName;
