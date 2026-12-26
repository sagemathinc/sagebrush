// The Agents page (web/agents/page.ts): the account at the sidebar's foot (William, Dec 19: "as ChatGPT, Claude and
// CoCalc have it"): Sign in across the sidebar, or the account's initial and name with its menu; hidden where the site
// has no accounts. The control itself is the notebook page's and the board's (web/workspace/account.ts), in its side
// panel form (`side`, the prototype's): its menu opens upward.
import { mountAccount } from "../../workspace/account";
import { browsersLook, myBrowsers, onMyFiles, setAccount } from "./my-files";
import { watchSignedOut } from "./signed-out";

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
  let now: { destroy(): void } | null = null;
  const read = () => {
    const m = mountAccount(slot, { side: true, beforeNavigate, stayed, browsers: myBrowsers });
    const off = onMyFiles(() => m.look(browsersLook()));
    now = { destroy: () => { off(); m.destroy(); } };
    m.look(browsersLook());
    now = { destroy: () => { off(); m.destroy(); } };
    void m.ready.then((a) => {
      signedInName = a.state === "in" ? a.name : null;
      if (a.state === "in" && a.id) setAccount(a.id, a.email);
      if (a.state !== "none") return;
      let t: ReturnType<typeof setTimeout> | null = null;
      const again = () => { if (t) clearTimeout(t); removeEventListener("online", again); off(); m.destroy(); read(); };
      addEventListener("online", again);
      t = setTimeout(again, wait);
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    }, () => {});
  };
  read();
  // (a sign-in that ends while the page is open)
  watchSignedOut(() => { now?.destroy(); read(); });
}
const RETRY_MS = 5_000, RETRY_MAX_MS = 120_000;
/** The signed-in person's name as the account shows it, or null (not signed in, or not known yet): who an agent's
 *  changes are for, in history (S6). */
export const personName = () => signedInName;
