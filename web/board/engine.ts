// The code engine of a board downloaded as HTML (export.ts; design/engines.md).
// A downloaded file is never cross-origin isolated, so the runner's broker
// (a SharedArrayBuffer) can't work there.  Python runs in the runner's files
// mode instead: RunnerWorker given the engine's bytes, in a sandboxed srcdoc
// frame with no network, whose worker reads them from blob: URLs.
//
// The bytes are carried in the file (gzip, base64: Download as HTML with
// "Include Python") or fetched from <site>/engine/<id>/, the engine this
// script was built with.  Each part is checked against the SHA-256 built into
// this script (__SB_ENGINE__), so neither an edited file nor a changed server
// can substitute an engine.  A board set to run with the latest engine
// (doc.engine "latest") takes the site's latest.json instead, if its api is
// this script's, each part checked against that engine's manifest (trusted
// as the site is, over HTTPS), whose format, id and api must be latest.json's
// and whose content must give that id (web/engine-id.mts, HARD-CAC-4); else,
// or offline, its own.  (The file itself is not signed: an edited file can
// name another site, or carry another script.)

import type { EngineParts } from "./code";
import { sha256Hex } from "../sha256";
import { engineIdText, isManifest } from "../engine-id.mts";
import { refusedByPolicy } from "./refused";

/** The engine this script was built with (web/build.ts): its id, its api, and its files' SHA-256s. */
declare const __SB_ENGINE__: { id: string; api: number; files: Record<string, string> } | undefined;
export const OWN_ENGINE = typeof __SB_ENGINE__ === "undefined" ? null : __SB_ENGINE__;

/** Where a downloaded file's engine comes from: the site it was downloaded from. */
export interface EngineRef { site: string; id: string }

/** Recovery belongs to the whole load, not the first language to fail.
 * Register a language before starting it; pending checks and any refusal
 * veto substitution. Tickets from replaced loads cannot change this one. */
export class EngineRecovery {
  private loads = new Map<string, { pending: boolean; failure: boolean | null }>();
  private revision = 0;
  reset() { this.loads.clear(); this.revision++; }
  track(mode: string, make: (unavailable: (recoverable: boolean) => void) => EngineParts): EngineParts {
    const state = { pending: true, failure: null as boolean | null };
    this.loads.set(mode, state);
    this.revision++;
    const current = () => this.loads.get(mode) === state;
    const parts = make((yes) => { if (current()) state.failure = state.failure === false ? false : yes; });
    return { ...parts, module: async () => {
      try { return await parts.module(); }
      catch (e) { if (current() && state.failure === null) state.failure = false; throw e; }
      finally { if (current()) state.pending = false; }
    } };
  }
  action(select: () => void): (() => boolean) | null {
    const allowed = () => this.loads.size > 0 && [...this.loads.values()].every((s) => !s.pending && s.failure !== false) && [...this.loads.values()].some((s) => s.failure === true);
    if (!allowed()) return null;
    const revision = this.revision;
    return () => {
      if (revision !== this.revision || !allowed()) return false;
      this.reset();
      select();
      return true;
    };
  }
}

/** The parts a downloaded file needs, of an engine with files `names`: the
 * Python library's sources (web/lib-chunks.mts), and for Sage its compiled
 * modules too (those of Sage's start and the scientific modules', which it
 * waits for). */
export const engineFiles = (sage: boolean, names: string[]) => [
  "sagebrush-worker.js", "sagebrush-engine.wasm", "sagebrush-notebook.js", "sagebrush-analyze.js", "sagebrush-viewer3d.js", "sagebrush-graphview.js",
  ...(names.includes("sagebrush-plotly.js") ? ["sagebrush-plotly.js"] : []),
  ...names.filter((n) => /^lib\/[\w.-]+\.src\.[0-9a-f]{16}\.json$/.test(n) || (sage && /^lib\/(core|sci|sage)\.pre\.[0-9a-f]{16}\.json$/.test(n))).sort(),
];
/** The parts a downloaded file with its Python carries: these, and the
 * licence texts of what they contain, which come with each copy and which
 * nothing needs to start. (An older engine has them in its worker.) */
export const carriedFiles = (sage: boolean, names: string[]) => [...engineFiles(sage, names), ...(names.includes("sagebrush-licenses.txt") ? ["sagebrush-licenses.txt"] : [])];

type Bytes = (name: string) => Promise<ArrayBuffer>;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
// (a page on plain http has no crypto.subtle)
export const sha256 = async (b: ArrayBuffer) => (globalThis.crypto?.subtle ? hex(await crypto.subtle.digest("SHA-256", b)) : sha256Hex(new Uint8Array(b)));

/** gzip, and base64 for a <script> (export.ts) */
export async function pack(b: ArrayBuffer): Promise<string> {
  const z = await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const u = new Uint8Array(z);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function unpack(s: string): Promise<ArrayBuffer> {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** The engine's parts this file carries (none: null). */
export function embedded(): Bytes | null {
  const els = document.querySelectorAll<HTMLScriptElement>('script[type="application/octet-stream"][data-sb-engine]');
  if (!els.length) return null;
  const by = new Map([...els].map((e) => [e.dataset.sbEngine!, e]));
  return async (name) => {
    const e = by.get(name);
    if (!e) throw new Error(`${name}: not in this file`);
    return unpack(e.textContent!.trim());
  };
}

/** The engine's parts carried in this file, as export.ts writes them again. */
export function embeddedText(): Map<string, string> {
  return new Map([...document.querySelectorAll<HTMLScriptElement>('script[type="application/octet-stream"][data-sb-engine]')].map((e) => [e.dataset.sbEngine!, e.textContent!.trim()]));
}

/** The engine's parts from `base` (<site>/engine/<id>/). */
/** An engine part that couldn't be had from `site`: it can't be reached (no network, or a local page that's gone), it
 * doesn't have it (404: an engine never published there), or the file's page policy doesn't let it be asked (an address a
 * policy can't name, or one that leads to another site). */
export class EnginePartError extends Error {
  constructor(message: string, readonly kind: "unreachable" | "missing" | "refused", readonly site: string) { super(message); }
}

export function fetched(base: string): Bytes {
  return async (name) => {
    let r: Response;
    // (a request that fails before any answer is a TypeError in every browser, whatever its words: Chrome's "Failed
    // to fetch", Safari's "Load failed", Firefox's "NetworkError when attempting to fetch resource.")
    const url = new URL(name, base);
    try { r = await fetch(url); } catch (e) {
      if (e instanceof TypeError) throw new EnginePartError(`${name}: ${e.message}`, (await refusedByPolicy(url.href)) ? "refused" : "unreachable", base);
      throw e;
    }
    if (r.status === 404) throw new EnginePartError(`${name}: 404 ${r.statusText}`, "missing", base);
    if (!r.ok) throw new Error(`${name}: ${r.status} ${r.statusText}`);
    return r.arrayBuffer();
  };
}

/** The engine's parts by way of the page this one is a frame of (`ask`: that page's answer, null if it gives none): a
 * frame with an origin of its own has no cache of the browser's to share, and would download them at every opening. What
 * that page doesn't give is fetched from the site. Either way each part is checked against its hash (checked). */
let given: ((engine: string, name: string) => Promise<ArrayBuffer | null>) | null = null;
export const engineFromParent = (ask: typeof given) => { given = ask; };
const siteParts = (id: string, site: string): Bytes => {
  const own = fetched(new URL(`engine/${id}/`, site).href);
  return async (name) => (await given?.(id, name).catch(() => null)) ?? own(name);
};

/** Why a file's code can't run, an engine part `name` missing (what follows "The code can't run here:"). */
export function whyNoEngine(e: EnginePartError, name: string): string {
  let host = e.site;
  try { host = new URL(e.site).host; } catch {}
  return e.kind === "missing"
    ? `this file's code needs parts of Sagebrush it doesn't carry (${name}), and ${host}, where it looks for them, doesn't have them: the version of Sagebrush it was made with isn't published there. Download it again in offline mode, so it carries them.`
    : e.kind === "refused"
    ? `this file's code needs parts of Sagebrush it doesn't carry (${name}), and a downloaded file can't fetch them from ${host}. Download it again in offline mode, so it carries them.`
    : `this file's code needs parts of Sagebrush it doesn't carry (${name}), from ${host}, which can't be reached (no network, or a page that isn't open any more). Download it again in offline mode, so it carries them.`;
}

/** Explicit recovery chosen by the reader, never an automatic substitution.
 * A newer API cannot safely talk to this file's old script; report that rather
 * than loading it, or quietly falling back to the unavailable pinned engine. */
export async function publicLatestEngine(): Promise<{ bytes: Bytes; id: string; names: string[] }> {
  if (!OWN_ENGINE) throw new Error("this file's script has no engine of its own");
  const site = "https://sagebrush.space/";
  const r = await fetch(new URL("engine/latest.json", site), { cache: "no-store" });
  if (!r.ok) throw new Error(`sagebrush.space: latest engine unavailable (HTTP ${r.status})`);
  const latest = await r.json();
  if (latest?.api !== OWN_ENGINE.api) throw new Error("sagebrush.space's latest engine needs a newer file reader; open this board's HTML on Sagebrush using Files, then Open as a board");
  if (typeof latest.id !== "string" || !/^[0-9a-f]{20}$/.test(latest.id)) throw new Error("sagebrush.space: invalid latest engine id");
  const base = new URL(`engine/${latest.id}/`, site).href;
  const manifest = await fetch(new URL("manifest.json", base), { cache: "no-store" });
  if (!manifest.ok) throw new Error(`sagebrush.space: engine manifest unavailable (HTTP ${manifest.status})`);
  const m = await manifest.json();
  if (!isManifest(m) || m.id !== latest.id || m.api !== OWN_ENGINE.api ||
      (await sha256(new TextEncoder().encode(engineIdText(m.api, m.files)).buffer as ArrayBuffer)).slice(0, 20) !== m.id) {
    throw new Error("sagebrush.space: invalid engine manifest (id, API or hash differs): refused");
  }
  const sums = Object.fromEntries(Object.entries(m.files).map(([k, v]) => [k, v.sha256]));
  return { bytes: checked(fetched(base), sums), id: m.id, names: Object.keys(sums) };
}

/** `bytes`, each part checked against its SHA-256 in `sums`. */
export function checked(bytes: Bytes, sums: Record<string, string>): Bytes {
  return async (name) => {
    const b = await bytes(name);
    if (!sums[name] || (await sha256(b)) !== sums[name]) throw new Error(`${name} is not the engine's own (its SHA-256 differs): refused`);
    return b;
  };
}

/** Where a downloaded file's code comes from, as `use` says: the latest
 * engine (if the site has one this script can talk to), else its own,
 * carried in the file or fetched by its id. */
export async function chooseEngine(ref: EngineRef, use: "pinned" | "latest" | undefined): Promise<{ bytes: Bytes; id: string; names: string[] }> {
  const own = OWN_ENGINE;
  if (!own || own.id !== ref.id) throw new Error("this file's script has no engine of its own");
  if (use === "latest") {
    try {
      const latest = await (await fetch(new URL("engine/latest.json", ref.site), { cache: "no-store" })).json();
      if (latest?.api === own.api && typeof latest.id === "string" && /^[0-9a-f]{20}$/.test(latest.id) && latest.id !== own.id) {
        const base = new URL(`engine/${latest.id}/`, ref.site).href;
        const m = await (await fetch(new URL("manifest.json", base))).json();
        if (isManifest(m) && m.id === latest.id && m.api === own.api && (await sha256(new TextEncoder().encode(engineIdText(m.api, m.files)).buffer as ArrayBuffer)).slice(0, 20) === m.id) {
          const sums = Object.fromEntries(Object.entries(m.files).map(([k, v]) => [k, v.sha256]));
          return { bytes: checked(fetched(base), sums), id: latest.id, names: Object.keys(sums) };
        }
      }
    } catch {}
  }
  // (a part the file doesn't carry, e.g. the Sage library in a file made
  // before offline mode carried every language's: from the site, checked the same)
  const carried = embedded(), site = siteParts(own.id, ref.site);
  return { bytes: checked(carried ? (name) => carried(name).catch(() => site(name)) : site, own.files), id: own.id, names: Object.keys(own.files) };
}

/** The engine's parts from `bytes`: all loaded and checked before Python
 * starts.  `math`: the file's own math module (sagebrush-math.js), for the
 * notebook's outputs. */
export function fileEngine(load: () => Promise<{ bytes: Bytes; names: string[] }>, o: { sage: boolean; math?: string | null; unavailable?: (recoverable: boolean) => void }): EngineParts {
  const urls = new Map<string, string>(), raw = new Map<string, ArrayBuffer>();
  const pending = new Map<string, Promise<string>>();
  let lazyBytes: Bytes | null = null, lazyNames: string[] = [];
  const type = (n: string) => (n.endsWith(".js") ? "text/javascript" : n.endsWith(".wasm") ? "application/wasm" : "application/json");
  return {
    async module() {
      const { bytes, names: all } = await load();
      // Include Python exports carry the lazy entry, but ordinary execution
      // still reads it only when a Plotly output asks for its renderer.
      lazyBytes = bytes; lazyNames = all;
      const names = engineFiles(o.sage, all).filter((n) => n !== "sagebrush-plotly.js");
      // Decide recovery only after every part has settled: a fast missing
      // part must not offer substitution while another part's hash is still
      // being checked. Any non-availability failure takes precedence.
      const results = await Promise.allSettled(names.map((n) => bytes(n)));
      const failed = results.flatMap((r, i) => r.status === "rejected" ? [{ name: names[i], error: r.reason }] : []);
      if (failed.length) {
        const refusal = failed.find((f) => !(f.error instanceof EnginePartError));
        o.unavailable?.(!refusal);
        const { name, error } = refusal ?? failed[0];
        throw new Error(error instanceof EnginePartError ? whyNoEngine(error, name) : String(error?.message ?? error));
      }
      const got = results.map((r) => (r as PromiseFulfilledResult<ArrayBuffer>).value);
      names.forEach((n, i) => { raw.set(n, got[i]); urls.set(n, URL.createObjectURL(new Blob([got[i]], { type: type(n) }))); });
      if (o.math) urls.set("sagebrush-math.js", URL.createObjectURL(new Blob([o.math], { type: "text/javascript" })));
      return import(urls.get("sagebrush-notebook.js")!);
    },
    // (the same bytes for each worker: Stop restarts it)
    worker: (mod) => new mod.RunnerWorker(null, { files: Object.fromEntries([...raw].filter(([n]) => /^(sagebrush-(worker\.js|engine\.wasm)|lib\/.*)$/.test(n))) }),
    analyzer: () => new Worker(urls.get("sagebrush-analyze.js")!),
    assets: () => ({
      assetUrl: (name: string) => urls.get(name),
      loadAsset: async (name: string) => {
        if (urls.has(name)) return urls.get(name)!;
        if (name !== "sagebrush-plotly.js" || !lazyBytes || !lazyNames.includes(name)) throw new Error(`${name}: not in this engine`);
        if (!pending.has(name)) pending.set(name, lazyBytes(name).then((value) => {
          const url = URL.createObjectURL(new Blob([value], { type: type(name) }));
          urls.set(name, url);
          return url;
        }).catch((error) => { pending.delete(name); throw error; }));
        return pending.get(name)!;
      },
    }),
  };
}
