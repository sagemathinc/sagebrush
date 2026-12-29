// The Agents page (web/agents/page.ts): the page loads again as the chats of another store are to be shown (chats-shut.ts,
// signed-out.ts), and once more as these are back. The chat shown and its tab in front are kept for that, in this tab.
import { loadAgain as load } from "../../workspace/account";
import { space } from "../../workspace/agent-chat/page-space";
import { CHATS_AT } from "../../workspace/hostlink/sign-out";
import { fileMode } from "./home";
import { current, state } from "./session";
import { openArtifact, setOpenArtifact } from "./state";

const AT = CHATS_AT + space;
/** Loaded again. The address says a chat without naming one of these: that is the current one, whichever chats the next page
 *  has. (One on a computer stays named: it's in none of the stores, and the next page finds whether it is for who is in.) False: a dialog stays till the person has read it, and the page is loaded again as
 *  that closes (workspace/account.ts). */
export function loadAgain(): boolean {
  try { sessionStorage.setItem(AT, JSON.stringify({ id: state.current, art: fileMode ? null : openArtifact })); } catch {}
  const u = new URL(location.href), named = u.searchParams.get("chat");
  if (named && state.threads.some((t) => t.id === named)) { u.searchParams.set("chat", ""); for (const k of ["msg", "task"]) u.searchParams.delete(k); history.replaceState(history.state, "", u); }
  return load();
}
/** The tab in front as it was, once the page has opened at its chat. */
export function backAt() {
  try {
    const v = JSON.parse(sessionStorage.getItem(AT) ?? "null");
    sessionStorage.removeItem(AT);
    if (v && state.current === v.id && !fileMode && current().artifacts.some((a) => a.id === v.art)) setOpenArtifact(v.art);
  } catch {}
}
