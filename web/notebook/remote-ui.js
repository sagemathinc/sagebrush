// A notebook's kernel on one of your hosts, in the notebook page (sagebrush-remote.js, web/build.ts; loaded when a host
// is chosen): a RemoteKernel (remote-kernel.js) on a RemoteClient (remote-client.js, DPoP) over the host's channel
// (stream-tunnel.js), every run approved by a RemoteGate (remote-gate.js).
//
// ONLY the older fleet page uses this (/agents/fleet/'s "Open notebook", the notebook page's ?host=).  It goes with that
// page once the new hosts of the Agents page are on in production: build nothing on it.
//
//   const remote = await import("sagebrush-remote.js");
//   const sw = remote.remoteSwitch(page, deps);  // the page and the choice: see remoteSwitch
//   await sw.connect(notebookId);            // the kernel, installed on that notebook
//   sw.leave();                              // on any switch: whatever is pending or installed ends
//   (createNotebook({remoteGate: remote.gateFor}) gives each remote kernel the page's gate)

import { RemoteClient } from "./remote-client.js";
import { RemoteKernel } from "./remote-kernel.js";
import { RemoteGate } from "./remote-gate.js";
import { SYNTHETIC_BASE, TunnelNotSent, PairError } from "./pair-tunnel.js";
import { streamTunnel } from "./stream-tunnel.js";
import { canonicalPath, sessionKey, sessionTitle } from "./kernel-session.js";

/** How many times a bind whose answer was lost, or refused, is asked in one connect. */
export const BIND_TRIES = 4;
/** A remote kernel whose connect failed: what a Run is told (the shared NOTES constant is not changed). */
export const NOT_CONNECTED = "\nNot run: remote compute isn't connected. Retry, or switch to This browser.\n";
/** SHA-256, hex: the approvals' hash (remote-approval.ts). */
export async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let s = "";
  for (const b of d) s += b.toString(16).padStart(2, "0");
  return s;
}

/** The page's remote gate for a remote kernel: createNotebook's opts.remoteGate. */
export function gateFor(kernel, page) {
  return new RemoteGate({ kernel, hash: sha256Hex, page });
}

/**
 * A remote kernel that could not be made at all: installed
 * so that the person's choice stands and nothing runs anywhere else; every Run is told NOT_CONNECTED.
 */
export function unbound(notebook, why) {
  const fail = () => Promise.reject(new Error(why));
  const kernel = new RemoteKernel({ client: { request: fail, async *events() { await fail(); } }, notebook: String(notebook ?? "notebook"), requireGate: true });
  kernel.notReadyNote = NOT_CONNECTED;
  return { kernel, gateway: null, failed: why, retry: null, close() { kernel.close(); } };
}

// ------------------------------------------------------------- one of your hosts

/** The status line's text for the kernel on the host `name`. */
export function hostStatusText(name, text) {
  const t = String(text ?? "");
  // (ready says only that: the kernel's counts and round trips are for debugging, not the page)
  return /^ready \(remote\)/.test(t) ? `Remote: ${name} · ready` : `Remote: ${name} · ${t}`;
}

/**
 * A runner's start over a tunnel the page opens itself, for remoteSwitch (deps.start): one notebook's kernel on the
 * host the picker chose.  `answer` is the picker's {host, name}; without one (Retry, Reconnect) it opens the
 * last host's tunnel again.  `openTunnel({target, jwk, jkt, onClose})` resolves to a paired Tunnel, or rejects
 * with PairError (kind "config": no Retry).  `sessionOf(shared)`, when
 * given, turns the page's {path, name} for a notebook into the stream's {session, title} (or null: a private kernel);
 * with one the kernel is a shared session's (RemoteKernel's shared mode) and openTunnel gets it as `session`.
 * Resolves to {kernel, failed, retry(), close()}: failed is why it isn't bound, or null.
 */
function tunnelStarter({ openTunnel, sessionOf = null }) {
  let last = null; // {host, name}: the host this page last chose
  return async function startOverTunnel({ notebook, shared = null, answer, onStatus = () => {}, onLost = () => {} }) {
    // (the host's id is kept, or its kernel stream would be opened to no host at all (Codex #7872 r1, 3))
    if (answer) last = { host: answer.host, name: answer.name };
    const target = last;
    // (fixed for this kernel: its stream names this session, every time it is opened again)
    const session = sessionOf && shared ? await sessionOf(shared) : null;
    let tunnel = null;
    let closed = false;
    const client = await RemoteClient.create({
      base: SYNTHETIC_BASE,
      token: () => (tunnel ? tunnel.tokenSource() : Promise.reject(new Error("your computer isn't connected"))),
      fetch: (url, init) => {
        if (!tunnel) throw new TunnelNotSent("your computer isn't connected");
        return tunnel.fetch(url, init);
      },
    });
    const kernel = new RemoteKernel({ client, notebook: String(notebook ?? "notebook"), requireGate: true, ...(session ? { shared: true, path: shared.path } : {}) });
    kernel.paired = true;
    kernel.host = target?.name ?? null;
    let why = "";
    const off = kernel.on("status", (text) => {
      const m = /^error: the remote kernel did not start: (.*)$/.exec(String(text));
      if (m) why = m[1];
      onStatus(hostStatusText(target?.name ?? "your computer", text));
    });
    const open = async () => {
      if (!target) return "choose one of your computers";
      r.hint = null;
      try {
        tunnel = await openTunnel({
          target, session, jwk: client.jwk, jkt: client.jkt,
          onClose: (w) => { tunnel = null; if (!closed) onLost(w); },
        });
      } catch (e) {
        r.noRetry = e?.kind === "config";
        return e?.message ?? String(e);
      }
      if (closed) {
        tunnel.close();
        return "closed";
      }
      client.nonce = tunnel.nonce;
      return null;
    };
    const bind = async () => {
      if (!tunnel) {
        const failed = await open();
        if (failed) {
          kernel.notReadyNote = NOT_CONNECTED;
          r.failed = failed;
          return false;
        }
      }
      for (let i = 0; i < BIND_TRIES && !kernel.ready && !kernel.closed; i++) await kernel.start();
      kernel.notReadyNote = kernel.ready ? null : NOT_CONNECTED;
      r.failed = kernel.ready ? null : why || "the kernel on your computer did not start";
      return kernel.ready;
    };
    const r = {
      kernel,
      gateway: null,
      failed: null,
      hint: null,
      noRetry: false,
      retry: bind,
      get tunnel() { return tunnel; },
      close() {
        closed = true;
        off();
        kernel.close();
        tunnel?.close();
        tunnel = null;
      },
    };
    await bind();
    return r;
  };
}

/**
 * The host runner's start: the kernel of one of your hosts, over its agent channel (stream-tunnel.js).
 * `openKernelSocket(target)` resolves to that host's `kernel` stream, shaped as a WebSocket (the page channel
 * library's streamSocket), or rejects; the host channel has authenticated the person, and the gateway behind the
 * stream pairs with this page's key.  Each stream is its own gateway session, so a lost one names no other page.
 * A notebook the page offers to share (remoteSwitch's page.sessionOf) opens its stream as
 * `openKernelSocket(target, {session, title})`, the open meta's (design/shared-kernel-session.md §1): the key of its
 * canonical path and its name as a label (left out when it would be empty).  A path with no canonical form (sessionKey's null) opens a private kernel,
 * as every other notebook does: `openKernelSocket(target)`.  `helloMs`: tests.
 */
export function hostStarter({ openKernelSocket, helloMs } = {}) {
  return tunnelStarter({
    sessionOf: async ({ path, name } = {}) => {
      const key = await sessionKey(path);
      if (key === null) return null;
      // (the name, else the file's name, from the canonical path the key is of (so `a/B.ipynb/.` is `B.ipynb`); a host
      // refuses an empty title, so none is sent then)
      const title = sessionTitle(name) || sessionTitle(canonicalPath(path).split("/").pop());
      return title ? { session: key, title } : { session: key };
    },
    openTunnel: async ({ target, session, jwk, jkt, onClose }) => {
      let socket;
      try {
        socket = await (session ? openKernelSocket(target, session) : openKernelSocket(target));
      } catch (e) {
        throw new PairError(`couldn't open a kernel stream to your computer: ${String(e?.message ?? e).slice(0, 120)}`, { kind: "unreachable", sent: false });
      }
      return streamTunnel({ socket, jwk, jkt, onClose, ...(helloMs ? { timeoutMs: helloMs } : {}) });
    },
  });
}

/**
 * The page's switch to and from remote compute: at most one connection
 * attempt is current, and only the current one may change anything.  Every
 * attempt takes a new token, with its notebook, before its first await;
 * leave() (the person chose This browser, opened another notebook, or the
 * page replaced the kernel) and every newer attempt end it, pending or not:
 * its sheet is settled as cancelled, and a kernel it binds afterwards is
 * closed, never installed.  After each await, and in its status callback,
 * an attempt does nothing unless it is still current.
 *
 * A connect that fails never switches kernels by itself: the remote kernel
 * is installed unbound (a Run is told NOT_CONNECTED; nothing runs anywhere
 * else), and the status line offers Retry and Switch to browser.  A kernel
 * another tab took over offers Reconnect (a fresh kernel, without the sheet:
 * only for a notebook the person connected in this page) and Switch to
 * browser.  Each offered action belongs to its owner (the attempt, the
 * notebook, the kernel installed) and to that offer: it does nothing unless
 * all of them are still current, checked before it starts anything and
 * again after each await; Retry, Reconnect and Switch are taken once (the
 * offer's actions are disabled while one is pending).
 *
 *   page: {
 *     currentId()       the notebook shown
 *     picked()          the choice's kind now ("local" or deps.kind)
 *     pickLocal()       set the picker to This browser (nothing else)
 *     status(text)      the status line
 *     actions(list)     (optional) the status line's actions: [{label, run, disabled}], [] for none
 *     switchLocal()     (optional) the person's choice of This browser, as the picker does it
 *     reactive()        whether the notebook is reactive (a remote kernel runs only there)
 *     setKernel(k)      make k the shown notebook's kernel
 *     sessionOf(id)     (optional) {path, name} for a notebook a host may share: its project-relative path and its
 *                       name; null (or absent) for a private kernel
 *   }
 *   deps: {
 *     kind, label, sep  the choice's kind; what each status begins with, and what follows it
 *     sheet()           what the person chose, for start (null: nothing)
 *     start(o)          the kernel (hostStarter's)
 *     cancelSheet(), unbound(id, why)  (optional; tests)
 *   }
 */
export function remoteSwitch(page, deps) {
  const { kind, label, sheet, start } = deps;
  // (the label before each status: a string, or for a host an object naming the one chosen now;
  // `sep` between it and the message: ": ", or " · " for a host)
  const sep = deps.sep ?? ": ";
  const cancelSheet = deps.cancelSheet ?? (() => {});
  const noKernel = deps.unbound ?? unbound;
  let attempt = 0; // (the current attempt's token; every leave and every new attempt changes it)
  let on = null; // {id, r}: the kernel installed now
  let offerGen = 0; // (the current offer of actions; every offer and every clear changes it)
  const connected = new Set(); // (notebooks the person connected in this page, by the sheet: memory only)
  const clearActions = () => {
    offerGen++;
    page.actions?.([]);
  };
  // the owner's actions, for as long as the owner and this offer are current
  const offer = (owner, kinds) => {
    const owned = () => owner.attempt === attempt && on?.r === owner.r && page.currentId() === owner.id;
    if (!owned()) return;
    const gen = ++offerGen;
    let pending = false;
    const live = () => gen === offerGen && owned();
    const show = (disabled) => page.actions?.(list.map((a) => ({ ...a, disabled })));
    const act = (label, work) => ({
      label,
      run() {
        // (checked synchronously, before anything starts; taken once)
        if (pending || !live()) return false;
        pending = true;
        show(true);
        work(live).catch(() => {});
        return true;
      },
    });
    const kinds2 = {
      retry: () => act("Retry", async (live) => {
        if (!owner.r.retry) {
          // (a kernel that could not be made: made again, as the person already connected this notebook)
          await sw.connect(owner.id, { again: true });
          return;
        }
        const ok = await owner.r.retry();
        if (!live()) return; // (stale meanwhile: changes nothing)
        if (ok) clearActions();
        else {
          page.status(`${label}${sep}couldn't connect (${owner.r.failed}).${owner.r.hint ? " " + owner.r.hint : ""}`);
          offer(owner, owner.r.noRetry ? ["switch"] : ["retry", "switch"]);
        }
      }),
      reconnect: () => act("Reconnect (a fresh kernel: its variables are lost)", async () => {
        await sw.connect(owner.id, { again: true });
      }),
      switch: () => act("Switch to browser", async () => {
        clearActions();
        if (page.switchLocal) page.switchLocal();
        else {
          sw.leave();
          page.pickLocal();
        }
      }),
    };
    const list = kinds.map((k) => kinds2[k]());
    show(false);
  };
  const sw = {
    get attempt() { return attempt; },
    active: () => on !== null,
    installed: () => on,
    /** End the current attempt and the installed kernel, whatever their state; its actions go. */
    leave() {
      attempt++;
      cancelSheet();
      clearActions();
      if (on) {
        const { r } = on;
        on = null;
        r.close();
      }
    },
    /**
     * Connect the notebook `id`: resolves to the installed {kernel, close, failed} (failed: why it isn't bound,
     * or null) or null (cancelled, superseded).  `again`: Reconnect or Retry, without the sheet, only for a
     * notebook connected by the sheet in this page.
     */
    async connect(id, { again = false } = {}) {
      sw.leave(); // (a newer attempt supersedes any other)
      const mine = attempt;
      const current = () => mine === attempt;
      const live = () => current() && page.currentId() === id && page.picked() === kind;
      // (only the current attempt may touch the picker or the status line)
      const back = (why) => {
        if (!current()) return null;
        attempt++;
        page.pickLocal();
        if (why) page.status(why);
        return null;
      };
      if (!page.reactive()) return back("remote compute runs only in the reactive notebook");
      const skipSheet = again && connected.has(id);
      let answer = null;
      if (!skipSheet) {
        try {
          answer = await sheet();
        } catch (e) {
          return back(`${label}${sep}${e?.message ?? e}`);
        }
        if (!current()) return null; // (superseded: whoever did it settled this sheet and owns the picker)
        if (!answer || !live()) return back();
        connected.add(id); // (the person's Connect, for this notebook, in this page)
      } else if (!live()) return back();
      let r;
      // (a lost stream offers Retry and This browser)
      let owner = null;
      const onLost = (why) => {
        if (!owner || !current()) return;
        page.status(`${label}${sep}disconnected (${why}).`);
        offer(owner, ["retry", "switch"]);
      };
      try {
        r = await start({ notebook: id, shared: page.sessionOf?.(id) ?? null, answer: skipSheet ? null : answer, onLost, onStatus: (t) => { if (current()) page.status(t); } });
      } catch (e) {
        if (!live()) return back();
        // (it could not be made at all: installed unbound, so the choice stands and nothing runs elsewhere)
        r = noKernel(id, String(e?.message ?? e));
      }
      if (!live()) {
        r.close(); // (a stale bind: closed, never installed)
        return back();
      }
      on = { id, r };
      page.setKernel(r.kernel);
      owner = { attempt: mine, id, r };
      // (another tab took this notebook's kernel: Reconnect, or This browser)
      r.kernel.on?.("lifecycle", (_old, lc) => { if (lc.phase === "moved") offer(owner, ["reconnect", "switch"]); });
      if (r.failed) {
        page.status(`${label}${sep}couldn't connect (${r.failed}).${r.hint ? " " + r.hint : ""}`);
        offer(owner, r.noRetry ? ["switch"] : ["retry", "switch"]);
      } else if (skipSheet) {
        page.status(`${label}${sep}ready · a fresh kernel: earlier variables are gone`);
      }
      return r;
    },
  };
  return sw;
}
