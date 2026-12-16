// Headless Chromium over the DevTools protocol, for the VM end-to-end (vm/browser.ts): one browser, any number of
// isolated contexts (each its own cookies and storage, as two devices or two people), a page in each.  No library: the
// protocol's own JSON messages over its WebSocket, as the portable server's browser tests drive it.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { message: string }; sessionId?: string };

export class Browser {
  private ws!: WebSocket;
  private n = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private listeners: ((m: Msg) => void)[] = [];
  version = "";
  private constructor(private proc: ChildProcess, private profile: string) {}

  /** Chromium headless; extra flags (e.g. a host map) as given */
  static async launch(bin = process.env.CHROME ?? "chromium", flags: string[] = []): Promise<Browser> {
    // (SB_PROFILE_ROOT: where the profile goes; a snap-confined Chromium sees only its own /tmp, so on the VM it is a
    // directory in the home)
    const profile = mkdtempSync(join(process.env.SB_PROFILE_ROOT ?? tmpdir(), "sb-vm-br-"));
    const proc = spawn(bin, ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,900", ...flags, "about:blank"], { stdio: "ignore" });
    const b = new Browser(proc, profile);
    let port = 0;
    for (let i = 0; i < 300 && !port; i++) {
      try {
        port = Number(readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
      } catch {}
      if (!port) await Bun.sleep(100);
    }
    if (!port) throw new Error("Chromium didn't start");
    const v = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as { webSocketDebuggerUrl: string; Browser: string };
    b.version = v.Browser;
    b.ws = new WebSocket(v.webSocketDebuggerUrl);
    await new Promise((r, j) => ((b.ws.onopen = r), (b.ws.onerror = j)));
    b.ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Msg;
      if (m.id && b.waiting.has(m.id)) {
        const w = b.waiting.get(m.id)!;
        b.waiting.delete(m.id);
        if (m.error) w.no(new Error(m.error.message));
        else w.ok(m.result);
      } else for (const l of b.listeners) l(m);
    };
    return b;
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    const id = ++this.n;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(l: (m: Msg) => void) {
    this.listeners.push(l);
  }

  /** A new isolated context (its own cookie jar and storage) with one page in it */
  async context(): Promise<Page> {
    const { browserContextId } = await this.send("Target.createBrowserContext", { disposeOnDetach: false });
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const p = new Page(this, sessionId, browserContextId);
    await p.send("Page.enable");
    await p.send("Runtime.enable");
    await p.send("Network.enable");
    return p;
  }

  async close() {
    try {
      this.ws.close();
    } catch {}
    const exited = this.proc.exitCode !== null ? Promise.resolve() : new Promise((r) => this.proc.once("exit", r));
    this.proc.kill();
    await Promise.race([exited, Bun.sleep(5000)]);
    rmSync(this.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

export class Page {
  /** the page's console and uncaught errors, kept for a failure's report */
  readonly log: string[] = [];
  /** every JavaScript dialog the page opened, in order */
  readonly dialogs: string[] = [];
  private failed = new Map<string, string>();
  dialogAnswer = true;
  promptText = "";
  constructor(private b: Browser, readonly session: string, readonly contextId: string) {
    b.on((m) => {
      if (m.sessionId !== session) return;
      if (m.method === "Runtime.consoleAPICalled") this.log.push(`console.${m.params.type}: ${(m.params.args ?? []).map((a: any) => a.value ?? a.description ?? "").join(" ").slice(0, 300)}`);
      if (m.method === "Runtime.exceptionThrown") this.log.push(`exception: ${String(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text).slice(0, 300)}`);
      // (every answer of 400 or more, its path only (no query): a failure's evidence)
      if (m.method === "Network.responseReceived" && m.params.response.status >= 400) {
        const line = `http ${m.params.response.status} ${m.params.type} ${String(m.params.response.url).split("?")[0].slice(0, 200)}`;
        this.failed.set(m.params.requestId, line);
      }
      // (its body, once loaded: an error's own words, at most 300 characters)
      if (m.method === "Network.loadingFinished" && this.failed.has(m.params.requestId)) {
        const line = this.failed.get(m.params.requestId)!;
        this.failed.delete(m.params.requestId);
        void this.send("Network.getResponseBody", { requestId: m.params.requestId }).then((r) => this.log.push(`${line}: ${String(r?.body ?? "").slice(0, 300)}`), () => this.log.push(line));
      }
      if (m.method === "Network.webSocketFrameReceived" && /error|refus/i.test(String(m.params.response?.payloadData ?? ""))) this.log.push(`ws: ${String(m.params.response.payloadData).slice(0, 400)}`);
      // (a confirm() or alert() blocks the page: each is recorded and answered as `dialogAnswer` says, OK by default)
      if (m.method === "Page.javascriptDialogOpening") {
        this.dialogs.push(`${m.params.type}: ${String(m.params.message).slice(0, 300)}`);
        void this.send("Page.handleJavaScriptDialog", { accept: this.dialogAnswer, promptText: this.promptText });
      }
    });
  }
  send(method: string, params: Record<string, unknown> = {}) {
    return this.b.send(method, params, this.session);
  }
  async ev<T = any>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value as T;
  }
  /** Navigate and wait for the load (and a settled readyState) */
  async go(url: string, settleMs = 300) {
    await this.send("Page.navigate", { url });
    for (let i = 0; i < 200; i++) {
      await Bun.sleep(50);
      try {
        if ((await this.ev("document.readyState")) === "complete" && (await this.ev("location.href")) !== "about:blank") break;
      } catch {}
    }
    await Bun.sleep(settleMs);
  }
  /** Fill the page's form (by field name) and submit it; wait for the next page */
  async submit(fields: Record<string, string>, form = "form") {
    await this.ev(`(() => { const f = document.querySelector(${JSON.stringify(form)}); ${Object.entries(fields).map(([k, v]) => `f.querySelector('[name=${JSON.stringify(k)}]').value = ${JSON.stringify(v)};`).join(" ")} f.submit(); })()`);
    await Bun.sleep(400);
    for (let i = 0; i < 200 && (await this.ev("document.readyState").catch(() => "loading")) !== "complete"; i++) await Bun.sleep(50);
  }
  /** Poll a page expression until it is truthy; its value, or null at the deadline */
  async until<T = any>(expression: string, ms = 20000, every = 200): Promise<T | null> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      try {
        const v = await this.ev<T>(expression);
        if (v) return v;
      } catch {}
      await Bun.sleep(every);
    }
    return null;
  }
  async screenshot(file: string) {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(file, Buffer.from(r.data, "base64"));
  }
  async cookies(): Promise<{ name: string; domain: string; value: string }[]> {
    return (await this.send("Network.getCookies")).cookies ?? [];
  }
}
