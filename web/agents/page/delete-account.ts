// "Delete account…", last in the account's menu at the sidebar's foot (web/workspace/account.ts): what goes, what stays and
// that it can't be undone, in words; a phrase to type; then the site is asked (POST /api/share/delete-account,
// web/cloud/share/server.ts). The site wants a sign-in of the last minutes: without one it deletes nothing, and the dialog
// has the link that confirms it. What it says happened is only what the site answered: an answer that never came is said to
// be not known.
import type { DeleteHost } from "../../workspace/account";

export const DELETE_URL = "/api/share/delete-account";
/** what the site asks for word for word (DELETE_ACCOUNT_PHRASE there); typed here in any case */
export const PHRASE = "delete my account";
const POST_MS = 30_000;

export const TITLE = "Delete account";
export const INTRO = (email: string) => `This deletes your Sagebrush account${email ? `, ${email}` : ""}. It can't be undone: nobody can bring the account back, not Sagebrush and not support.`;
export const GOES = [
  "Everything you published. The links stop working as soon as you confirm.",
  "What Sagebrush's server keeps for you: synced files and notebooks, My files, and folders your hosts save there. This takes time: for My files more than an hour, and up to a day or two.",
  "Your hosts' connections through this site, and your relay tokens.",
  "Your sign-in, on every browser, with your name and email address.",
];
export const STAYS = [
  "Your own computers: the files and chats on them aren't touched.",
  "Files a browser keeps stay in that browser. If they belong to My files, they open only while you're signed in to this account, so not after this. Download what you want to keep first.",
  "Classes you teach here go on for their students, without your name.",
  "A record that an account was deleted, by a code that doesn't show who you are, and backups of the database until they expire.",
];
export const AFTER = "You can sign up again with the same address. That makes a new, empty account.";
export const TYPE = `Type “${PHRASE}” to confirm.`;
export const SIGN_IN = "Nothing is deleted yet. First confirm that it's you by signing in again (this opens a new tab). Then choose Delete account here again.";
export const CONFIRM_IT = "Confirm it's you";
export const EDITS = "Some changes on this page aren't saved, so nothing was deleted.";
export const SIGNED_OUT = "This browser isn't signed in any more. Reload the page. If you can sign in, the account wasn't deleted.";
export const OTHER = "Another account is signed in to this browser now, so nothing was deleted. Reload the page to see which.";
export const REFUSED = "The site didn't delete anything. Try again later.";
export const UNKNOWN = "The site didn't answer, so it isn't known whether the account was deleted. Reload the page: if you're still signed in, it wasn't.";
export const DONE = "Your account is closed. You're signed out everywhere, and your links have stopped working. What the server kept for you is being deleted, which can take a day or two. If a part can't be deleted yet, the site tries again every day until it is.";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const typed = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase() === PHRASE;

type Answer = "done" | "sign_in" | "signed_out" | "other" | "refused" | "unknown";
async function ask(account: string): Promise<Answer> {
  try {
    const r = await fetch(DELETE_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: PHRASE, account }), signal: AbortSignal.timeout(POST_MS) });
    if (r.ok) return "done";
    if (r.status === 401) return ((await r.json().catch(() => null)) as { error?: unknown } | null)?.error === "fresh_auth_required" ? "sign_in" : "signed_out";
    return r.status === 409 ? "other" : r.status >= 500 ? "unknown" : "refused";
  } catch {
    return "unknown";
  }
}
const SAID = { sign_in: SIGN_IN, signed_out: SIGNED_OUT, other: OTHER, refused: REFUSED, unknown: UNKNOWN };

export function openDeleteAccount(host: DeleteHost): HTMLDialogElement {
  let busy = false, gone = false;
  const dlg = host.dialog(TITLE, () => !busy);
  const list = (items: string[]) => el("ul", { className: "sbacct-list" }, ...items.map((text) => el("li", { textContent: text })));
  const p = (text: string) => el("p", { textContent: text });
  const input = el("input", { type: "text", autocomplete: "off", spellcheck: false });
  input.setAttribute("autocapitalize", "none");
  const status = el("p", { className: "sbacct-said" }), confirmIt = el("p", { hidden: true }, el("a", { href: "/auth/login?reauth=1&return=" + encodeURIComponent(location.pathname), target: "_blank", rel: "noopener", textContent: CONFIRM_IT }));
  status.setAttribute("role", "status");
  const body = el("div", { className: "sbacct-out" }, p(INTRO(host.email)), el("h3", { textContent: "What is deleted" }), list(GOES), el("h3", { textContent: "What stays" }), list(STAYS), p(AFTER), el("label", {}, TYPE, el("br"), input));
  const cancel = el("button", { type: "button", textContent: "Cancel", className: "sbacct-plain" }), main = el("button", { type: "button", textContent: TITLE, className: "sbacct-plain sbacct-danger" });
  const foot = el("div", { className: "sbacct-foot" }, cancel, main);
  dlg.classList.add("sbacct-delete");
  dlg.tabIndex = -1;
  dlg.append(body, status, confirmIt, foot);

  const draw = () => {
    input.disabled = cancel.disabled = busy;
    main.disabled = busy || !typed(input.value);
  };
  const say = (text: string, bad = false) => {
    status.textContent = text;
    status.className = bad ? "sbacct-said sbacct-bad" : "sbacct-said";
  };
  const go = async () => {
    if (busy || !typed(input.value)) return;
    busy = true;
    confirmIt.hidden = true;
    say("Deleting your account…");
    draw();
    dlg.focus();
    let a: Answer | null = null;
    try {
      await host.leave(async () => {
        a = await ask(host.account);
        if (a !== "done") return false;
        gone = true;
        await host.forget().catch(() => {});
        return true;
      });
    } catch {
      a ??= "unknown";
    }
    busy = false;
    if (!gone) {
      say(a ? SAID[a as Exclude<Answer, "done">] : EDITS, a !== "sign_in");
      confirmIt.hidden = a !== "sign_in";
      draw();
      (a === "sign_in" ? confirmIt.querySelector("a")! : cancel).focus();
      return;
    }
    // (closing it, however, loads the page again, signed out)
    const done = el("button", { type: "button", textContent: "Done" });
    done.onclick = () => dlg.close();
    body.replaceChildren();
    say(DONE);
    foot.replaceChildren(done);
    done.focus();
  };
  input.oninput = draw;
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } };
  cancel.onclick = () => dlg.close();
  main.onclick = () => void go();
  dlg.addEventListener("close", () => { if (gone) location.reload(); });
  draw();
  dlg.showModal();
  // (read from its top, also where it is taller than the window)
  input.focus({ preventScroll: true });
  dlg.scrollTop = 0;
  return dlg;
}
