// "Sign out everywhere…" in the account's menu (account.ts), its dialog: every browser signed in to the account is signed
// out, this one too. Part of sagebrush-e2e.js, so it is fetched only when chosen. The account's command-line devices
// don't use a browser's sign-in, so this alone leaves them signed in. The dialog says so, lists them, and signs them out
// only if the person asks: one with its own button, or all of them with a box that is off until ticked.
//
// Signing one out is removing it from the account's key chain, which only a browser that is one of the account's devices
// can do (DeviceKeys.removeDevice), and which needs the sign-in. So they go first, one after another, and the sign-out
// comes last. If one couldn't be removed, nothing is signed out yet: the dialog names it, and the person chooses to try
// again or to go on without it. What it says is still signed in is read from the chain again, never assumed.
import { accountHash } from "../sync-protocol/protocol";
import { DeviceKeys } from "./e2e/device-keys";
import { e2eAccountOf, here } from "./e2e-here";

export const EVERYWHERE_URL = "/auth/logout-everywhere";
/** How long the sign-out itself may take before the dialog says it didn't finish. */
const POST_MS = 30_000;

export const TITLE = "Sign out everywhere";
export const INTRO = "This signs you out in every browser, including this one. Files already in a browser stay there.";
export const CHECKING = "Command-line devices, if you have any, stay signed in. Checking for them…";
export const STAY = "These command-line devices stay signed in:";
export const GO_TOO = "These command-line devices will be signed out too:";
export const BOX = "Also sign out command-line devices";
export const GO_NOTE = "They will no longer be able to open or change your account's encrypted files. Files already on those computers stay there. To use one again, add it with a new code.";
export const NOT_HERE = "Command-line devices, if you have any, stay signed in. This browser can't list them or sign them out, because your encrypted sync isn't set up in it. Use a browser where it is.";
export const UNREAD = "Your command-line devices couldn't be checked. If you have any, they stay signed in.";
export const POST_FAILED = "Signing out didn't finish, so some browsers may still be signed in. Try again.";
export const POST_SIGNED_OUT = "This browser is already signed out. To be sure that the others are too, sign in here and choose Sign out everywhere again.";
export const POST_OTHER = "Another account is signed in to this browser now, so nobody was signed out. Reload the page to see which.";
export const oneConfirm = (name: string) => `Sign out the command-line device “${name}”?\n\nIt will no longer be able to open or change your account's encrypted files. Files already on that computer stay there. To use it again, add it with a new code.`;
export const oneDone = (name: string) => `Signed out “${name}”.`;
const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(", ");
export const stillIn = (names: string[]) => `Still signed in: ${quoted(names)}.`;
export const unsure = (names: string[]) => `It isn't known whether these were signed out: ${quoted(names)}.`;
export const NOBODY_YET = "Your browsers are still signed in.";
export const DEVICES_OUT = "Your command-line devices are signed out.";

export type SignOutHost = {
  /** the signed-in account's own id */
  account: string;
  /** the account's dialog, empty but for its title; `mayClose` is asked before the person closes it */
  dialog(title: string, mayClose: () => boolean): HTMLDialogElement;
  /** runs `go` once the page's pending edits are saved, or not at all */
  leave(go: () => Promise<void>): Promise<void>;
  /** what this browser does once it is signed out */
  signedOut(): Promise<void>;
};
type Cli = { id: string; name: string };
type Keys = Pick<DeviceKeys, "devices" | "removeDevice">;
type Devices =
  | { kind: "checking" }
  /** no command-line devices */
  | { kind: "none" }
  /** this browser isn't one of the account's devices */
  | { kind: "elsewhere" }
  | { kind: "unread" }
  | { kind: "some"; keys: Keys; list: Cli[] };

const clis = async (keys: Keys, asLoaded = false): Promise<Cli[]> => (await keys.devices({ asLoaded })).filter((d) => d.device.kind === "cli").map((d) => ({ id: d.device.id, name: d.device.name }));
const some = (keys: Keys, list: Cli[]): Devices => (list.length ? { kind: "some", keys, list } : { kind: "none" });

/** The account's command-line devices, as this browser's own check of the key chain lists them. */
async function readDevices(account: string): Promise<Devices> {
  try {
    const hash = await accountHash(account);
    const sealed = await here.sealed(hash);
    const r = await fetch("/api/sync/v1/e2e/chain?from=0", { credentials: "same-origin" });
    const body = (await r.json().catch(() => null)) as { entries?: unknown; error?: unknown } | null;
    // (404: no encrypted sync on this site; "forbidden": sync was never turned on for this account)
    const entries = r.status === 200 ? body?.entries : r.status === 404 || (r.status === 403 && body?.error === "forbidden") ? [] : null;
    if (!Array.isArray(entries)) return { kind: "unread" };
    // (no key chain, so no such devices; but not on the server's word in a browser that has keys for the account)
    if (!entries.length) return { kind: sealed ? "unread" : "none" };
    const keys = await DeviceKeys.load(e2eAccountOf(hash));
    return keys ? some(keys, await clis(keys, true)) : { kind: "elsewhere" };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return { kind: code === "no_device" || code === "enroll_pending" ? "elsewhere" : "unread" };
  }
}

/** Removes the devices, one after another (each removal is a new entry on the chain), until `stop` says so. What is left
 *  comes from the chain read again; when that can't be read, from the removals that weren't confirmed. */
async function remove(keys: Keys, ids: string[] | "all", stop: () => boolean, shown: Cli[]): Promise<{ left: Cli[]; sure: boolean }> {
  const wanted = (l: Cli[]) => (ids === "all" ? l : l.filter((d) => ids.includes(d.id)));
  let todo: Cli[];
  try { todo = wanted(await clis(keys)); } catch { return { left: wanted(shown), sure: false }; }
  const failed: Cli[] = [];
  for (const d of todo) {
    if (stop()) break;
    // (gone already, by another of the person's devices: what was asked for)
    try { await keys.removeDevice(d.id); } catch (e) { if ((e as { code?: string })?.code !== "device_unknown") failed.push(d); }
  }
  try { return { left: wanted(await clis(keys)), sure: true }; } catch { return { left: failed, sure: false }; }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

export function openSignOutEverywhere(host: SignOutHost): HTMLDialogElement {
  let devices: Devices = { kind: "checking" }, ticked = false;
  // (what is going on now; "post": the sign-out itself, asked and not answered, when the dialog stays)
  let busy: null | "devices" | "post" = null;
  let said = "", bad = false, stuck = false, closed = false;
  const dlg = host.dialog(TITLE, () => busy !== "post");
  const body = el("div", { className: "sbacct-out" }), status = el("p", { className: "sbacct-said" }), foot = el("div", { className: "sbacct-foot" });
  status.setAttribute("role", "status");
  dlg.tabIndex = -1;
  dlg.append(body, status, foot);
  dlg.addEventListener("close", () => { closed = true; });
  const say = (text: string, error = false) => { said = text; bad = error; };
  const button = (text: string, run: () => void, plain = false) => {
    const b = el("button", { type: "button", textContent: text, className: plain ? "sbacct-plain" : "" });
    b.onclick = run;
    return b;
  };
  const p = (text: string) => el("p", { textContent: text });

  const draw = (focus?: "cancel" | "main") => {
    if (closed) return;
    const kids: Node[] = [p(INTRO)];
    if (devices.kind === "checking") kids.push(p(CHECKING));
    if (devices.kind === "elsewhere") kids.push(p(NOT_HERE));
    if (devices.kind === "unread") {
      const again = button("Check again", () => void check(), true);
      again.disabled = !!busy;
      kids.push(p(UNREAD), el("p", {}, again));
    }
    if (devices.kind === "some") {
      const { keys, list } = devices;
      const box = el("input", { type: "checkbox", checked: ticked, disabled: !!busy });
      box.onchange = () => { ticked = box.checked; stuck = false; say(""); draw(); (body.querySelector("input") as HTMLInputElement | null)?.focus(); };
      kids.push(p(ticked ? GO_TOO : STAY), el("ul", {}, ...list.map((d) => {
        const one = button("Sign out…", () => void signOutOne(keys, d), true);
        one.setAttribute("aria-label", `Sign out ${d.name}…`);
        one.disabled = !!busy;
        return el("li", {}, el("span", { textContent: d.name }), one);
      })), el("label", {}, box, " " + BOX));
      if (ticked) kids.push(p(GO_NOTE));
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
      const rest = button("Sign out everywhere without them", () => void go(false), true);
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

  /** What a removal left, drawn and said; true when nothing was. */
  const after = (keys: Keys, r: { left: Cli[]; sure: boolean }, list: Cli[]) => {
    devices = some(keys, list);
    if (r.left.length) say((r.sure ? stillIn : unsure)(r.left.map((d) => d.name)), true);
    return !r.left.length;
  };

  async function signOutOne(keys: Keys, d: Cli) {
    if (busy || !confirm(oneConfirm(d.name))) return;
    busy = "devices";
    stuck = false;
    say(`Signing out “${d.name}”…`);
    draw();
    const shown = devices.kind === "some" ? devices.list : [];
    const r = await remove(keys, [d.id], () => closed, shown);
    const list = await clis(keys).catch(() => shown.filter((x) => x.id !== d.id || r.left.length > 0));
    busy = null;
    if (after(keys, r, list)) say(oneDone(d.name));
    draw("cancel");
  }

  async function go(devicesToo: boolean) {
    if (busy) return;
    // (chosen without them: they stay signed in, as the dialog then says)
    if (!devicesToo) ticked = false;
    let out = false;
    busy = "devices";
    say("");
    draw();
    try {
      await host.leave(async () => {
        if (closed) return;
        if (devicesToo && devices.kind === "some") {
          const { keys, list } = devices;
          say("Signing out your command-line devices…");
          draw();
          const r = await remove(keys, "all", () => closed, list);
          // (closed meanwhile: the person stopped it, and nothing more happens)
          if (closed) return;
          if (!after(keys, r, r.left)) {
            stuck = true;
            say(`${said} ${NOBODY_YET}`, true);
            return;
          }
          out = true;
        }
        stuck = false;
        busy = "post";
        say("Signing out…");
        draw();
        const r = await fetch(EVERYWHERE_URL, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: host.account }), signal: AbortSignal.timeout(POST_MS) }).catch(() => null);
        if (r?.ok) return await host.signedOut();
        say((out ? DEVICES_OUT + " " : "") + (r?.status === 401 ? POST_SIGNED_OUT : r?.status === 409 ? POST_OTHER : POST_FAILED), true);
      });
    } finally {
      busy = null;
      draw("main");
    }
  }

  void check();
  dlg.showModal();
  (foot.querySelector("button") as HTMLButtonElement).focus();
  return dlg;
}
