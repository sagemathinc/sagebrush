// What a client may choose for a conversation (chat.set's model and effort), per agent: the Claude models the host
// offers, each by its exact version (claude-models.ts), and Claude Code's --effort levels, and Codex's own catalog on this
// host (`codex debug models`); and what each program runs on when nothing is chosen, as the program says it. A value
// chosen still goes through log.ts's OPT_RE (a letter or digit first), so the catalog can't put a flag on an argv.
import { readFileSync } from "node:fs";
import { validOption } from "../chats/log.ts";
import type { Subprocess } from "bun";
import { placeFor } from "../share.ts";
import { writeFileAtomic } from "../state-file.ts";
import { claudeModelList } from "./claude-models.ts";

export type ModelChoice = { slug: string; name: string; efforts?: string[]; isDefault?: boolean; /** its thinking level when none is chosen */ defaultEffort?: string };
/** `default`: what Codex runs on when no model is chosen (its configuration may name one that isn't in its list) */
export type Models = { claude: { models: ModelChoice[]; efforts: string[] }; codex: { models: ModelChoice[]; default?: { model: string; name: string; effort?: string } } };

/** (the default first: what a conversation with none chosen runs) */
export const CLAUDE_CHOICES: ModelChoice[] = claudeModelList().map((m, i) => ({ slug: m.id, name: m.label, ...(i ? {} : { isDefault: true }) }));
export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MAX_CODEX_MODELS = 40;
/** how long Codex may take to list its models, and how long a menu waits for that: less than a
 *  page waits for its answer (it has them the next time it asks) */
const CATALOG_MS = 180_000, MENU_MS = 10_000;
const CATALOG_BYTES = 1 << 20;

/** Codex's catalog from its own output (`codex debug models`): the listed models, by its priority, each with its
 *  reasoning levels; anything that isn't a plain option is left out. */
export function codexCatalog(out: string): ModelChoice[] {
  let j: any;
  try { j = JSON.parse(out); } catch { return []; }
  const list = Array.isArray(j?.models) ? j.models : [];
  return list
    .filter((m: any) => m && typeof m === "object" && m.visibility === "list" && typeof m.slug === "string" && validOption(m.slug))
    .sort((a: any, b: any) => (Number.isFinite(a.priority) ? a.priority : 99) - (Number.isFinite(b.priority) ? b.priority : 99))
    .slice(0, MAX_CODEX_MODELS)
    .map((m: any) => ({
      slug: m.slug,
      name: String(m.display_name ?? m.slug).slice(0, 60),
      efforts: (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : [])
        .map((l: any) => l?.effort).filter((e: unknown): e is string => typeof e === "string" && validOption(e)).slice(0, 10),
      ...(m.is_default === true ? { isDefault: true } : {}),
      ...(typeof m.default_reasoning_level === "string" && validOption(m.default_reasoning_level) ? { defaultEffort: m.default_reasoning_level } : {}),
    }));
}

/** What a turn with nothing chosen runs on, asked of the programs themselves: for Codex the person's config.toml
 *  counts, for Claude Code it's its own level for the model. None of it needs a model or uses a token. */
type Ask = { bin: string; env?: Record<string, string | undefined>; cwd?: string };
const ASK_MS = 30_000;
const isWord = (x: unknown): x is string => typeof x === "string" && validOption(x);

/** Lines of JSON to a program and back; null for an answer that didn't come. The program is ended when `f` is done. */
async function talk(argv: string[], o: Ask, idOf: (m: any) => unknown, f: (say: (m: unknown) => void, ask: (id: string | number, m: unknown) => Promise<any>) => Promise<void>): Promise<void> {
  const place = placeFor(argv, o.env);
  let p: Subprocess<"pipe", "pipe", "ignore">;
  try { p = Bun.spawn(place.argv, { stdin: "pipe", stdout: "pipe", stderr: "ignore", env: o.env, ...(o.cwd ? { cwd: o.cwd } : {}) }); } catch (e) { place.over(); throw e; }
  const waits = new Map<unknown, (m: any) => void>(), over = () => { for (const w of waits.values()) w(null); waits.clear(); };
  const timer = setTimeout(() => p.kill(9), ASK_MS);
  let gone = false;
  void (async () => {
    const dec = new TextDecoder();
    let buf = "";
    for await (const b of p.stdout) {
      buf += dec.decode(b, { stream: true });
      if (buf.length > CATALOG_BYTES) { p.kill(9); break; }
      for (let i; (i = buf.indexOf("\n")) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const m = JSON.parse(line), id = idOf(m); waits.get(id)?.(m); waits.delete(id); } catch {}
      }
    }
  })().catch(() => {}).finally(() => { gone = true; over(); });
  const say = (m: unknown) => { try { p.stdin.write(JSON.stringify(m) + "\n"); p.stdin.flush(); } catch {} };
  try { await f(say, (id, m) => (gone ? Promise.resolve(null) : new Promise((r) => { waits.set(id, r); say(m); }))); }
  finally { clearTimeout(timer); p.kill(9); await p.exited; place.over(); }
}

export type CodexDefaults = { model?: string; name?: string; effort?: string; /** each model's own level, unless the configuration names one for all */ levels: Record<string, string> };
export async function askCodexDefaults(o: Ask): Promise<CodexDefaults> {
  const d: CodexDefaults = { levels: {} };
  await talk([o.bin, "-c", "check_for_update_on_startup=false", "-c", "analytics.enabled=false", "app-server"], o, (m) => (m.method ? undefined : m.id), async (say, ask) => {
    const req = (id: number, method: string, params: unknown) => ask(id, { jsonrpc: "2.0", id, method, params }).then((m) => m?.result);
    if (!(await req(1, "initialize", { clientInfo: { name: "sagebrush-host", version: "1" } }))) return;
    say({ jsonrpc: "2.0", method: "initialized" });
    const [list, read] = await Promise.all([req(2, "model/list", { includeHidden: true }), req(3, "config/read", { ...(o.cwd ? { cwd: o.cwd } : {}) })]);
    const all = (Array.isArray(list?.data) ? list.data : []).filter((m: any) => isWord(m?.model)), set = read?.config;
    const its = isWord(set?.model_reasoning_effort) ? set.model_reasoning_effort : undefined;
    for (const m of all) { const e = its ?? m.defaultReasoningEffort; if (isWord(e)) d.levels[m.model] = e; }
    d.model = isWord(set?.model) ? set.model : all.find((m: any) => m.isDefault === true)?.model;
    if (!d.model) return;
    const one = all.find((m: any) => m.model === d.model);
    d.name = String(one?.displayName ?? d.model).slice(0, 60);
    d.effort = d.levels[d.model] ?? its;
  });
  return d;
}
/** Claude Code's own thinking level for each of the models offered. No folder's settings are read for it; an effortLevel
 *  in the person's settings.json doesn't count, neither here nor for a chat the host runs (2.1.354). */
export async function askClaudeLevels(o: Ask, models = CLAUDE_CHOICES.map((m) => m.slug)): Promise<Record<string, string>> {
  const levels: Record<string, string> = {};
  const argv = [o.bin, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--setting-sources", "user", "--settings", JSON.stringify({ disableAllHooks: true }), "--model", models[0]];
  await talk(argv, o, (m) => (m.type === "control_response" ? m.response?.request_id : undefined), async (_say, ask) => {
    let n = 0;
    const control = (request: unknown) => { const request_id = `models-${++n}`; return ask(request_id, { type: "control_request", request_id, request }).then((m) => (m?.response?.subtype === "success" ? m.response.response : null)); };
    for (const [i, model] of models.entries()) {
      if (i) await control({ subtype: "apply_flag_settings", settings: { model } });
      const a = (await control({ subtype: "get_settings" }))?.applied;
      // (its answer names the model it's for: one that didn't change says nothing of this one)
      if (a?.model === model && isWord(a.effort)) levels[model] = a.effort;
    }
  });
  return levels;
}

/** What's known of the choices, as kept beside the host's chats: said at once the next time the host starts. */
type Known = { codex: ModelChoice[]; codexDefault?: { model: string; name: string; effort?: string }; claude: Record<string, string> };
const readKnown = (file?: string): Known => {
  try {
    const j = JSON.parse(readFileSync(file!, "utf8")), levels = (v: unknown) => Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([k, x]) => isWord(k) && isWord(x))) as Record<string, string>;
    const d = j.codexDefault, one = (m: any): ModelChoice => ({ slug: m.slug, name: String(m.name ?? m.slug).slice(0, 60), efforts: (Array.isArray(m.efforts) ? m.efforts : []).filter(isWord).slice(0, 10), ...(m.isDefault === true ? { isDefault: true } : {}), ...(isWord(m.defaultEffort) ? { defaultEffort: m.defaultEffort } : {}) });
    return { codex: (Array.isArray(j.codex) ? j.codex : []).filter((m: any) => isWord(m?.slug)).slice(0, MAX_CODEX_MODELS).map(one), claude: levels(j.claude), ...(isWord(d?.model) ? { codexDefault: { model: d.model, name: String(d.name ?? d.model).slice(0, 60), ...(isWord(d.effort) ? { effort: d.effort } : {}) } } : {}) };
  } catch { return { codex: [], claude: {} }; }
};
/** …and asked again when this old (a model may come out, or the person change Codex's configuration) */
const FRESH_MS = 3600_000;

export type ChoicesOptions = {
  codexBin: () => string | Promise<string>; claudeBin?: () => string | Promise<string>;
  env?: (agent: "claude" | "codex") => Record<string, string | undefined>; cwd?: string;
  /** where what's known is kept; and told when the programs say something else than what was given before */
  file?: string; changed?: (m: Models) => void;
  log?: (s: string) => void; menuMs?: number;
};
/** The host's choices: Claude's fixed list, and Codex's catalog, asked of `codexBin` until it gives a non-empty one (a
 *  host without Codex, or a Codex without a catalog, offers its default model only: an empty list, asked again next
 *  time); and what each runs on when nothing is chosen. What's known is given at once, and asked again behind it. */
export function modelChoices(o: ChoicesOptions) {
  const known = readKnown(o.file);
  let codex: Promise<void> | null = null, claude: Promise<void> | null = null, codexAt = 0, claudeAt = 0;
  const now = (): Models => ({
    claude: { models: CLAUDE_CHOICES.map((m) => ({ ...m, ...(known.claude[m.slug] ? { defaultEffort: known.claude[m.slug] } : {}) })), efforts: CLAUDE_EFFORTS },
    codex: { models: known.codex, ...(known.codexDefault ? { default: known.codexDefault } : {}) },
  });
  /** `f` says what it read; kept, and told, if it's another thing. */
  const learn = (f: () => void) => {
    const was = JSON.stringify(known);
    f();
    if (JSON.stringify(known) === was) return;
    if (o.file) try { writeFileAtomic(o.file, JSON.stringify(known)); } catch (e) { o.log?.(`models: not kept (${(e as Error).message})`); }
    o.changed?.(now());
  };
  const readCodex = async () => {
    try {
      const bin = await o.codexBin(), env = o.env?.("codex"), place = placeFor([bin, "debug", "models"], env);
      let p: Subprocess<"ignore", "pipe", "ignore">;
      try { p = Bun.spawn(place.argv, { stdout: "pipe", stderr: "ignore", stdin: "ignore", env }); } catch (e) { place.over(); throw e; }
      void p.exited.then(() => place.over());
      const timer = setTimeout(() => p.kill(9), CATALOG_MS);
      const [out, d] = await Promise.all([new Response(p.stdout).text().finally(() => clearTimeout(timer)), askCodexDefaults({ bin, env, cwd: o.cwd }).catch((): CodexDefaults => ({ levels: {} }))]);
      const list = out.length > CATALOG_BYTES ? [] : codexCatalog(out);
      if (!list.length) return;
      codexAt = Date.now();
      learn(() => {
        known.codex = list.map((m) => { const { isDefault, defaultEffort, ...x } = m, e = d.levels[m.slug] ?? defaultEffort; return { ...x, ...((d.model ? d.model === m.slug : isDefault) ? { isDefault: true } : {}), ...(e ? { defaultEffort: e } : {}) }; });
        const one = known.codex.find((m) => m.isDefault), effort = d.effort ?? one?.defaultEffort;
        if (d.model) known.codexDefault = { model: d.model, name: one?.name ?? d.name ?? d.model, ...(effort ? { effort } : {}) };
        else if (one) known.codexDefault = { model: one.slug, name: one.name, ...(effort ? { effort } : {}) };
        else delete known.codexDefault;
      });
    } catch (e) { o.log?.(`models: no Codex catalog (${(e as Error).message})`); }
  };
  const readClaude = async () => {
    try {
      const levels = await askClaudeLevels({ bin: await o.claudeBin!(), env: o.env?.("claude"), cwd: o.cwd });
      if (!Object.keys(levels).length) return;
      claudeAt = Date.now();
      learn(() => { known.claude = levels; });
    } catch (e) { o.log?.(`models: Claude Code didn't say its thinking levels (${(e as Error).message})`); }
  };
  return {
    async get(): Promise<Models> {
      // (an empty catalog isn't kept: Codex may be installed, or log in, after the first ask)
      if (Date.now() - codexAt > FRESH_MS) codex ??= readCodex().finally(() => { codex = null; });
      if (o.claudeBin && Date.now() - claudeAt > FRESH_MS) claude ??= readClaude().finally(() => { claude = null; });
      if (!known.codex.length && codex) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([codex, new Promise<void>((r) => { timer = setTimeout(r, o.menuMs ?? MENU_MS); })]);
        clearTimeout(timer);
      }
      return now();
    },
    /** Asked again at the next get(): a program or its sign-in changed. */
    stale() { codexAt = claudeAt = 0; },
    /** What a conversation with these choices runs on, as far as it's known. */
    runs(agent: string, model?: string, effort?: string): { model?: string; name?: string; effort?: string } {
      const m = now(), list = agent === "claude" ? m.claude.models : agent === "codex" ? m.codex.models : [];
      const d = agent === "codex" ? m.codex.default : undefined, slug = model || (agent === "claude" ? CLAUDE_CHOICES[0].slug : d?.model);
      if (!slug) return effort ? { effort } : {};
      const one = list.find((x) => x.slug === slug), e = effort || one?.defaultEffort || (slug === d?.model ? d?.effort : undefined);
      return { model: slug, name: one?.name ?? (slug === d?.model ? d.name : slug), ...(e ? { effort: e } : {}) };
    },
  };
}
