// "Sign out everywhere…" in the account's menu (account.ts), its dialog: every browser signed in to the account is signed
// out, this one too. Part of sagebrush-e2e.js, so it is fetched only when chosen. The account's command-line devices
// don't use a browser's sign-in, so this alone leaves them signed in. The dialog says so, lists them, and signs them out
// only if the person asks: one with its own button, or all of them with a box that is off until ticked.
//
// Signing one out is removing it from the account's key chain, which only a browser that is one of the account's devices
// can do (DeviceKeys.removeDevice), and which needs the sign-in. So they go first, one after another, and the sign-out
// comes last. If one couldn't be removed, nothing is signed out yet: the dialog names it, and the person chooses to try
// again or to go on without it. What it says is still signed in is read from the chain again, never assumed; while that
// can't be read, the dialog says that it isn't known, and goes on saying so until it is. The keys of the account's files are
// then sealed for the devices that are left (sealAgain); until that is done, the dialog says that it isn't, and has a button.
import { accountHash } from "../sync-protocol/protocol";
import { DeviceKeys, type EpochReader } from "./e2e/device-keys";
import { copyWaitWords } from "./hostlink/copy-waits";
import { removeBrowser, sealAgain, unfinished } from "./e2e/volume-keys";
import { e2eAccountOf, here } from "./e2e-here";

export const EVERYWHERE_URL = "/auth/logout-everywhere";
const WHO_URL = "/api/share/me";
/** How long the sign-out itself may take before the dialog says it didn't finish. */
const POST_MS = 30_000;
/** How long asking who is signed in here may take: only for saying why something failed. */
const WHO_MS = 10_000;

export const TITLE = "Sign out everywhere";
export const INTRO = "This signs you out in every browser, including this one. This browser removes its copies of your computers' chats, and is no longer paired with them. Other browsers keep their copies: to remove them, open the Agents page in that browser and choose “Remove these chats from this browser”. Files already in a browser stay on that computer.";
/** (the other browsers' pairings aren't this browser's to end, nor known here) */
export const PAIRED = "If your other browsers are paired with computers of yours, they stay paired. Through this site they can't reach them until you sign in there again. A browser that is connected to a computer directly, on that same computer, stays connected until you choose Remove for it in the computer's window. A program that uses a relay token stays connected until you revoke the token.";
export const CHECKING = "Command-line devices, if you have any, stay signed in. Checking for them…";
export const STAY = "These command-line devices stay signed in:";
export const GO_TOO = "These command-line devices will be signed out too:";
export const MAYBE = "Your command-line devices couldn't be checked. These, and any added since, may still be signed in:";
export const MAYBE_ANY = "Your command-line devices couldn't be checked, so some may still be signed in.";
export const BOX = "Also sign out command-line devices";
export const GO_NOTE = "They will no longer be able to open or change your account's encrypted files. Files already on those computers stay there. To use one again, add it with a new code.";
export const NOT_HERE = "Command-line devices, if you have any, stay signed in. This browser can't list them or sign them out, because your encrypted sync isn't set up in it. Use a browser where it is.";
export const UNREAD = "Your command-line devices couldn't be checked. If you have any, they stay signed in.";
export const POST_FAILED = "Signing out didn't finish, so some browsers may still be signed in. Try again.";
export const POST_SIGNED_OUT = "This browser is already signed out. To be sure that the others are too, sign in here and choose Sign out everywhere again.";
export const POST_OTHER = "Another account is signed in to this browser now, so this didn't sign out any browser. Reload the page to see which.";
export const NONE_OUT = "This didn't sign out any command-line device.";
export const oneConfirm = (name: string) => `Sign out the command-line device “${name}”?\n\nIt will no longer be able to open or change your account's encrypted files. Files already on that computer stay there. To use it again, add it with a new code.`;
export const oneDone = (name: string) => `Signed out “${name}”.`;
const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(", ");
export const stillIn = (names: string[]) => `Still signed in: ${quoted(names)}.`;
export const unsure = (names: string[]) => (names.length ? `It isn't known whether these were signed out: ${quoted(names)}.` : "It isn't known whether all your command-line devices were signed out.");
export const KEYS_LEFT = "Nothing was changed for them: the keys of some of your files couldn't be brought along. Try again, or remove them in Browsers and recovery, in your account's menu.";
export const NOBODY_YET = "Your browsers are still signed in.";
export const MAYBE_BROWSERS = "Your browsers may still be signed in.";
export const NO_DEVICES = "No command-line device is signed in.";
export const STILL_UNREAD = "They still couldn't be checked. Try again later.";
export const DEVICES_OUT = "Your command-line devices are signed out.";
export const UNSEALED = "The removal isn't finished yet: until it is, a new browser can't open My files. Keep this page open and finish it now, or it's tried again whenever My files opens here.";
export const UNSEALED_UNSEEN = "The removal isn't finished yet, and this browser can't finish it, as it never opened My files. Open Sagebrush in one that did, and it finishes by itself.";
export const UNSEALED_UNREAD = "It couldn't be checked whether the removal is finished. Until it is, a new browser can't open My files.";
export const SEALED = "The removal is finished.";
export const FINISH = "Finish now";
export const SIGN_IN = "To sign out a command-line device, first confirm that it's you by signing in again (this opens a new tab). Then try again here.";
export const SIGN_IN_FINISH = "The removal isn't finished yet. First confirm that it's you by signing in again (this opens a new tab), then finish here.";
export const CONFIRM_IT = "Confirm it's you";

export type SignOutHost = {
  /** the signed-in account's own id */
  account: string;
  /** the account's dialog, empty but for its title; `mayClose` is asked before the person closes it */
  dialog(title: string, mayClose: () => boolean): HTMLDialogElement;
  /** runs `go` once the page's pending edits are saved, or not at all; `go` says whether the page is being left (if not,
   *  what was put away to leave it comes back) */
  leave(go: () => Promise<boolean>): Promise<void>;
  /** what this browser forgets once it is signed out (its paired hosts too, as with Sign out), without leaving the page */
  forget(): Promise<void>;
  /** what this browser does once it is signed out: forgets that, and loads the page again */
  signedOut(): Promise<void>;
};
type Cli = { id: string; name: string };
type Keys = Pick<DeviceKeys, "devices" | "removeDevice"> & EpochReader;
/** What removing devices still has to do: nothing, or something that this browser can try again or can't do; or that can't be
 *  told now. "sign_in": once the person has confirmed their sign-in. */
type Unsealed = null | "again" | "unseen" | "unread" | "sign_in" | { copies: string };
/** …that this browser can't do: `copies`, only hosts' saved copies are left, in words */
const cant = (u: Unsealed) => u === "unseen" || (typeof u === "object" && u !== null);
const seal = async (keys: Keys): Promise<Unsealed> => {
  try { if (!(await unfinished(keys)).length) return null; } catch { return "unread"; }
  const r: Awaited<ReturnType<typeof sealAgain>> = await sealAgain(keys).catch(() => ({ left: 1, why: "failed" as const }));
  if (!r.left && r.copies) return { copies: await copyWaitWords(r.copies) };
  return !r.left ? null : r.why === "unseen" || r.why === "sign_in" ? r.why : "again";
};
type Devices =
  | { kind: "checking" }
  /** no command-line devices */
  | { kind: "none" }
  /** this browser isn't one of the account's devices */
  | { kind: "elsewhere" }
  | { kind: "unread" }
  /** the devices listed; `sure`: the chain's latest reading says so. If not, it couldn't be read since something changed:
   *  these may be signed out by now, and there may be others */
  | { kind: "some"; keys: Keys; list: Cli[]; sure: boolean };

const clis = async (keys: Keys, asLoaded = false): Promise<Cli[]> => (await keys.devices({ asLoaded })).filter((d) => d.device.kind === "cli").map((d) => ({ id: d.device.id, name: d.device.name }));

/** Whether the site says that this very account (`hash`) can't have sync at all. Command-line devices it had while it was
 *  on the site's list get nothing now, but they'd work again if it were put back: whoever puts an account back looks at
 *  its key chain first (web/cloud/design/sync-server.md §11). */
async function noSync(hash: string): Promise<boolean> {
  const r = await fetch("/api/sync/v1/status", { credentials: "same-origin" });
  const s = r.status === 200 ? ((await r.json().catch(() => null)) as { available?: unknown; reason?: unknown; account?: unknown } | null) : null;
  return s?.available === false && s.reason === "not_allowlisted" && s.account === hash;
}

/** The account's command-line devices, as this browser's own check of the key chain lists them. */
async function readDevices(account: string): Promise<Devices> {
  try {
    const hash = await accountHash(account);
    const sealed = await here.sealed(hash);
    const r = await fetch("/api/sync/v1/e2e/chain?from=0", { credentials: "same-origin" });
    const body = (await r.json().catch(() => null)) as { entries?: unknown; error?: unknown } | null;
    // (404: no encrypted sync on this site; "forbidden": sync was never turned on for this account; and an account the
    // site has no sync for, whatever it answered here, as its status says)
    const entries = r.status === 200 ? body?.entries : r.status === 404 || (r.status === 403 && (body?.error === "forbidden" || (await noSync(hash)))) ? [] : null;
    if (!Array.isArray(entries)) return { kind: "unread" };
    // (no key chain, so no such devices; but not on the server's word in a browser that has keys for the account)
    if (!entries.length) return { kind: sealed ? "unread" : "none" };
    const keys = await DeviceKeys.load(e2eAccountOf(hash));
    if (!keys) return { kind: "elsewhere" };
    const list = await clis(keys, true);
    return list.length ? { kind: "some", keys, list, sure: true } : { kind: "none" };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return { kind: code === "no_device" || code === "enroll_pending" ? "elsewhere" : "unread" };
  }
}

/** Removes the devices, one after another (each removal is a new entry on the chain), until `stop` says so. `left`: those
 *  of them that are still there, and `list`: every device, both from the chain read again (`sure`); when that can't be
 *  read, `left` is the removals that weren't confirmed, and `list` what was `shown` without the confirmed ones. `tried`:
 *  whether any removal was asked for at all. `signIn`: the server wants the person's sign-in confirmed first; nothing more was
 *  asked for then. `keysLeft`: the same where some keys couldn't be brought along (device-keys.ts KeysLeft). */
async function remove(keys: Keys, ids: string[] | "all", stop: () => boolean, shown: Cli[]): Promise<{ left: Cli[]; list: Cli[]; sure: boolean; tried: boolean; signIn?: boolean; keysLeft?: boolean; unsealed?: Unsealed }> {
  const wanted = (l: Cli[]) => (ids === "all" ? l : l.filter((d) => ids.includes(d.id)));
  let before: Cli[];
  try { before = await clis(keys); } catch { return { left: wanted(shown), list: shown, sure: false, tried: false }; }
  const gone = new Set<string>();
  let tried = false, signIn = false, keysLeft = false;
  for (const d of wanted(before)) {
    if (stop()) break;
    tried = true;
    // (gone already, by another of the person's devices: what was asked for)
    try { await removeBrowser(keys, d.id); gone.add(d.id); } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "device_unknown") gone.add(d.id);
      if ((signIn = code === "sign_in") || (keysLeft = code === "keys_left")) break;
    }
  }
  let list: Cli[], sure = true;
  try { list = await clis(keys); } catch { list = before.filter((d) => !gone.has(d.id)); sure = false; }
  // (what removing them left to do: asked once the list is known, as a removal whose answer was lost is one all the same, and
  // asked too while that isn't known. Whoever removed them, and an earlier time too: "all" is asked for again until it is done)
  const out = !sure || wanted(shown).some((d) => !list.some((x) => x.id === d.id));
  const unsealed = ids === "all" || gone.size || out ? await seal(keys) : undefined;
  return { left: wanted(list), list, sure, tried, signIn, keysLeft, unsealed };
}

/** Why the account's key chain couldn't be read just now, if it is that this browser isn't signed in to `account` any more
 *  (signed out, or in to another one, in another tab), in words; else null. */
async function notSignedIn(account: string): Promise<string | null> {
  try {
    const r = await fetch(WHO_URL, { credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(WHO_MS) });
    if (r.status === 401) return POST_SIGNED_OUT;
    const id = r.ok ? ((await r.json()) as { account_id?: unknown } | null)?.account_id : null;
    return typeof id === "string" && id !== account ? POST_OTHER : null;
  } catch { return null; }
}
/** What became of the devices in `r` that may still be signed in, in words. */
const leftSaid = (r: { left: Cli[]; sure: boolean; tried: boolean; keysLeft?: boolean }) => {
  const names = r.left.map((d) => d.name);
  return r.sure ? stillIn(names) + (r.keysLeft && names.length ? ` ${KEYS_LEFT}` : "") : r.tried ? unsure(names) : NONE_OUT;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

export function openSignOutEverywhere(host: SignOutHost): HTMLDialogElement {
  let devices: Devices = { kind: "checking" }, ticked = false;
  // (what is going on now; "post": the sign-out itself, asked and not answered, when the dialog stays)
  let busy: null | "read" | "devices" | "post" = null;
  // (`stuck`: some devices couldn't be removed, and the person chooses; `asked`: the sign-out itself was sent once)
  let said = "", bad = false, stuck = false, asked = false, signIn = false;
  let unsealed: Unsealed = null;
  const dlg = host.dialog(TITLE, () => busy !== "post");
  const body = el("div", { className: "sbacct-out" }), status = el("p", { className: "sbacct-said" }), foot = el("div", { className: "sbacct-foot" });
  status.setAttribute("role", "status");
  dlg.tabIndex = -1;
  dlg.append(body, status, foot);
  // (read from the dialog itself: its "close" event comes later, when a save that was waited for may have gone on already)
  const closed = () => !dlg.open;
  const say = (text: string, error = false) => { said = text; bad = error; };
  const button = (text: string, run: () => void, plain = false) => {
    const b = el("button", { type: "button", textContent: text, className: plain ? "sbacct-plain" : "" });
    b.onclick = run;
    return b;
  };
  const p = (text: string) => el("p", { textContent: text });

  const draw = (focus?: "cancel" | "main") => {
    if (closed()) return;
    const kids: Node[] = [p(INTRO), p(PAIRED)];
    if (devices.kind === "checking") kids.push(p(CHECKING));
    if (devices.kind === "elsewhere") kids.push(p(NOT_HERE));
    if (devices.kind === "unread") {
      const again = button("Check again", () => void check(), true);
      again.disabled = !!busy;
      kids.push(p(UNREAD), el("p", {}, again));
    }
    if (devices.kind === "some") {
      const { keys, list, sure } = devices;
      const box = el("input", { type: "checkbox", checked: ticked, disabled: !!busy });
      box.onchange = () => { ticked = box.checked; stuck = false; say(""); draw(); (body.querySelector("input") as HTMLInputElement | null)?.focus(); };
      if (list.length) kids.push(p(!sure ? MAYBE : ticked ? GO_TOO : STAY), el("ul", {}, ...list.map((d) => {
        const one = button("Sign out…", () => void signOutOne(keys, d), true);
        one.setAttribute("aria-label", `Sign out ${d.name}…`);
        one.disabled = !!busy;
        return el("li", {}, el("span", { textContent: d.name }), one);
      })));
      else if (!sure) kids.push(p(MAYBE_ANY));
      if (!sure) {
        const again = button("Check again", () => void checkAgain(keys), true);
        again.disabled = !!busy;
        kids.push(el("p", {}, again));
      }
      if (list.length || !sure) kids.push(el("label", {}, box, " " + BOX));
      if (ticked && (list.length || !sure)) kids.push(p(GO_NOTE));
      const confirmIt = () => el("p", {}, el("a", { href: "/auth/login?reauth=1&return=" + encodeURIComponent(location.pathname), target: "_blank", rel: "noopener", textContent: CONFIRM_IT }));
      if (signIn && list.length) kids.push(p(SIGN_IN), confirmIt());
      if (unsealed) {
        kids.push(p(typeof unsealed === "object" ? unsealed.copies : unsealed === "unseen" ? UNSEALED_UNSEEN : unsealed === "unread" ? UNSEALED_UNREAD : unsealed === "sign_in" ? SIGN_IN_FINISH : UNSEALED));
        const now = button(FINISH, () => void finish(keys), true);
        now.disabled = !!busy;
        if (unsealed === "sign_in" && !(signIn && list.length)) kids.push(confirmIt());
        if (!cant(unsealed)) kids.push(el("p", {}, now));
      }
    }
    body.replaceChildren(...kids);
    status.textContent = said;
    status.className = bad ? "sbacct-said sbacct-bad" : "sbacct-said";
    const cancel = button(busy === "devices" ? "Stop" : "Cancel", () => dlg.close(), true);
    cancel.disabled = busy === "post";
    const main = button(stuck ? "Try again" : TITLE, () => void go(ticked));
    main.disabled = !!busy;
    foot.replaceChildren(cancel);
    if (stuck) {
      const rest = button(unsealed && devices.kind === "some" && devices.sure && !devices.list.length ? "Sign out everywhere now" : "Sign out everywhere without them", () => void go(false), true);
      rest.disabled = !!busy;
      foot.append(rest);
    }
    foot.append(main);
    if (focus) (focus === "main" ? main : cancel).focus();
    // (never left on the page behind it, whose keys these aren't)
    else if (dlg.open && !dlg.contains(document.activeElement)) (cancel.disabled ? dlg : cancel).focus();
  };

  async function check() {
    devices = { kind: "checking" };
    draw();
    devices = await readDevices(host.account);
    draw();
  }

  /** The list read again after it couldn't be: until it can, what the dialog says of it stays. A removal that went through
   *  meanwhile is finished then, or said not to be. */
  async function checkAgain(keys: Keys) {
    if (busy) return;
    busy = "read";
    say("Checking your command-line devices…");
    draw();
    const list = await clis(keys).catch(() => null), why = list ? null : await notSignedIn(host.account);
    if (list) unsealed = await seal(keys);
    busy = null;
    if (list) {
      devices = { kind: "some", keys, list, sure: true };
      stuck = false;
      say(list.length ? "" : NO_DEVICES);
    } else say(why ?? STILL_UNREAD, true);
    draw("cancel");
  }

  /** What a removal has left to do, tried again. */
  async function finish(keys: Keys) {
    if (busy) return;
    busy = "read";
    say("Finishing…");
    draw();
    unsealed = await seal(keys);
    const why = unsealed && !cant(unsealed) ? await notSignedIn(host.account) : null;
    busy = null;
    if (!unsealed) stuck = false;
    say(unsealed ? why ?? "" : SEALED, !!unsealed);
    draw("cancel");
  }

  async function signOutOne(keys: Keys, d: Cli) {
    if (busy || devices.kind !== "some" || !confirm(oneConfirm(d.name))) return;
    const shown = devices.list;
    busy = "devices";
    stuck = false;
    say(`Signing out “${d.name}”…`);
    draw();
    const r = await remove(keys, [d.id], closed, shown), why = r.sure ? null : await notSignedIn(host.account);
    devices = { kind: "some", keys, list: r.list, sure: r.sure };
    if (r.unsealed !== undefined) unsealed = r.unsealed;
    signIn = !!r.signIn;
    busy = null;
    if (r.left.length) say(why ? `${leftSaid(r)} ${why}` : leftSaid(r), true);
    else say(oneDone(d.name));
    draw("cancel");
  }

  async function go(devicesToo: boolean) {
    if (busy) return;
    // (chosen without them: the box is off again and there is nothing to try again, even if the page's edits stop this)
    if (!devicesToo) ticked = stuck = false;
    let out = false;
    busy = "devices";
    say("");
    draw();
    try {
      await host.leave(async () => {
        if (closed()) return false;
        if (devicesToo && devices.kind === "some") {
          const { keys, list } = devices;
          say("Signing out your command-line devices…");
          draw();
          const r = await remove(keys, "all", closed, list), why = r.sure || closed() ? null : await notSignedIn(host.account);
          // (closed meanwhile: the person stopped it, and nothing more happens)
          if (closed()) return false;
          devices = { kind: "some", keys, list: r.list, sure: r.sure };
          if (r.unsealed !== undefined) unsealed = r.unsealed;
          signIn = !!r.signIn;
          // (signed out only if the chain says so: one may have been added meanwhile)
          if (r.left.length || !r.sure) {
            // (nothing to choose where this browser can't do either any more)
            stuck = !why;
            say(`${leftSaid(r)} ${why ?? (r.sure && !asked ? NOBODY_YET : MAYBE_BROWSERS)}`, true);
            return false;
          }
          // (one that this browser can't finish stops here too: signed out, the browser that can may not come back to it. The
          //  person chooses)
          if (unsealed) {
            const no = await notSignedIn(host.account);
            stuck = !no;
            say(`${DEVICES_OUT} ${no ?? (asked ? MAYBE_BROWSERS : NOBODY_YET)}`, true);
            return false;
          }
          out = true;
        }
        stuck = false;
        busy = "post";
        asked = true;
        say("Signing out…");
        draw();
        const r = await fetch(EVERYWHERE_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: host.account }), signal: AbortSignal.timeout(POST_MS) }).catch(() => null);
        if (r?.ok) {
          await host.signedOut();
          return true;
        }
        // (signed out here already, by an earlier try whose answer was lost, say: forgotten here all the same)
        if (r?.status === 401) await host.forget();
        say((out ? DEVICES_OUT + " " : "") + (r?.status === 401 ? POST_SIGNED_OUT : r?.status === 409 ? POST_OTHER : POST_FAILED), true);
        return false;
      });
    } finally {
      busy = null;
      draw("main");
    }
  }

  dlg.showModal();
  void check();
  (foot.querySelector("button") as HTMLButtonElement).focus();
  return dlg;
}
