// This device as a way in, and the browser's say in it. Chromium asks the person before a site may open a socket to
// this device (Local Network Access; WebSockets since 147, permission "loopback-network" since 145). As seen in
// Chrome 157, with a page that isn't itself served from this device:
// - not asked yet: the socket stays CONNECTING for as long as the question is open; Allow opens it, Block or the
//   question's X closes it (1006, no reason). When nothing listens on the port, it closes at once, the question still open;
// - it connects before it asks and sends nothing until Allow: a host drops that silent connection (Bun's server after
//   about 12 s), so an Allow later than that closes the socket too, and the next one opens at once (hosts.ts dial);
// - the question has the keyboard while it's open, so Escape there never reaches the page: like the X, it closes the
//   socket (1006) and the permission stays "prompt". The page gets the focus back at that moment (unanswered);
// - denied (Block, or the X three times): the socket closes at once, 1006, the same as when nothing listens;
// - a page served from this device (localhost) is never asked, whatever the permission says.
// WebKit (Playwright's 27.2) lets no https: page open a ws: socket to this device: it closes it with no event at all.
// So a failed socket never says why: only the permission can, and only where the browser knows its name (others throw).
import type { Failed, Way } from "./host-client";
import type { Pairing } from "./pair-url";

type Loc = { hostname: string; protocol?: string };
const here = (): Loc | undefined => (typeof location === "undefined" ? undefined : location);
/** This device, as a URL's parser gives its name: every spelling Chrome asks about (localhost and the names under it, with
 *  a trailing dot too; 127.x.x.x, and the same in IPv6). The one list for all that depends on it (onThisDevice). */
const LOOPBACK = /(^|\.)localhost\.?$|^127(\.\d+){3}$|^\[::(1|ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4})\]$/;
/** Whether the browser may ask about this device at all: not for a page served from it. */
const mayAsk = (loc: Loc | undefined) => !!loc && !LOOPBACK.test(loc.hostname);

/** Whether `w` dials this device: the host's own port, or a relay on this device, over ws: or wss: (Chrome asks for both). */
export const onThisDevice = (w: Way) => { if ("port" in w) return true; if (!("relay" in w)) return false; try { return LOOPBACK.test(new URL(w.relay).hostname); } catch { return false; } };

export type LoopbackState = PermissionState | undefined;
/** May this page reach apps on this device? undefined when the browser doesn't say. Reading it never asks the person. */
export async function loopbackState(loc: Loc | undefined = here(), permissions: Pick<Permissions, "query"> | undefined = globalThis.navigator?.permissions): Promise<LoopbackState> {
  if (loc && !mayAsk(loc)) return "granted";
  try { return (await permissions!.query({ name: "loopback-network" as PermissionName })).state; } catch { return undefined; }
}

/** Begun as a socket to this device is made; asked, once it failed with the permission still "prompt", whether the
 *  person closed the browser's question without an answer: the page lost the focus to it while the socket waited (or before: the
 *  question an earlier way in brought up is still open), and has it again. A page without the focus as the socket is made is
 *  otherwise one the person has left. `asked`: shared by the ways in of one pairing, `left` once the focus went to one's question. `signal`: ends the listening. Not so when nothing listens: the socket closes before the question is there, or with it still open. */
export function unanswered({ asked = { left: false }, signal }: { asked?: { left: boolean }; signal?: AbortSignal } = {}, win: Pick<Window, "addEventListener"> | undefined = globalThis.window, doc: Pick<Document, "hasFocus"> | undefined = globalThis.document): () => Promise<boolean> {
  let left = asked.left && !!doc && !doc.hasFocus();
  win?.addEventListener("blur", () => { left = asked.left = true; }, { once: true, signal });
  return async () => {
    // (the focus comes back just after the socket's close event)
    for (let i = 0; left && i < 6 && !doc!.hasFocus(); i++) await new Promise((r) => setTimeout(r, 50));
    return left && doc!.hasFocus();
  };
}
export const UNANSWERED = "Your browser's question about this device was closed without an answer, so the pairing was stopped. To pair, try again and choose Allow.";

/** What to tell the person before pairing over `p`, or "" when the browser won't ask. The relay is tried first. */
export function askNote(p: Pairing, loc: Loc | undefined = here()): string {
  if (!mayAsk(loc)) return "";
  const asks = "ask whether this site may access other apps and services on this device.";
  if (p.relay ? onThisDevice({ relay: p.relay }) : p.port) return `Your browser may ${asks} Choose Allow, so this page can reach Sagebrush on this computer.`;
  return p.port ? `If the relay can't be reached, this page tries this device instead. Your browser may then ${asks} Choose Allow if Sagebrush runs on this computer.` : "";
}

/** A way in that failed. */
export type Failure = { way: Way } & Failed;
/** Whether the browser says it blocks this device, and that was the only way in. */
export async function blockedHere(fails: Failure[], state: () => Promise<LoopbackState> = loopbackState): Promise<boolean> {
  return fails.length > 0 && fails.every((f) => f.unopened && onThisDevice(f.way)) && (await state()) === "denied";
}
const BLOCKED = "Your browser is blocking this site from reaching apps on this device. Allow it in the site's settings (in Chrome: the icon to the left of the address, then Apps on device), then try again.";

const NEVER = "This browser doesn't let an https site connect to Sagebrush on this computer. Open the pairing link in Chrome, Edge or Firefox on this computer, or connect through a relay.";

/** Why no way in worked, for the person: a cause only when the browser says it, and nothing of a socket to this device
 *  that never opened (its code and our time limit say nothing about the host). */
export async function whyNot(fails: Failure[], state: () => Promise<LoopbackState> = loopbackState, loc: Loc | undefined = here()): Promise<string> {
  const unopened = fails.filter((f) => f.unopened && onThisDevice(f.way)), only = unopened.length === fails.length;
  const said = fails.filter((f) => !unopened.includes(f)).map((f) => `${fails.length < 2 ? "" : "port" in f.way ? "on this device, " : "through the relay, "}${f.reason || `closed (${f.code})`}`);
  const base = `The computer couldn't be reached${said.length ? `: ${said.join("; ")}` : ""}.`;
  if (!unopened.length) return base;
  const because = (cause: string) => (only ? cause : `${base} ${cause}`);
  if (loc?.protocol === "https:" && unopened.some((f) => f.silent)) return because(NEVER);
  const s = await state();
  if (s === "denied") return because(BLOCKED);
  if (s === "granted") return `${base} Sagebrush may not be running, or it may not accept this site.`;
  return `${base} Sagebrush may not be running, it may not accept this site, or your browser may not be letting this site reach apps on this device. If your browser asks, choose Allow, then try again.`;
}
