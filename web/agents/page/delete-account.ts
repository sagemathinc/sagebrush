// "Delete account…", last in the account's menu at the sidebar's foot (web/workspace/account.ts): what goes, what stays and
// that it can't be undone (or until when it can: DeleteHost.days), in words; a phrase to type; then the site is asked (POST /api/share/delete-account,
// web/cloud/share/server.ts). The site wants a sign-in of the last minutes: without one it deletes nothing, and the dialog
// has the link that confirms it. What it says happened is only what the site itself answered, in its own JSON: an answer
// that never came, or that something else gave, is said to be not known, and nothing of this browser's goes. Notes and board
// posts that are in this browser only go with the account: the person is asked about them before the site is.
import { loadAgain, STAYS as ONLY_THEY_CLOSE, type DeleteHost } from "../../workspace/account";
import { type Closing, closingFrom, goesWords, KEEP, momentOf } from "../../workspace/account-closing";
import { forgetKey, holdWord, keyHere } from "../../workspace/closed-key";
import type { Ready } from "../../workspace/hostlink/copy-keys";
import { BACKUPS, WHAT_GOES } from "../../workspace/what-goes";
import { accountHash } from "../../sync-protocol/protocol";
import type { OMThread } from "../om/label";
import { forgetAccount, type Leave } from "../om/kept-for";

export const DELETE_URL = "/api/share/delete-account";
/** where the site says what a closing charges, for extra room used so far: closing.cents, and the tax beside it */
export const PLAN_URL = "/api/billing/plan";
/** what the site asks for word for word (DELETE_ACCOUNT_PHRASE there); typed here in any case */
export const PHRASE = "delete my account";
const POST_MS = 30_000, AWAY_MS = 15_000;

export const TITLE = "Delete account";
export const INTRO = (email: string) => `This deletes your Sagebrush account${email ? `, ${email}` : ""}. It can't be undone: nobody can bring the account back, not Sagebrush and not support.`;
export const GOES = [
  "Everything you published. The links stop working as soon as you confirm.",
  "What Sagebrush's server keeps for you: synced files and notebooks, My files, and folders your computers save there. This takes time: for My files more than an hour, and up to a day or two.",
  "Your computers' connections through this site, and your relay tokens.",
  "Your sign-in, on every browser, with your name and email address.",
  "In this browser: its list of your computers, and its copies of their chats and files and of your notes and board posts. Notes and posts that none of your computers has yet are lost.",
  "In this browser too: your keys for open models, and your answers about training on your prompts.",
];
export const STAYS = [
  "Your own computers: the files and chats on them aren't touched.",
  "The files in a browser's Files stay in that browser (notes and board posts don't). If they belong to My files, they open only while you're signed in to this account, so not after this. Download what you want to keep first.",
  "Classes you teach here go on for their students, without your name.",
  "A record that an account was deleted, by a code that doesn't show who you are. " + BACKUPS,
];
export const STAYS_DAYS = [STAYS[0], STAYS[1].replace("so not after this", "so not once it's closed, unless you keep it"), ...STAYS.slice(2)];
/** Where a closed account can be kept for some days (DeleteHost.days): what ends at once, and what is deleted only then. */
export const INTRO_DAYS = (email: string, days: number) => `This closes your Sagebrush account${email ? `, ${email}` : ""}, now. After ${days} days we delete ${WHAT_GOES}, and then nobody can bring the account back, not Sagebrush and not support. Until then you can keep it: sign in, and choose ${KEEP}.`;
export const ENDS = [
  "Everything you published. The links stop working as soon as you confirm, and stay off if you keep the account.",
  "Your computers' connections through this site, and your relay tokens. Your computers save nothing more here.",
  "Your sign-in, on every browser.",
  GOES[4], GOES[5],
];
export const LATER = [
  "What Sagebrush's server keeps for you: synced files and notebooks, My files, and folders your computers save there.",
  "Your name and email address.",
];
export const AFTER_DAYS = "If you sign up with the same address after that, you get a new, empty account.";
export const AFTER = "You can sign up again with the same address. That makes a new, empty account.";
export const TYPE = `Type “${PHRASE}” to confirm.`;
export const SIGN_IN = "Nothing is deleted yet. First confirm that it's you by signing in again (this opens a new tab). Then choose Delete account here again.";
export const CONFIRM_IT = "Confirm it's you";
export const EDITS = "Some changes on this page aren't saved, so nothing was deleted.";
export const KEPT = "Nothing was deleted. Pair a computer, or open one that is paired, and your notes and posts are copied to it.";
export const SIGNED_OUT = "This browser isn't signed in any more. Reload the page. If you can sign in, the account wasn't deleted.";
/** …where an account can be kept for some days: a closed one can be signed in to as well. */
export const SIGNED_OUT_DAYS = "This browser isn't signed in any more. Sign in again to see whether the account was closed. If it was, you can still keep it then.";
export const OTHER = "Another account is signed in to this browser now, so nothing was deleted. Reload the page to see which.";
export const REFUSED = "The site didn't delete anything. Try again later.";
export const UNKNOWN = "The site gave no clear answer, so it isn't known whether the account was deleted. Reload the page: if you're still signed in, it wasn't.";
export const DONE = "Your account is closed. You're signed out everywhere, and your links have stopped working. What the server kept for you is being deleted, which can take a day or two. If a part can't be deleted yet, the site tries again every day until it is.";
export const CLOSED = (c: Pick<Closing, "goes" | "gone">) => `Your account is closed. You're signed out everywhere, and your links have stopped working. ${goesWords(c)}. To keep it, sign in before ${momentOf(c.goes)} and choose ${KEEP}.`;
/** `cents`: without tax; `tax`: what it would be now (it's worked out anew with the bill), null: not said. */
export interface Charge { cents: number; tax: number | null }
/** What it charges: the most there is, said before the press and sent with it (`shown`); undefined: being asked, null: the site didn't say. */
export const chargeWords = (c: Charge | null | undefined): string => c === undefined ? "Looking up what is charged…" : c === null ? "The site didn't say what is charged for extra room, so the account can't be closed now."
  : `If you have a plan, it's cancelled. ${c.cents ? `At most $${(c.cents / 100).toFixed(2)} plus ${c.tax ? `tax (about $${(c.tax / 100).toFixed(2)})` : "any tax"} is charged, for extra room used so far, and nothing after that.` : "Nothing more is charged."} Keeping the account later doesn't bring the plan back by itself.`;
/** The folders that were put away: `names` null for one that this browser can't open; `back`: the computers that can bring one back now. */
export interface PutAway { names: (string | null)[]; back: Back[]; /** …asked for once the names are there, as a slow computer isn't waited for with them */ more?: Promise<Back[]> }
type Back = { name: string; open(): void };
export const AWAY = "Folders you closed";
export const AWAY_LOOKS = "Looking for folders you closed…";
export const AWAY_UNKNOWN = "It couldn't be told whether you have closed folders. If you do, the copies here may be the only ones, and they're deleted with the account.";
export const AWAY_ONLY = (n: number) => `The ${n === 1 ? "copy" : "copies"} here may be the only ${n === 1 ? "one" : "ones"} there ${n === 1 ? "is" : "are"}. ${n === 1 ? "It's" : "They're"} deleted with the account, so first open what you want to keep:`;
export const AWAY_UNNAMED = (n: number, more: boolean) => (more ? `and ${n.toLocaleString("en")} more, whose ${n === 1 ? "name" : "names"} this browser can't open` : `${n.toLocaleString("en")} ${n === 1 ? "folder, whose name" : "folders, whose names"} this browser can't open`);
export const AWAY_BACK = (name: string) => `Open on ${name}…`;
export const AWAY_WHERE = "Looking for a computer to open it on…";
export const AWAY_HOW = "To open one, use this page while it reaches one of your computers, or start Sagebrush on one.";
/** Of this browser's key of My files, once the account is closed and can still be kept. */
export const KEY_STAYS = "This browser keeps the key that opens your files, in case you keep the account. It opens nothing while you're signed out.";
export const NOT_MINE = "This isn't my computer: forget this browser now";
export const THEN_ONLY = "Then only another browser of yours or your recovery code opens your files again.";
/** …said before that where no code is saved, or that isn't known */
export const NO_CODE = "You haven't saved a recovery code. If you forget this browser and have no other one, nobody can open your files again, even if you keep the account.";
export const MAYBE_NO_CODE = "This page can't tell whether you saved a recovery code. Without one, and without another browser of yours, nobody can open your files again, even if you keep the account.";
export const SURE = "Forget it all the same";
export const FORGOTTEN = "This browser has forgotten the key.";
export const NOT_FORGOTTEN = "That didn't work: the key is still in this browser. Try again.";
export const CHANGED = "What is charged has changed since, so nothing was closed. Look at the sum again, then confirm.";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const typed = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase() === PHRASE;

type Answer = "done" | { goes: number; gone?: number; word?: string } | "changed" | "sign_in" | "signed_out" | "other" | "refused" | "unknown";
/** What the site answered. Only its own words count, {ok: true, request_id}, {ok: true, goes} (closed, and deleted from then on, in seconds) or {error}: a page of something in between (a
 *  proxy, a sign-in wall), whatever its status, says nothing about the account. */
async function ask(account: string, shown?: number): Promise<Answer> {
  try {
    const r = await fetch(DELETE_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: PHRASE, account, ...(shown === undefined ? {} : { shown }) }), signal: AbortSignal.timeout(POST_MS) });
    const j = (await r.json().catch(() => null)) as { ok?: unknown; request_id?: unknown; goes?: unknown; word?: unknown; error?: unknown; code?: unknown } | null, c = closingFrom(j);
    if (r.ok && j?.ok === true && c && !r.redirected) return { ...c, ...(typeof j.word === "string" && j.word ? { word: j.word } : {}) };
    if (r.ok) return j?.ok === true && typeof j.request_id === "string" && j.request_id.trim() !== "" && !r.redirected ? "done" : "unknown";
    if (typeof j?.error !== "string" || r.redirected) return "unknown";
    if (r.status === 401) return j.error === "fresh_auth_required" ? "sign_in" : "signed_out";
    if (r.status === 409 && j.code === "shown") return "changed";
    return r.status === 409 ? "other" : r.status >= 500 ? "unknown" : "refused";
  } catch {
    return "unknown";
  }
}
/** What closing it now charges; null: not said. A site that sells nothing charges nothing. */
async function charge(): Promise<Charge | null> {
  try {
    const r = await fetch(PLAN_URL, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(POST_MS) });
    if (r.status === 404) return { cents: 0, tax: 0 };
    const c = r.ok ? ((await r.json()) as { closing?: { cents?: unknown; tax_cents?: unknown } } | null)?.closing : null;
    const sum = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
    return sum(c?.cents) ? { cents: c.cents, tax: sum(c.tax_cents) ? c.tax_cents : null } : null;
  } catch { return null; }
}
const SAID = { changed: CHANGED, kept: KEPT, sign_in: SIGN_IN, signed_out: SIGNED_OUT, other: OTHER, refused: REFUSED, unknown: UNKNOWN };

/** `chats`: the open models of this browser's chats, which say who allowed what in them, and their save; `code`: whether the account's
 *  recovery code is saved, asked while somebody is signed in. */
export function openDeleteAccount(host: DeleteHost, chats: { threads?(): OMThread[]; models(): Leave[]; save(): void; code?(): Promise<Ready>; away?(): Promise<PutAway> }): HTMLDialogElement {
  let busy = false, gone = false, shown: Charge | null | undefined, away: PutAway | null | undefined = chats.away ? undefined : { names: [], back: [] };
  const dlg = host.dialog(TITLE, () => !busy);
  const list = (items: string[]) => el("ul", { className: "sbacct-list" }, ...items.map((text) => el("li", { textContent: text })));
  const p = (text: string) => el("p", { textContent: text });
  const input = el("input", { type: "text", autocomplete: "off", spellcheck: false });
  input.setAttribute("autocapitalize", "none");
  const status = el("p", { className: "sbacct-said" }), confirmIt = el("p", { hidden: true }, el("a", { href: "/auth/login?reauth=1&return=" + encodeURIComponent(location.pathname), target: "_blank", rel: "noopener", textContent: CONFIRM_IT }));
  status.setAttribute("role", "status");
  const costs = el("p", { className: "sbacct-costs" }), again = el("button", { type: "button", textContent: "Try again", className: "sbacct-plain" }), sum = el("div", { hidden: !host.days }, costs, again);
  costs.setAttribute("aria-live", "polite");
  const count = async () => { shown = undefined; draw(); const n = await charge(); if (dlg.open) { shown = n; draw(); } };
  again.onclick = () => void count();
  const put = el("div", { className: "sbacct-away" });
  put.setAttribute("aria-live", "polite");
  const drawAway = () => {
    if (away && !away.names.length) return void put.replaceChildren();
    const named = away?.names.filter((n) => n !== null) ?? [], other = (away?.names.length ?? 0) - named.length;
    put.replaceChildren(el("h3", { textContent: AWAY }), ...(away === undefined ? [p(AWAY_LOOKS)] : away === null ? [p(AWAY_UNKNOWN), el("button", { type: "button", className: "sbacct-plain", textContent: "Look again", onclick: () => void look() })]
      : [p(AWAY_ONLY(away.names.length)), list([...named, ...(other ? [AWAY_UNNAMED(other, named.length > 0)] : [])]), away.back.length ? el("p", {}, ...away.back.flatMap((b) => [el("button", { type: "button", className: "sbacct-plain", textContent: AWAY_BACK(b.name), onclick: () => { dlg.close(); b.open(); } }), " "])) : p(away.more ? AWAY_WHERE : AWAY_HOW)]));
  };
  /** (never waited for without an end: then it's said that it isn't known) */
  const look = async () => {
    away = undefined; drawAway(); draw();
    const a = await Promise.race([chats.away!(), new Promise<null>((r) => setTimeout(r, AWAY_MS, null))]).catch(() => null);
    if (dlg.open && !gone) { away = a; drawAway(); draw(); }
    if (!a?.more) return;
    const back = await a.more.catch(() => []);
    if (dlg.open && !gone && away === a) { away = { names: a.names, back }; drawAway(); }
  };
  const body = el("div", { className: "sbacct-out" }, ...(host.days ? [p(INTRO_DAYS(host.email, host.days)), put, el("h3", { textContent: "What ends now" }), list(ENDS), el("h3", { textContent: `What is deleted after ${host.days} days` }), list(LATER)] : [p(INTRO(host.email)), put, el("h3", { textContent: "What is deleted" }), list(GOES)]), el("h3", { textContent: "What stays" }), list(host.days ? STAYS_DAYS : STAYS), sum, p(host.days ? AFTER_DAYS : AFTER), el("label", {}, TYPE, el("br"), input));
  const cancel = el("button", { type: "button", textContent: "Cancel", className: "sbacct-plain" }), main = el("button", { type: "button", textContent: TITLE, className: "sbacct-plain sbacct-danger" });
  const foot = el("div", { className: "sbacct-foot" }, cancel, main);
  dlg.classList.add("sbacct-delete");
  dlg.tabIndex = -1;
  dlg.append(body, status, confirmIt, foot);

  const ready = () => typed(input.value) && (!host.days || !!shown) && away !== undefined;
  const draw = () => {
    input.disabled = cancel.disabled = busy;
    main.disabled = busy || !ready();
    if (host.days) { costs.textContent = chargeWords(shown); again.hidden = shown !== null; again.disabled = busy; }
  };
  const say = (text: string, bad = false) => {
    status.textContent = text;
    status.className = bad ? "sbacct-said sbacct-bad" : "sbacct-said";
  };
  /** What is said of this browser's key, and its button; a second press where nothing else may open the files. */
  const keyNode = (code: Ready): Node[] => {
    const safe = code === "ready", said = el("p"), then = p(THEN_ONLY);
    let sure = safe;
    said.setAttribute("role", "status");
    const b = el("button", { type: "button", className: "sbacct-plain", textContent: NOT_MINE, onclick: async () => {
      if (!sure) { sure = true; b.textContent = SURE; return; }
      b.disabled = busy = true;
      try { await forgetKey(host.account); said.textContent = FORGOTTEN; b.remove(); then.remove(); for (const x of about) x.remove(); foot.querySelector("button")?.focus(); }
      catch (e) { console.warn("forgetting the key:", e); said.textContent = NOT_FORGOTTEN; b.disabled = false; }
      busy = false;
    } });
    const about = [p(KEY_STAYS), ...(safe ? [] : [p(code === "no_code" || code === "unsaved" ? NO_CODE : MAYBE_NO_CODE)])];
    return [...about, el("p", {}, b), then, said];
  };
  const go = async () => {
    if (busy || !ready()) return;
    busy = true;
    // (from here it may be found in any tab that nobody is signed in: this dialog still says what happened)
    dlg.classList.add(ONLY_THEY_CLOSE);
    confirmIt.hidden = true;
    say(host.days ? "Closing your account…" : "Deleting your account…");
    draw();
    dlg.focus();
    let a: Answer | "kept" | null = null, goes: Pick<Closing, "goes" | "gone"> | null = null, key: boolean | null = false, code: Ready = "failed";
    try {
      await host.leave(async () => {
        if (!(await host.mayForget())) { a = "kept"; return false; }
        if (host.days) {
          key = await keyHere(host.account);
          if (key !== false) code = await Promise.race<Ready>([chats.code?.() ?? "failed", new Promise<Ready>((r) => setTimeout(r, 10_000, "failed"))]).catch((): Ready => "failed");
        }
        a = await ask(host.account, host.days ? shown!.cents : undefined);
        // (the site's word first: what follows takes a while)
        if (typeof a === "object") { goes = a; if (a.word && key !== false) await holdWord(host.account, a.word, a.goes); }
        else if (a !== "done") return false;
        gone = true;
        await host.forget().catch(() => {});
        if (forgetAccount(await accountHash(host.account), chats.models(), chats.threads?.())) chats.save();
        return true;
      });
    } catch {
      a ??= "unknown";
    }
    busy = false;
    if (!gone) {
      dlg.classList.remove(ONLY_THEY_CLOSE);
      say(!a ? EDITS : a === "signed_out" && host.days ? SIGNED_OUT_DAYS : SAID[a as keyof typeof SAID], a !== "sign_in" && a !== "kept");
      // (signed out meanwhile: what the site said, and no more: nothing can be asked for again from here)
      if (host.over()) {
        body.replaceChildren();
        cancel.textContent = "Close"; cancel.disabled = false;
        foot.replaceChildren(cancel);
        cancel.focus();
        return;
      }
      confirmIt.hidden = a !== "sign_in";
      if (a === "changed") void count(); else draw();
      (a === "sign_in" ? confirmIt.querySelector("a")! : cancel).focus();
      return;
    }
    const done = el("button", { type: "button", textContent: "Done" });
    done.onclick = () => dlg.close();
    body.replaceChildren();
    say(goes === null ? DONE : CLOSED(goes));
    if (goes !== null && key !== false) foot.before(...keyNode(code));
    foot.replaceChildren(done);
    done.focus();
    // (as it closes, however: signed out)
    loadAgain();
  };
  input.oninput = draw;
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } };
  cancel.onclick = () => dlg.close();
  main.onclick = () => void go();
  draw();
  dlg.showModal();
  if (host.days) void count();
  if (chats.away) void look();
  // (read from its top, also where it is taller than the window)
  input.focus({ preventScroll: true });
  dlg.scrollTop = 0;
  return dlg;
}
