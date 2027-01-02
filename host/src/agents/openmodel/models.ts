// The host's open models: each an OpenAI-compatible model (OpenRouter's, or an endpoint of the person's: Ollama, LM
// Studio, vLLM, llama.cpp's server) with the KEY the person gave it, from a paired device, over the host's encrypted
// channel (verbs/models.ts). The keys stay on this host (the agent-credentials model: the host is the trust boundary;
// the person makes a scoped, low-value key for it, e.g. an OpenRouter key with a credit limit and an expiry):
//   - kept in state/open-models.json (a versioned state file, 0600), and nowhere else;
//   - never sent back: a client sees "…1234" (the last four characters), never the key;
//   - never in a conversation's log, on a command line, in a tool's environment, or in what a model is shown
//     (words.ts scrub: every known key, and anything shaped like one, out of tool results, errors and replies);
//   - sent to its own endpoint only, in the Authorization header.
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { readState, writeState, type StateFormat } from "../../state-file.ts";
import { catalogue, factsFrom, freshFacts, levelsOf, oneModel, usualLevel, type Facts } from "./facts.ts";
import { BATCH_ONLY, isBatchId, keyInfoOf, OPENROUTER, type KeyInfo } from "./words.ts";

export type ModelEntry = {
  id: string; provider: "openrouter" | "endpoint"; base: string; model: string; name: string; key: string; added: number;
  /** OpenRouter's word on its key (GET /key, asked here: a client never sees the key again) */
  keyInfo?: KeyInfo | null;
  /** OpenRouter privacy routing: providers that may store or train on prompts allowed (off: data_collection deny);
   *  zero-data-retention endpoints only */
  allowCollection?: boolean; zdr?: boolean;
  /** OpenRouter's web search for this model's turns (on unless the person turned it off) */
  web?: boolean;
  /** run (bash as the host's user) for this model: the person's explicit opt-in; absent or false, the model is strict
   *  (its file tools in the working folder only, no run): open models default to strict. */
  run?: boolean;
  /** the host's tools that read its other conversations ("chats"), and that read GitHub as this host's sign-in sees it
   *  ("gh"): each the person's own switch, off by default */
  readChats?: boolean; ghReads?: boolean;
  /** find_bookmark ("marks"): the person's bookmarks and history; their own switch too, off by default */
  readMarks?: boolean;
  /** the person's memory notes that fit a message, and their posts on the message board, given with its messages: their own
   *  switch too, off by default. (No host tool: its tag isn't in SWITCH_OF) */
  readNotes?: boolean;
  /** the model's reasoning settings and the room a reply needs, given: they go before the catalogue's */
  reasoning?: Record<string, unknown>; maxTokens?: number;
  /** what OpenRouter's catalogue says of it (facts.ts), as last asked */
  facts?: Facts;
};
/** What a client sees of a model: never its key. */
export type ModelView = Omit<ModelEntry, "key" | "run" | "readChats" | "ghReads" | "readMarks" | "readNotes" | "facts"> & {
  /** the thinking levels a conversation on it may choose (chat.set's effort), the least first, and the one that runs when
   *  none is chosen; its context in tokens. Only what the catalogue said: none for an endpoint of the person's own */
  levels?: string[]; level?: string; context?: number;
  key: string | null; /** the first model here with the same key: two keys are told apart by it, and nothing of a key goes out for that */ keyAs?: string; where: string; label: string; web: boolean; run: boolean; readChats: boolean; ghReads: boolean; readMarks: boolean; readNotes: boolean; warnings: string[] };
/** Said wherever a switch is on for a model: the person turned it on knowing this. */
export const RUN_WARNING = "Run is on: on a shared computer, this model's commands run as you and can read Sagebrush's keys and the stored model keys; text the model reads (web pages, files) could steer it.";
export const CHATS_WARNING = "Reading chats is on: this model can read and search the other conversations here (not private ones); what it reads there could steer it.";
export const GH_WARNING = "GitHub reads are on: this model's tools can read GitHub as the sign-in there sees it, private repositories included; what it reads there could steer it.";
export const MARKS_WARNING = "Bookmarks are on: this model can search your bookmarks and history, from all your devices; what it finds is sent to where the model runs.";
export const NOTES_WARNING = "Memory and the board are on: notes from your memory that fit a message (none marked \"Not for other people\"), and your posts on the message board, are sent to where the model runs.";
/** The switches, by the tag a host tool carries (tools/table.ts `uses`): a tool with a tag none of these name is never
 *  offered to an open model. */
export const SWITCH_OF: Record<string, "run" | "readChats" | "ghReads" | "readMarks"> = { run: "run", chats: "readChats", gh: "ghReads", marks: "readMarks" };

export const MODEL_ID_RE = /^[A-Za-z0-9._:\/@-]{1,128}$/;
export const OPEN_MODEL_ID_RE = /^om[0-9a-f]{8}$/;
const MAX_MODELS = 50;
const where = (m: Pick<ModelEntry, "provider" | "base">) => (m.provider === "openrouter" ? "OpenRouter" : (() => { try { return new URL(m.base).host; } catch { return "an endpoint"; } })());
/** (openrouter/free: OpenRouter's own router, which picks among the free ones) */
export const isFree = (m: Pick<ModelEntry, "model">) => /:free$/.test(m.model) || m.model === "openrouter/free";
/** Whether an address is this computer's or on a network of one's own, by how it's written (no name is looked up): what isNear
 *  says, names under .local, a name's last dot, IPv6's own-network addresses (fc00::/7), and such an IPv4 one inside an IPv6 one.
 *  Only for what a turn costs: where a key may go in the clear is isNear's alone. */
const isOwn = (base: string): boolean => {
  let h: string; try { h = new URL(base).hostname.toLowerCase().replace(/\.$/, ""); } catch { return false; }
  // (a URL writes ::ffff:127.0.0.1 as ::ffff:7f00:1)
  const v4 = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(h)?.slice(1).map((x) => parseInt(x, 16)).flatMap((n) => [n >> 8, n & 255]).join(".");
  return LOCAL_HOST.test(v4 ?? h) || /^[^[\]]+\.local$/.test(h) || /^\[f[cd][0-9a-f]{2}:/.test(h);
};
/** Whether what it's asked is known to cost the person money: at OpenRouter unless it's free; at an address of their own, where it
 *  takes a key and isn't this computer or the local network (whoever gives the key sends the bill). */
export const paidByUse = (m: Pick<ModelEntry, "provider" | "base" | "model" | "key">): boolean => {
  if (m.provider === "openrouter") return !isFree(m);
  return !!m.key && !isOwn(m.base);
};
export const modelLabel = (m: Pick<ModelEntry, "provider" | "base" | "name" | "model">) => `${m.name} · ${where(m)}${isFree(m) ? ", free" : ""}`;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
function checkEntry(v: unknown): ModelEntry {
  if (!isObj(v)) throw new Error("a model must be an object");
  if (typeof v.id !== "string" || !OPEN_MODEL_ID_RE.test(v.id)) throw new Error("a model's id");
  if (v.provider !== "openrouter" && v.provider !== "endpoint") throw new Error("a model's provider");
  for (const k of ["base", "model", "name", "key"]) if (typeof v[k] !== "string") throw new Error(`a model's ${k}`);
  if (!MODEL_ID_RE.test(v.model)) throw new Error("a model id");
  if (v.provider === "endpoint" && baseOf(v.base) !== v.base) throw new Error("an endpoint's URL");
  if (v.key.length > 400 || /\s/.test(v.key)) throw new Error("a model's key");
  for (const k of ["run", "readChats", "ghReads", "readMarks", "readNotes"]) if (v[k] !== undefined && typeof v[k] !== "boolean") throw new Error(`a model's ${k} choice`);
  if (!Number.isSafeInteger(v.added)) throw new Error("a model's added time");
  // (only what the catalogue said, and asked again: a damaged note of it is no reason to refuse the model)
  if (v.facts !== undefined) { const facts = factsFrom(v.facts), { facts: _, ...rest } = v; return { ...rest, ...(facts ? { facts } : {}) } as ModelEntry; }
  return v as ModelEntry;
}
export const OPEN_MODELS: StateFormat<{ models: ModelEntry[] }> = {
  name: "open models", version: 1,
  initial: () => ({ models: [] }),
  check: (d) => {
    if (!isObj(d) || !Array.isArray(d.models) || d.models.length > MAX_MODELS) throw new Error("models: a list");
    const models = d.models.map(checkEntry);
    if (new Set(models.map((m) => m.id)).size !== models.length) throw new Error("a model id twice");
    return { models };
  },
};

/** A host a key may go to over plain http: this computer, a private network address, or a .local name (an Ollama on the
 *  person's own network). Anything else: https only, so a key never crosses the internet in the clear. */
const LOCAL_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[a-z0-9-]+\.local)$/i;
/** Whether a base URL is on this computer or the person's own network. */
export const isNear = (base: string) => { try { return LOCAL_HOST.test(new URL(base).hostname); } catch { return false; } };
/** A base URL as kept: https (http for a local one), no credentials in it, no query or fragment, no trailing slash. */
export function baseOf(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || u.search || u.hash) return null;
    if (u.protocol !== "https:" && !(u.protocol === "http:" && LOCAL_HOST.test(u.hostname))) return null;
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch { return null; }
}

const recent = (at: number | undefined) => at !== undefined && Date.now() - at < 600_000;

export class ModelStore {
  private all: ModelEntry[];
  private readonly file: string;
  constructor(stateDir: string, private o: { openRouterBase?: string; keyInfo?: typeof keyInfoOf; catalogue?: typeof catalogue } = {}) {
    this.file = join(stateDir, "open-models.json");
    this.all = readState(this.file, OPEN_MODELS).models;
  }
  /** (written whole, then put in place: a failed write leaves the models as they were, in memory too) */
  private save(next: ModelEntry[]) { writeState(this.file, OPEN_MODELS, { models: next }); this.all = next; }
  view(m: ModelEntry): ModelView {
    const { key, ...rest } = m;
    const { run, readChats, ghReads, readMarks, readNotes, facts, ...shown } = rest, levels = levelsOf(facts), level = usualLevel(facts);
    const warnings = [...(run === true ? [RUN_WARNING] : []), ...(readChats === true ? [CHATS_WARNING] : []), ...(ghReads === true ? [GH_WARNING] : []), ...(readMarks === true ? [MARKS_WARNING] : []), ...(readNotes === true ? [NOTES_WARNING] : [])];
    return { ...shown, ...(levels.length ? { levels } : {}), ...(level ? { level } : {}), ...(facts?.context ? { context: facts.context } : {}), key: key ? (key.length >= 16 ? `…${key.slice(-4)}` : "set") : null, ...(key ? { keyAs: this.all.find((x) => x.key === key)?.id ?? m.id } : {}), where: where(m), label: modelLabel(m), web: m.web !== false, run: run === true, readChats: readChats === true, ghReads: ghReads === true, readMarks: readMarks === true, readNotes: readNotes === true, warnings };
  }
  list(): ModelView[] { return this.all.map((m) => this.view(m)); }
  private raw(id: string) { return this.all.find((x) => x.id === id) ?? null; }
  /** A model as used: an OpenRouter model always goes to this host's OpenRouter (whatever its file says). */
  get(id: string): ModelEntry | null { const m = this.all.find((x) => x.id === id); return m ? (m.provider === "openrouter" ? { ...m, base: this.o.openRouterBase ?? OPENROUTER } : m) : null; }
  /** Every key, for scrubbing what's shown. */
  keys(): string[] { return this.all.map((m) => m.key).filter((k) => k.length >= 8); }

  /** A model added by the person: the same provider, base and model replace one (its key kept if none is given). `keyOf`:
   *  it takes the key of that model, both OpenRouter's. */
  add(p: { provider: "openrouter" | "endpoint"; model: string; base?: string; name?: string; key?: string; keyOf?: string; allowCollection?: boolean; zdr?: boolean; web?: boolean; run?: boolean; readChats?: boolean; ghReads?: boolean; readMarks?: boolean; readNotes?: boolean; reasoning?: Record<string, unknown>; maxTokens?: number }): ModelView {
    const model = p.model.trim();
    if (!MODEL_ID_RE.test(model)) throw new Error("model: a model id (letters, digits, . _ : / @ -)");
    if (isBatchId(model)) throw new Error(BATCH_ONLY);
    const base = p.provider === "openrouter" ? (this.o.openRouterBase ?? OPENROUTER) : baseOf(p.base ?? "");
    if (!base) throw new Error("base: the endpoint's URL: https:// (http:// only for localhost or your own network), with no user, query or fragment (ending in /v1 as a rule)");
    const from = p.keyOf === undefined ? null : this.raw(p.keyOf);
    if (p.keyOf !== undefined && (p.provider !== "openrouter" || p.key !== undefined || from?.provider !== "openrouter" || !from.key)) throw new Error("keyOf: another OpenRouter model here whose key it takes, in place of a key");
    const key = from?.key ?? (p.key ?? "").trim();
    if (!from && /\s/.test(key)) throw new Error("key: it has a space or a line break in it: copy it again");
    if (!from && /[^\x21-\x7e]/.test(key)) throw new Error("key: there's a character in it that no key has: copy it again");
    if (key.length > 400 || (key && key.length < 8)) throw new Error("key: that doesn't look like a key (at least 8 characters, or none for an endpoint that takes none)");
    const was = this.all.find((m) => m.provider === p.provider && m.base === base && m.model === model);
    if (p.provider === "openrouter" && !key && !was?.key) throw new Error("key: OpenRouter needs your key");
    if (!was && this.all.length >= MAX_MODELS) throw new Error(`at most ${MAX_MODELS} open models on a computer`);
    const name = (p.name?.trim() || model.split("/").pop()!).replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 60);
    const m: ModelEntry = {
      id: was?.id ?? `om${randomBytes(4).toString("hex")}`, provider: p.provider, base, model, name, key: key || was?.key || "", added: Date.now(),
      ...((p.allowCollection ?? was?.allowCollection) ? { allowCollection: true } : {}), ...((p.zdr ?? was?.zdr) ? { zdr: true } : {}),
      ...((p.web ?? was?.web) === false ? { web: false } : {}),
      ...((p.run ?? was?.run) === true ? { run: true } : {}),
      ...((p.readChats ?? was?.readChats) === true ? { readChats: true } : {}),
      ...((p.ghReads ?? was?.ghReads) === true ? { ghReads: true } : {}),
      ...((p.readMarks ?? was?.readMarks) === true ? { readMarks: true } : {}),
      ...((p.readNotes ?? was?.readNotes) === true ? { readNotes: true } : {}),
      ...(p.reasoning ?? was?.reasoning ? { reasoning: p.reasoning ?? was!.reasoning } : {}), ...(p.maxTokens ?? was?.maxTokens ? { maxTokens: p.maxTokens ?? was!.maxTokens } : {}), ...(was?.facts ? { facts: was.facts } : {}), ...(from?.keyInfo ? { keyInfo: from.keyInfo } : {}),
    };
    this.save([...this.all.filter((x) => x !== was), m]);
    return this.view(m);
  }
  /** Its routing and search choices, changed by the person; all of them or none (a refused change changes nothing). */
  set(id: string, p: { allowCollection?: boolean; zdr?: boolean; web?: boolean; run?: boolean; readChats?: boolean; ghReads?: boolean; readMarks?: boolean; readNotes?: boolean; name?: string }): ModelView {
    const m = this.raw(id);
    if (!m) throw new Error("no such open model here");
    const next: ModelEntry = { ...m };
    if (p.allowCollection !== undefined) { if (p.allowCollection) next.allowCollection = true; else delete next.allowCollection; }
    if (p.zdr !== undefined) { if (p.zdr) next.zdr = true; else delete next.zdr; }
    if (p.web !== undefined) { if (p.web) delete next.web; else next.web = false; }
    for (const k of ["run", "readChats", "ghReads", "readMarks", "readNotes"] as const) if (p[k] !== undefined) { if (p[k]) next[k] = true; else delete next[k]; }
    if (p.name !== undefined) { const n = p.name.trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 60); if (!n) throw new Error("name: a name"); next.name = n; }
    this.save(this.all.map((x) => (x === m ? next : x)));
    return this.view(next);
  }
  remove(id: string): boolean {
    if (!this.raw(id)) return false;
    this.save(this.all.filter((m) => m.id !== id));
    return true;
  }
  private asking: Promise<void> | null = null;
  private failedAt = 0;
  /** the names that aren't in the list, each asked for by itself: since when, and (failed) when that was */
  private ones = new Map<string, { at: number; run: Promise<void> }>();
  private oneFailed = new Map<string, number>();
  private askedAt = 0;
  /** For how much longer a turn waits for what's being asked of its model: `ms` from when it was, not for each turn. */
  factsWait(ms: number, model: string): number {
    const at = this.asking ? this.askedAt : this.ones.get(model)?.at;
    return at === undefined ? 0 : Math.max(0, at + ms - Date.now());
  }
  /** What the catalogue says of the OpenRouter models here, asked if one of them hasn't been told of within a day (nor its
   *  price at all: facts of an older version); asked
   *  once for whoever waits. After a failure it isn't asked again for ten minutes, so an unreachable catalogue doesn't
   *  hold up every turn; a name asked for by itself that fails holds up no other model. Done once `model` is told of
   *  (none: all). Never throws. */
  refreshFacts(model?: string): Promise<void> {
    const old = (m: ModelEntry) => m.provider === "openrouter" && !(m.facts && (m.facts.unlisted || m.facts.price !== undefined) && freshFacts(m.facts)) && !this.ones.has(m.model) && !recent(this.oneFailed.get(m.model));
    if (!this.asking && this.all.some(old) && !recent(this.failedAt)) {
      this.askedAt = Date.now();
      this.asking = this.askList().finally(() => { this.asking = null; });
    }
    const rest = async () => { await Promise.all(model === undefined ? [...this.ones.values()].map((x) => x.run) : [this.ones.get(model)?.run]); };
    return this.asking ? this.asking.then(rest) : rest();
  }
  private told(facts: Map<string, Facts>) {
    if (facts.size) try { this.save(this.all.map((m) => { const f = m.provider === "openrouter" ? facts.get(m.model) : undefined; return f ? { ...m, facts: f } : m; })); } catch {}
  }
  private async askList() {
    const base = this.o.openRouterBase ?? OPENROUTER, said = await (this.o.catalogue ?? catalogue)(base).catch(() => null);
    if (!said) { this.failedAt = Date.now(); return; }
    const facts = new Map<string, Facts>(), at = this.askedAt, factsNow = (model: string) => this.all.find((m) => m.provider === "openrouter" && m.model === model)?.facts;
    const had = new Map(this.all.map((m) => [m.model, factsNow(m.model)]));
    for (const model of new Set(this.all.filter((m) => m.provider === "openrouter").map((m) => m.model))) {
      const f = said(model);
      if (f) facts.set(model, f);
      else if (!this.ones.has(model) && !recent(this.oneFailed.get(model))) this.ones.set(model, { at, run: oneModel(base, model).then((one) => {
        this.ones.delete(model);
        // (told of by a later list meanwhile: that holds)
        if (one) { this.oneFailed.delete(model); if (factsNow(model) === had.get(model)) this.told(new Map([[model, one]])); } else this.oneFailed.set(model, Date.now());
      }) });
    }
    this.told(facts);
  }
  /** The keys asked about now, each its last asking; and the asking whose answer each one's facts are. */
  private keyAsks = new Map<string, Promise<void>>(); private heard = new Map<string, number>(); private asks = 0;
  /** Its key's limit and usage, asked of OpenRouter now (kept with every model that has this key; not a secret). An answer
   *  that comes after a later asking's is dropped, and so is one about a key that was replaced meanwhile. Never throws. */
  async refreshKey(id: string): Promise<void> {
    const m = this.raw(id), key = m?.key;
    if (!m || m.provider !== "openrouter" || !key) return;
    const n = ++this.asks, has = (x: ModelEntry) => x.provider === "openrouter" && x.key === key;
    const run = (async () => {
      const info = await Promise.race([(this.o.keyInfo ?? keyInfoOf)(this.o.openRouterBase ?? OPENROUTER, key), new Promise<null>((r) => setTimeout(() => r(null), 8000))]).catch(() => null);
      if (!info || n < (this.heard.get(key) ?? 0) || !this.all.some(has)) return;
      this.heard.set(key, n);
      try { this.save(this.all.map((x) => (has(x) ? { ...x, keyInfo: info } : x))); } catch {}
    })();
    this.keyAsks.set(key, run);
    await run;
    if (this.keyAsks.get(key) === run) this.keyAsks.delete(key);
  }
  /** Until what's asked of keys now has come, `ms` at most. */
  async keysAsked(ms: number): Promise<void> {
    if (this.keyAsks.size) await Promise.race([Promise.all(this.keyAsks.values()), new Promise((r) => setTimeout(r, ms))]);
  }
}
