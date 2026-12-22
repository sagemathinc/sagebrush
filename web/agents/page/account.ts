// The Agents page (web/agents/page.ts): the account at the sidebar's foot (William, Dec 19: "as ChatGPT, Claude and
// CoCalc have it"): Sign in, or the account's initial with its menu; hidden where the site has no accounts. The control
// itself is the notebook page's and the board's (web/workspace/account.ts); only its place differs: here its menu opens
// upward (index.html's shell block).
import { mountAccount } from "../../workspace/account";
import { setAccount } from "./my-files";

let mounted = false, signedInName: string | null = null;
/** The account in the sidebar's foot (#acctslot), once. */
export function mountSideAccount() {
  const slot = document.getElementById("acctslot");
  if (mounted || !slot) return;
  mounted = true;
  // (signed in: My files for that account, where the site has it (page/my-files.ts))
  void mountAccount(slot).ready.then((a) => { signedInName = a.state === "in" ? a.name : null; if (a.state === "in" && a.id) setAccount(a.id); }, () => {});
}
/** The signed-in person's name as the account shows it, or null (not signed in, or not known yet): who an agent's
 *  changes are for, in history (S6). */
export const personName = () => signedInName;
