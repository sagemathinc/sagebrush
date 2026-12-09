// DEMO ONLY (Dec 2026 walking skeleton): a Python cell on the host, over its kernel stream (openHostKernel). The
// gateway protocol, minimally, as the host's CPython kernel speaks it (sagebrush.remote.fd): a hello with this page's
// ES256 key (WebCrypto, non-extractable), then g.bind, g.run and g.events, each request with a DPoP proof bound to the
// gateway's token and nonce. The real notebook uses web/notebook's tunnel and client; this is the smallest client that
// runs a cell and shows its output (text, errors, PNG images).
import type { KernelSocket } from "../workspace/fleet-channel.ts";

const SYNTHETIC_BASE = "https://local.sagebrush.invalid/api/compute/v1";
const ROUTES: Record<string, { method: string; path: (ref: Record<string, string | number>) => string }> = {
  "g.bind": { method: "POST", path: () => "/bindings" },
  "g.run": { method: "POST", path: (ref) => `/bindings/${ref.b}/runs` },
  "g.events": { method: "GET", path: (ref) => `/bindings/${ref.b}/runs/${ref.r}/events` },
};

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const base64UrlText = (text: string) => toBase64Url(new TextEncoder().encode(text));

export interface CellEvent {
  type: string;
  name?: string;
  text?: string;
  data?: Record<string, unknown>;
  outcome?: { status?: string; ename?: string; evalue?: string };
}

/** A session with the host's kernel: run(code, onEvent) runs one cell and resolves with its last (terminal) event. */
export interface KernelSession {
  run(code: string, onEvent: (event: CellEvent) => void): Promise<CellEvent | undefined>;
  close(): void;
}

export async function startKernelSession(socket: KernelSocket, closeChannel: () => void): Promise<KernelSession> {
  // ---- one message in at a time, in order
  const inbox: any[] = [];
  const waiters: Array<(message: any) => void> = [];
  let ended: string | null = null;
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else inbox.push(message);
  };
  socket.onclose = (event) => {
    ended = `the kernel stream ended (${event.reason || event.code})`;
    for (const waiter of waiters.splice(0)) waiter({ ended });
  };
  const receive = () =>
    new Promise<any>((resolve) => {
      if (inbox.length) resolve(inbox.shift());
      else if (ended) resolve({ ended });
      else waiters.push(resolve);
    });
  const receiveOrFail = async () => {
    const message = await receive();
    if (message.ended) throw new Error(message.ended);
    if (message.exit) throw new Error(`the kernel exited: ${message.exit.reason ?? message.exit.code}`);
    return message;
  };

  // ---- this page's key for the gateway (DPoP, ES256)
  const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])) as CryptoKeyPair;
  const exported = (await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey;
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
  const thumbprint = toBase64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })))),
  );
  socket.send(JSON.stringify({ jsonrpc: "2.0", id: "p1", method: "hello", params: { protocol: 1, purpose: "kernel", jwk, jkt: thumbprint } }));
  const hello = await receiveOrFail();
  if (!hello.result) throw new Error(`the kernel refused the hello: ${JSON.stringify(hello.error ?? hello).slice(0, 200)}`);
  const token: string = hello.result.token;
  let nonce: string = hello.result.nonce;
  const tokenHash = toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))));

  const proof = async (method: string, url: string) => {
    const header = base64UrlText(JSON.stringify({ typ: "dpop+jwt", alg: "ES256", jwk }));
    const claims = base64UrlText(
      JSON.stringify({ jti: toBase64Url(crypto.getRandomValues(new Uint8Array(24))), htm: method, htu: url, iat: Math.floor(Date.now() / 1000), ath: tokenHash, nonce }),
    );
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(`${header}.${claims}`));
    return `${header}.${claims}.${toBase64Url(new Uint8Array(signature))}`;
  };
  let requestCount = 0;
  const request = async (rpc: string, ref: Record<string, string | number>, body?: unknown) => {
    requestCount += 1;
    const route = ROUTES[rpc];
    const frame: Record<string, unknown> = {
      id: `t${requestCount}`,
      rpc,
      ref,
      auth: `DPoP ${token}`,
      dpop: await proof(route.method, SYNTHETIC_BASE + route.path(ref)),
      accept: rpc === "g.events" ? "text/event-stream" : "application/json",
    };
    if (body !== undefined) frame.body = JSON.stringify(body);
    socket.send(JSON.stringify(frame));
    return frame.id as string;
  };
  const answer = async (id: string) => {
    for (;;) {
      const message = await receiveOrFail();
      if (message.id === id && "status" in message) {
        nonce = message.headers?.["dpop-nonce"] ?? nonce;
        return { status: message.status as number, body: message.body ? JSON.parse(message.body) : null };
      }
    }
  };

  const bound = await answer(await request("g.bind", {}, {}));
  if (bound.status >= 300) throw new Error(`the kernel refused to bind: ${bound.status}`);
  let runCount = 0;
  return {
    async run(code, onEvent) {
      runCount += 1;
      const runId = `r${runCount}`;
      const started = await answer(await request("g.run", { b: "b1" }, { request: runId, epoch: 1, payload: { code, mode: "python" } }));
      if (started.status !== 202) throw new Error(`the kernel refused the cell: ${started.status} ${JSON.stringify(started.body).slice(0, 160)}`);
      // (after: the event number to start from, a number: the gateway refuses any other type)
      const eventsId = await request("g.events", { b: "b1", r: runId, after: 0 });
      let last: CellEvent | undefined;
      for (;;) {
        const message = await receiveOrFail();
        if (message.id !== eventsId) continue;
        if (typeof message.chunk === "string") {
          for (const line of message.chunk.split("\n")) {
            if (!line.startsWith("data: ")) continue;
            const event = JSON.parse(line.slice(6)) as CellEvent;
            last = event;
            onEvent(event);
          }
        }
        if (message.end || "streamError" in message) return last;
      }
    },
    close() {
      try {
        socket.close();
      } catch {
        /* (closed) */
      }
      closeChannel();
    },
  };
}

/** The Python tab: a code box, Run (or Shift-Enter), and the output below. `open` starts a kernel session. */
export function mountPythonCell(root: HTMLElement, open: () => Promise<KernelSession>) {
  root.replaceChildren();
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, properties: Partial<HTMLElementTagNameMap[K]> = {}) =>
    Object.assign(document.createElement(tag), properties);
  const editor = make("textarea", {
    value: 'import sys, platform\nprint("Python", sys.version.split()[0], "on", platform.node())\nsum(i * i for i in range(10**6))',
    spellcheck: false,
    rows: 8,
  });
  editor.style.cssText = "width:100%;box-sizing:border-box;font:14px ui-monospace,monospace;padding:8px;";
  const runButton = make("button", { textContent: "Run (Shift-Enter)" });
  const state = make("span", { className: "hint" });
  const output = make("pre");
  output.style.cssText = "white-space:pre-wrap;font:13px ui-monospace,monospace;padding:8px;min-height:2em;border-top:1px solid #8884;";
  root.append(editor, make("div", {}), output);
  (root.children[1] as HTMLElement).append(runButton, " ", state);
  root.style.padding = "12px 16px";

  let session: Promise<KernelSession> | null = null;
  let running = false;
  const runCell = async () => {
    if (running) return;
    running = true;
    runButton.disabled = true;
    output.replaceChildren();
    const started = performance.now();
    state.textContent = "Running…";
    try {
      session ??= open();
      const kernel = await session;
      const last = await kernel.run(editor.value, (event) => {
        if (event.type === "stream" && typeof event.text === "string") {
          const span = make("span", { textContent: event.text });
          if (event.name === "stderr") span.style.color = "#c33";
          output.append(span);
        } else if (event.type === "display" && event.data) {
          const png = event.data["image/png"];
          if (typeof png === "string") output.append(make("img", { src: `data:image/png;base64,${png}` }), "\n");
          else if (typeof event.data["text/plain"] === "string") output.append(`${event.data["text/plain"]}\n`);
        }
      });
      const status = last?.outcome?.status ?? "done";
      state.textContent = `${status === "ok" ? "Done" : status} in ${Math.round(performance.now() - started)} ms`;
    } catch (error: any) {
      session = null;
      state.textContent = String(error?.message ?? error);
    } finally {
      running = false;
      runButton.disabled = false;
    }
  };
  runButton.onclick = runCell;
  editor.onkeydown = (event) => {
    if (event.key === "Enter" && event.shiftKey) {
      event.preventDefault();
      runCell();
    }
  };
  return {
    destroy() {
      session?.then((kernel) => kernel.close()).catch(() => {});
      session = null;
    },
  };
}
