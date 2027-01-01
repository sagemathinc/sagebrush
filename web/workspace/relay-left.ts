// After a browser is removed from My files, or an account recovered: the relay tokens and keys that the account still has. With
// one of them a computer is reached through this site without a sign-in, so whoever had that browser may have made one, and
// neither the removal nor the end of the sign-ins takes it back. A part of the keys' dialogs (my-files-keys-ui.ts), and of the
// Sync panel's (sync-e2e-panel.ts).
//
// - All of them are listed, newest first, each with Remove. Those made since the day the person last had that device (from its
//   first moment, where they are) are marked, once they say which day that was; before, each says that it isn't known. Nothing is
//   ever chosen or removed without a press.
// - A computer hears by its token that a browser was removed. While it hasn't said that it did, the token's Remove says so first.
// - A list that can't be read is said to be so. Only a site without a relay, or one closed to this account, shows nothing.
import { accountHash } from "../sync-protocol/protocol";
import { e2eAccountOf } from "./e2e-here";
import { BROWSERS_RUN } from "./hostlink/drop-at";
import { hostRecords } from "./hostlink/hosts";

/** (times in seconds, as the site has them; `key`: a computer's key, not a token) */
export type Left = { id: string; label: string; created: number; last_used: number | null; key: boolean; host: string | null; /** the sign-in it was made by: when that began, and which browser it said it was; null: from before that was kept */ signed_in: number | null; browser: string | null };
type Kids = (Node | string)[];
/** `name`: the browser that was removed; `hears`: whether a computer still has to hear of a removal (null: which one isn't known);
 *  `since`: the day the person said before (computers-left.ts), as an <input type=date> has it. */
export type About = { name?: string; hears?: (host: string | null) => boolean; since?: string };
/** What it needs of a dialog (my-files-keys-ui.ts Box). */
export type Asker = { name(title: string): void; ask(kids: Kids, buttons: { label: string; primary?: boolean }[], o?: { escape?: boolean }): Promise<string>; say(kids: Kids): void };

/** The button of a list of browsers that keeps them all, after a recovery. */
export const KEEP_ALL = "I still have all of these";
/** After a removal: what was given out before goes on until it runs out. */
export const STILL_READS = "It may still read your files for up to 15 minutes.";
/** Said before a recovery code is used: by design a code alone opens no computer. */
export const CODE_OPENS = "It opens your files, but not your computers: to get back into those, make a new link on each. How is said after this.";
/** Every word of it. */
const WORDS = {
  title: "Relay tokens and keys",
  what: "With one of these, your computers are reached through Sagebrush without signing in.",
  who: (name?: string) => `Whoever had ${name ? `“${name}”` : "a browser of yours"} may have made one. Remove those you don't know.`,
  since: "Made since then",
  unknown: "We can't tell if it was made since",
  count: (n: number) => (n === 0 ? "None was made since then." : `${n} ${n === 1 ? "was" : "were"} made since then.`),
  deaf: (known: boolean) => `${known ? "This computer" : "That computer, if it hasn't heard it yet,"} won't hear any more that the browser was removed. Run this there first:`,
  older: "An older one may have been seen on that device too.",
  sure: "A computer that uses it can't be reached through Sagebrush until you connect it again.",
  failed: "That didn't work. Try again.",
  unread: "Your relay tokens and keys couldn't be looked at. Whoever had that browser may have made one, and your computers can be reached with it.",
  other: "Another account is signed in to this browser now. Reload this page.",
};

/** Asked once, above whichever of the two lists comes first. */
export const whenWords = (name?: string) => (name ? "When did you last have it?" : "If you lost one, when did you last have it?");

const BASE = "/api/relay/v1/";
const call = (path: string, body?: object) => fetch(BASE + path, { credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000),
  ...(body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
const text = (x: unknown): x is string => typeof x === "string";

/** One of the two lists; null: this site has no relay, or none for this account. */
async function read(what: "tokens" | "keys"): Promise<{ rows: Record<string, unknown>[]; account: unknown } | null> {
  const r = await call(what);
  if (r.status === 404 || r.status === 403) return null;
  const a = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  // (its tables aren't made yet, so there is nothing in them)
  if (r.status === 503 && a?.error === "the relay isn't ready on this site yet") return null;
  // (a site without a relay may answer any path with its page)
  if (r.status === 200 && !/^application\/json\b/.test(r.headers.get("content-type") ?? "")) return null;
  const rows = a?.[what];
  if (r.status !== 200 || !Array.isArray(rows)) throw new Error(`relay ${what}: ${r.status}`);
  return { rows, account: a?.account };
}
/** What the account still has, newest first. `id`: the account, as its keys name it. */
export async function relayLeft(id: string): Promise<Left[]> {
  const [tokens, keys] = await Promise.all([read("tokens"), read("keys")]);
  if (text(keys?.account) && e2eAccountOf(await accountHash(keys.account)) !== id) throw Object.assign(new Error("other account"), { code: "other_account" });
  const of = (l: Record<string, unknown>[], key: boolean): Left[] => l.filter((t) => text(t?.id) && !t.revoked).map((t) => ({ id: t.id as string, label: text(t.label) ? t.label : "", created: Number(t.created) || 0, last_used: Number(t.last_used) || null, key, host: text(t.last_host) ? t.last_host : null, signed_in: Number(t.signed_in) || null, browser: text(t.browser) ? t.browser.replace(/\p{C}/gu, "").slice(0, 60) : null }));
  return [...of(tokens?.rows ?? [], false), ...of(keys?.rows ?? [], true)].sort((a, b) => b.created - a.created);
}
/** Whether it's gone, by the site's own word. */
async function end(t: Left): Promise<boolean> {
  try {
    const r = await call(t.key ? "keys/remove" : "tokens/revoke", { id: t.id }), a = (await r.json()) as { ok?: unknown; error?: unknown };
    // (no such token: removed in another tab)
    return r.status === 200 ? a?.ok === true : r.status === 404 && a?.error === "no such token";
  } catch { return false; }
}
/** The day an <input type=date> says, from its first moment here, in seconds; null: none. */
export function dayOf(value: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() / 1000 : null;
}

const CSS = `
.rl-bad { color: var(--err, #a33); }
.rl-small { font-size: 13px; opacity: .8; }
.rl-when { display: block; margin: 0 0 8px; }
.rl-list { display: flex; flex-direction: column; gap: 6px; margin: 0 0 10px; max-height: 45vh; overflow: auto; }
.rl-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; padding: 8px 10px; border: 1px solid var(--line, #d4d4cb); border-radius: 8px; }
.rl-row > * { grid-column: 1; }
.rl-row b { font-weight: 600; overflow-wrap: anywhere; }
.rl-row small { opacity: .8; }
.rl-row small.rl-bad { opacity: 1; }
.rl-row pre { margin: 6px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; user-select: all; }
.rl-row > span { grid-area: 1 / 2 / span 3; display: flex; gap: 6px; }
`;
export const h = <T extends HTMLElement>(tag: string, props: Record<string, unknown> = {}, ...kids: Kids): T => { const e = Object.assign(document.createElement(tag), props) as T; e.append(...kids); return e; };
export const p = (textContent: string, className = "") => h("p", { textContent, className });
export const day = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** One line of a list: what it is, a mark, and Remove, which asks once more in its place. `sure`: what is said then; `end`: does it,
 *  and says what was left undone, or "" once it's gone; `done`: what the line says from then on. */
export function removable(o: { name: string; about: string; sure: () => Kids; end: (() => Promise<string>) | null; done: string }) {
  const small = h("small", { textContent: o.about }), mark = h("small"), acts = h("span");
  let gone = false;
  const button = (label: string, onclick: () => void) => h<HTMLButtonElement>("button", { type: "button", textContent: label, ariaLabel: `${label} ${o.name}, ${o.about}`, onclick });
  const calm = (said = o.about) => { small.replaceChildren(said); if (o.end) acts.replaceChildren(remove); };
  const remove = button("Remove", () => {
    small.replaceChildren(...o.sure());
    const keep = button("Keep", () => { calm(); remove.focus(); }), yes = button("Remove it", async () => {
      keep.disabled = yes.disabled = true;
      const left = await o.end!();
      if (left) return calm(left);
      gone = mark.hidden = true;
      small.replaceChildren(o.done);
      acts.replaceChildren();
    });
    acts.replaceChildren(keep, yes);
    keep.focus();
  });
  calm();
  return { row: h("div", { className: "rl-row" }, h("b", { textContent: o.name }), small, mark, acts),
    mark: (said: string, bad = false) => { mark.textContent = said; mark.className = bad ? "rl-bad" : ""; mark.hidden = gone || !said; } };
}
function rowOf(t: Left, hears: boolean) {
  const line = removable({ name: (t.host && hostRecords().find((r) => r.id === t.host)?.name) || t.label || t.id,
    about: `${t.key ? "key" : "token"} · made ${day(t.created)} ${t.browser ? `by ${t.browser}${t.signed_in ? `, signed in ${day(t.signed_in)}` : ""}` : "by an unknown browser"} · ${t.last_used ? `last used ${day(t.last_used)}` : "not used yet"}`,
    sure: () => [WORDS.sure, ...(hears ? [" " + WORDS.deaf(t.host !== null), h("pre", { textContent: BROWSERS_RUN })] : [])],
    end: async () => ((await end(t)) ? "" : WORDS.failed), done: "Removed" });
  return { row: line.row, mark: (from: number | null) => {
    const since = from !== null && t.created >= from;
    line.mark(from === null ? WORDS.unknown : since ? WORDS.since : "", since);
    return since;
  } };
}

export const styled = () => { if (!document.getElementById("rl-css")) document.head.append(h("style", { id: "rl-css", textContent: CSS })); };

/** Asks about them in the dialog `b`, where there are any. */
export async function askRelayLeft(b: Asker, id: string, { name, hears = () => false, since = "" }: About = {}): Promise<void> {
  let left: Left[] | null = null;
  while (!left) {
    b.say([p("One moment…", "rl-small")]);
    try { left = await relayLeft(id); } catch (e) {
      console.warn("relay: tokens", e);
      styled();
      b.name(WORDS.title);
      const other = (e as { code?: string }).code === "other_account";
      if ((await b.ask([p(WORDS.unread, "rl-bad"), ...(other ? [p(WORDS.other)] : [])], [{ label: "Try again" }, { label: "Go on", primary: true }], { escape: false })) === "Go on") return;
    }
  }
  if (!left.length) return;
  styled();
  const rows = left.map((t) => rowOf(t, hears(t.host))), count = p("", "rl-small"), date = h<HTMLInputElement>("input", { type: "date", value: since });
  count.setAttribute("role", "status");
  const marks = () => {
    const from = dayOf(date.value), n = rows.filter((r) => r.mark(from)).length;
    count.textContent = from === null ? "" : `${WORDS.count(n)} ${WORDS.older}`;
  };
  date.oninput = marks;
  marks();
  b.name(WORDS.title);
  await b.ask([p(WORDS.what), p(WORDS.who(name)), h("label", { className: "rl-when" }, whenWords(name), " ", date), count, h("div", { className: "rl-list" }, ...rows.map((r) => r.row))], [{ label: "Done", primary: true }], { escape: false });
}

type Dev = { device: { id: string; name: string; by?: string | null } };
/** Who let whom in, by the account's own record of its browsers. `all`: the removed ones too. */
export function letIn(all: Dev[]) {
  const of = new Map(all.map((x) => [x.device.id, x.device]));
  /** whether `id` was let in, at any remove, by one of `ids` */
  const under = (id: string, ids: ReadonlySet<string>): boolean => {
    for (let by = of.get(id)?.by, n = 0; by && n <= of.size; by = of.get(by)?.by, n++) if (ids.has(by)) return true;
    return false;
  };
  return {
    under,
    by: (id: string) => { const x = of.get(of.get(id)?.by ?? ""); return x ? `let in by “${x.name}”` : ""; },
  };
}
/** Of browsers that stay, though one that goes let them in. `gone`: it's removed already. */
export const alsoIn = (names: string[], gone = false) => `${names.map((n) => `“${n}”`).join(", ")} ${names.length === 1 ? "was" : "were"} let in by ${gone ? "it, and can still open your files" : "one that you're removing"}. If you don't know ${names.length === 1 ? "it" : "them"}, remove ${names.length === 1 ? "it" : "them"} too.`;

/** The last word after a recovery: which of the account's other browsers and devices stay, by name. */
export async function askStay(b: Asker, k: { devices(): Promise<{ current: boolean; device: { name: string } }[]> }): Promise<void> {
  const stay = (await k.devices().catch((e) => { console.warn("keys: devices", e); return []; })).filter((x) => !x.current);
  if (!stay.length) return;
  styled();
  b.name("These can still open your files");
  await b.ask([h("div", { className: "rl-list" }, ...stay.map((x) => h("div", { className: "rl-row" }, h("b", { textContent: x.device.name }))))], [{ label: "Go on", primary: true }], { escape: false });
}
