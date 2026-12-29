// The Agents page (web/agents/page.ts): this browser's chats are each account's own (agent-chat/chat-space.ts), and the page
// has those of whoever was signed in as it began. As that changes, here or in another tab, they are shut at once: out of
// sight, their turns stopped, what came of them and what is typed kept with them. Then the page loads again, with the chats
// of whoever is in now. Where something here would be lost by that (the page would ask first), it stays, the chats out of
// sight, till the same account is in again. Nothing is deleted, and no answer from the site shuts nothing.
import { signInUrl } from "../../share-client/upload";
import { inDoubt, signOutWaits } from "../../workspace/hostlink/sign-out";
import { OF_KEY, askWhose, hadBefore, sayTheirs, shutHere, spaceNow } from "../../workspace/agent-chat/chat-space";
import { space, unsure } from "../../workspace/agent-chat/page-space";
import { fromBefore, recsOf } from "../../workspace/agent-chat/thread-store";
import { SIGNED_IN_EVENT, SIGNED_IN_KEY, signedInHere } from "../../workspace/signed-in";
import { asks } from "./afresh";
import { loadAgain } from "./chats-at";
import { watchFirst } from "./chats-first";
import { $, toast } from "./dom";
import { flushDrafts, goAlong } from "./drafts";
import { hooks } from "./hooks";
import { over } from "./left";
import { chatStore, current, session, state } from "./session";
import { openArtifact } from "./state";
import { sayTitle } from "./sidebar";
import { keepTyped } from "./signed-out";
import { uiNext } from "./ui-flag";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const signIn = () => el("a", { href: signInUrl(location.pathname + location.search), textContent: "Sign in" });
let shut = false;

async function follow(): Promise<void> {
  if (over || !chatStore) return;
  const same = spaceNow() === space;
  if (same === !shut) return void line();
  shut = !same;
  document.body.classList.toggle("chats-shut", shut);
  // (what a chat made, beside it, is the chat's own; a file open there stays, for what isn't saved in it)
  document.body.classList.toggle("chats-shut-beside", shut && !!current().artifacts.some((a) => a.id === openArtifact && a.path === undefined));
  $("#chats-shut")?.remove();
  if (!shut) { sayTitle(); session.goOnAll(); return; }
  sayTitle();
  // (the words first: a turn may take a moment to stop)
  if (signedInHere() && unsure) goAlong();
  // (those for a computer's chats are said once the page is here again: signed-out.ts)
  if (signedInHere() === "") keepTyped();
  flushDrafts();
  await session.pause();
  chatStore.save(state);
  await chatStore.flush().catch(() => {});
  // (a sign-out under way, known to be one a moment later: loading again would cut off what it asks the site. Where it fails,
  //  the same account is in still; so it may be where the site has named another one only once)
  do { await new Promise((r) => setTimeout(r, 100)); if (!shut || over) return; } while (signOutWaits() || inDoubt());
  // (the question whether to pair with a link just opened is for whoever is here, and that link is in no address any more;
  //  and whatever was open as it became known at all who is in: answered first)
  while (signedInHere() && document.querySelector(unsure ? "dialog[open]" : "dialog[open] #sb-pair-t")) { await new Promise((r) => setTimeout(r, 300)); if (!shut || over) return; }
  if (!asks()) return void loadAgain();
  const a = signIn();
  // (in a tab of its own: what isn't saved is in this one alone)
  a.target = "_blank";
  $("main").prepend(el("div", { id: "chats-shut", role: "status" }, ...(signedInHere() ? ["Another account is signed in now. The chats here are shut, and nothing of them is lost. Something in this page isn't saved: save or copy it, then reload the page."] : ["You are signed out. The chats here are shut, and nothing of them is lost. ", a, " to go on. Something in this page isn't saved, so it stays open."])));
}

// ---- chats from before there were several stores (chat-space.ts, "?"): asked once, never given to anybody by itself. Where
// they are left, one line says that they're here, with the same way to have them.
const LEFT = "sagebrush-agents-chats-left";
let before: { n: number; from: number; to: number } | null = null, looking = false;
const left = (): boolean => { try { return (localStorage.getItem(LEFT) ?? "").split(" ").includes(signedInHere() || "-"); } catch { return false; } };
function look() {
  if (looking || before) return;
  looking = true;
  fromBefore().then((b) => { before = b; line(); }, () => { setTimeout(() => { looking = false; }, 5000); });
}
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
function question(b: NonNullable<typeof before>): HTMLElement[] {
  const one = b.n === 1, dates = !b.to ? "" : day(b.from) === day(b.to) ? ` (${day(b.to)})` : ` (${day(b.from)} to ${day(b.to)})`;
  const mine = el("button", { type: "button", textContent: one ? "It's mine" : "They're mine" });
  // (the page loads again with them, and those made since come along: bring)
  mine.onclick = () => { flushDrafts(); if (sayTheirs()) void follow(); else toast("This browser's storage is full, so this couldn't be kept. Nothing was changed."); };
  if (left()) return [el("p", {}, `${one ? "1 chat" : `${b.n} chats`} from before${dates} ${one ? "is" : "are"} still in this browser, and not shown. `, mine)];
  // (first, and the one that stands out: the usual browser has one person, who meets this with an empty list. Nothing is taken
  //  without the press)
  mine.className = "primary";
  const leave = el("button", { type: "button", textContent: one ? "Leave it" : "Leave them" });
  leave.onclick = () => { try { localStorage.setItem(LEFT, `${localStorage.getItem(LEFT) ?? ""} ${signedInHere() || "-"}`.trim()); } catch {} line(); };
  return [el("p", {}, one ? `1 chat in this browser is from before${dates}. Is it yours?` : `${b.n} chats in this browser are from before${dates}. Are they yours?`), el("p", {}, mine, " ", leave)];
}
/** What the account's own store had before the first one was said to be its, brought along. They stay there too, so that
 *  nothing is lost where this is cut short; those brought already are known by their time. */
async function bring(): Promise<void> {
  const had = chatStore && hadBefore(space), KEY = "sagebrush-agents-chats-joined";
  if (!had) return;
  const since = (() => { const [of, at] = (localStorage.getItem(KEY) ?? "").split(" "); return of === had ? Number(at) || 0 : 0; })();
  const recs = (await recsOf(had)).filter((r) => r.at > since);
  if (!recs.length) return;
  await chatStore!.join(recs);
  if (chatStore!.failures || chatStore!.kind === "local") return;
  localStorage.setItem(KEY, `${had} ${Math.max(...recs.map((r) => r.at))}`);
}

/** Under the list: chats that are here and not shown, and why. */
function line() {
  const ask = askWhose() && !shut;
  if (ask) look();
  const q = ask && before?.n ? before : null;
  const held = chatStore?.held.size ?? 0, why = shutHere(), at = $("#threads"), key = `${held} ${why} ${q?.n ?? 0} ${left()}`;
  let n = document.querySelector<HTMLElement>("#chats-more");
  if (!held && !why && !q) return n?.remove();
  if (!n) at.after((n = el("div", { id: "chats-more" })));
  if (n.dataset.of === key) return;
  n.dataset.of = key;
  n.replaceChildren(...(why === "account" ? [el("p", {}, signIn(), " to see your chats. Nothing of them is lost.")] : why === "all" ? [el("p", { textContent: "More than one account was signed in here, so the chats in this browser are shown whoever is in." })] : why ? [el("p", { textContent: "Chats you made signed out are shown when you're signed out." })] : []));
  if (q) n.append(...question(q));
  if (!held) return;
  const show = el("button", { type: "button", textContent: "Show them" });
  show.onclick = () => { show.disabled = true; chatStore!.takeHeld().then(line, () => { show.disabled = false; toast("They couldn't be opened now. Try again."); }); };
  n.append(el("p", {}, `${held === 1 ? "1 chat was" : `${held} chats were`} written in a tab with an older version of this page, and may be somebody else's. `, show));
}

export function watchChats(): void {
  if (!uiNext() || !chatStore) return;
  watchFirst();
  const now = () => void follow();
  addEventListener(SIGNED_IN_EVENT, now);
  addEventListener("storage", (e) => { if (e.key === SIGNED_IN_KEY || e.key === OF_KEY || e.key === null) now(); });
  // (a tab that was asleep, or one shown again: before anything is done in it)
  for (const t of ["focus", "pageshow"]) addEventListener(t, now);
  document.addEventListener("visibilitychange", now);
  hooks.sideRender.push(line);
  now();
  void bring().catch(() => {});
}
