// What a turn used, counted from what the agents' programs say as they run. Plain JavaScript with no imports: the host's
// drivers use it (host/src/agents/claude.ts, codex.ts, openmodel/driver.ts), the page's open models too, and it's put
// into /linux/frame's script whole (web/cloud/linux/gen-linux-client.mjs). usage.ts has its types, and reads it back.
//
// A turn's record is its last turn_usage event: {usage: the sums, models: one entry per model it used}. An entry's
// counts are disjoint, but for the ones said to be part of another:
//   input_tokens           new input (neither read from the cache nor written to it)
//   cache_read_tokens      read from the cache
//   cache_write_tokens     written to the cache; cache_write_1h_tokens, the part of those kept for an hour
//   output_tokens          written by the model; thinking_tokens, the part of those that was thinking
//   pictures               pictures sent, each time they were sent
//   searches, cost_usd     web searches, and what its program or provider says it cost
//   by: "subagent"         run by a subagent the turn started, where its program says so
//   from                   an open model: "openrouter", "own" (an endpoint of the person's) or "browser" (this one)
//   big                    by a prompt's length (PROMPT_TIERS): the part of the counts above that went with requests whose
//                          whole prompt was longer than that (some models cost more there)
// What a program doesn't say is left out, never guessed, and never written as 0.

/** The prompt lengths past which some model costs more (prices.ts). */
export const PROMPT_TIERS = [100000, 200000, 272000];
const COUNTS = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cache_write_1h_tokens", "thinking_tokens", "searches", "pictures"];
const PRICED = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "cache_write_1h_tokens"];
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const plus = (to, from, keys) => { for (const k of keys) if (num(from[k]) !== undefined) to[k] = (to[k] ?? 0) + from[k]; };
/** A request's whole prompt. */
const promptOf = (u) => (u.input_tokens ?? 0) + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0);
// (sums of money: no tail of 0.1 + 0.2)
const money = (x) => Math.round(x * 1e9) / 1e9;

/** Entries by model, thinking level, and whether a subagent ran them. */
export class UseSum {
  constructor() { this.all = new Map(); }
  /** `u`: one entry; `prompt`: the length of the one request it is, if it's one. */
  add(u, prompt) {
    const key = JSON.stringify([u.model ?? "", u.effort ?? "", u.by ?? "", u.from ?? ""]);
    let x = this.all.get(key);
    if (!x) this.all.set(key, (x = { ...(u.model ? { model: u.model } : {}), ...(u.effort ? { effort: u.effort } : {}), ...(u.by ? { by: u.by } : {}), ...(u.from ? { from: u.from } : {}) }));
    // (a cost is the entry's only while every part of it has one)
    const had = COUNTS.some((k) => x[k] !== undefined);
    if (num(u.cost_usd) !== undefined && (!had || x.cost_usd !== undefined)) x.cost_usd = money((x.cost_usd ?? 0) + u.cost_usd); else if (COUNTS.some((k) => u[k] > 0)) delete x.cost_usd;
    plus(x, u, COUNTS);
    for (const t of PROMPT_TIERS) {
      const part = prompt > t ? u : u.big?.[t];
      if (part) plus(((x.big ??= {})[t] ??= {}), part, PRICED);
    }
  }
  /** What's counted so far, and a new count from here. */
  take() { const r = this.list(); this.all.clear(); return r; }
  list() { return [...this.all.values()].filter((x) => COUNTS.some((k) => x[k] > 0) || x.cost_usd > 0); }
}

/** The turn's record so far, as its event; null when nothing is known of it. `more`: duration_ms, paid (usage.ts Paid), and context:
 *  how many tokens the conversation itself had after its last request ({tokens, model}), which its next turn reads again. */
export function usageEvent(models, more = {}) {
  if (!models.length) return null;
  const usage = { input_tokens: 0, output_tokens: 0 };
  for (const m of models) plus(usage, m, ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]);
  return { type: "turn_usage", usage, models, ...Object.fromEntries(Object.entries(more).filter(([, v]) => v !== undefined && v !== null)) };
}

/** Claude's own words for the counts: as the API gives a request's, and as Claude Code sums a session's (modelUsage). */
const fromApi = (u) => ({
  input_tokens: num(u?.input_tokens), output_tokens: num(u?.output_tokens), cache_read_tokens: num(u?.cache_read_input_tokens), cache_write_tokens: num(u?.cache_creation_input_tokens),
  cache_write_1h_tokens: num(u?.cache_creation?.ephemeral_1h_input_tokens), thinking_tokens: num(u?.output_tokens_details?.thinking_tokens), searches: num(u?.server_tool_use?.web_search_requests) || undefined,
});
const fromSession = (u) => ({
  input_tokens: num(u?.inputTokens), output_tokens: num(u?.outputTokens), cache_read_tokens: num(u?.cacheReadInputTokens), cache_write_tokens: num(u?.cacheCreationInputTokens),
  cache_write_1h_tokens: num(u?.cacheCreationEphemeral1hInputTokens), thinking_tokens: num(u?.thinkingTokens), searches: num(u?.webSearchRequests) || undefined, cost_usd: num(u?.costUSD),
});
const tidy = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/** What one Claude Code process used. Its results say what the SESSION has used so far, per model (modelUsage: every
 *  request, its subagents' and its own, a compaction's too), so a turn's part is what that grew by; a resumed session's
 *  first result already has what the session had saved, which its answer to get_usage says before (totals). A request no result came for (the
 *  turn was stopped, or the process ended) counts as its own messages said. */
export class ClaudeMeter {
  /** `resumed`: the session went on in a new process: how much it had used isn't known till totals() */
  constructor(resumed = false) {
    this.base = resumed ? null : {};
    this.seen = new Map(); // a request's message id -> what it used, as last said; none of them in a result yet
    this.now = new Map(); // the message being streamed, by the subagent's call it's in ("": its own)
    this.done = false; // a request ended since the process started
    this.context = null; // the conversation's size after its own last request (usageEvent)
    this.sum = new UseSum();
  }
  /** Its answer to get_usage: the session's totals at that moment. Too late once a request of ours has ended: those are in it. */
  totals(modelUsage) { if (!this.base && !this.done && modelUsage && typeof modelUsage === "object") this.base = this.read(modelUsage); }
  read(mu) { return Object.fromEntries(Object.entries(mu).map(([k, u]) => [k, { ...fromSession(u), model: typeof u?.canonicalModel === "string" && u.canonicalModel ? u.canonicalModel : k.replace(/\[[^\]]*\]$/, ""), guess: u?.costBasis === "unknown" }])); }
  /** Each line it writes, before anything else is made of it. */
  note(m) {
    const by = m.parent_tool_use_id ?? "";
    if (m.type === "stream_event") {
      const ev = m.event;
      if (ev?.type === "message_start" && ev.message?.id) { this.now.set(by, String(ev.message.id)); this.saw(String(ev.message.id), ev.message.model, ev.message.usage, !by); }
      else if (ev?.type === "message_delta" && ev.usage) { this.saw(String(m.api_message_id ?? this.now.get(by) ?? ""), undefined, ev.usage, !by); this.done = true; }
    } else if (m.type === "assistant" && m.message?.usage) { this.saw(String(m.message.id ?? ""), m.message.model, m.message.usage, !by); if (by) this.done = true; }
  }
  saw(id, model, usage, own = false) {
    if (!id || model === "<synthetic>" || !usage) return;
    const s = this.seen.get(id) ?? {};
    if (typeof model === "string" && model) s.model = model;
    // (a message's counts only grow as it's written, and one of its lines may say fewer of them than another)
    for (const [k, v] of Object.entries(tidy(fromApi(usage)))) s[k] = Math.max(s[k] ?? 0, v);
    this.seen.set(id, s);
    if (own && promptOf(s)) this.context = { tokens: promptOf(s) + (s.output_tokens ?? 0), ...(s.model ? { model: s.model } : {}) };
  }
  /** A result: what the session used since the last one. `effort`: the thinking level of `model`, the one it runs on. */
  result(m, model, effort) {
    const had = [...this.seen.values()], level = (id) => (id && id === model && effort ? { effort } : {});
    const next = m.modelUsage && typeof m.modelUsage === "object" ? this.read(m.modelUsage) : null;
    // (fewer than before: Claude Code started counting anew (/clear), and this is all since; but the result of a failure
    //  may say none at all, and then the messages are what's known)
    const less = !!next && !!this.base && Object.entries(this.base).some(([k, b]) => ["input_tokens", "output_tokens", "cache_read_tokens"].some((c) => (next[k]?.[c] ?? 0) < (b[c] ?? 0)));
    if (!next || !this.base || (less && m.is_error)) {
      // (no totals to compare with: what the messages said, or, with none, the result's own count of the main agent's)
      if (!had.length && m.usage) this.sum.add({ ...(model ? { model } : {}), ...level(model), ...tidy(fromApi(m.usage)) });
      this.flush(model, effort);
      if (next && !less) this.base = next; else if (less) this.base = null;
      return;
    }
    const from = less ? {} : this.base, big = new UseSum();
    for (const s of had) if (promptOf(s) > PROMPT_TIERS[0]) big.add(s, promptOf(s));
    const bigs = Object.fromEntries(big.list().map((x) => [x.model, x.big]));
    for (const [k, u] of Object.entries(next)) {
      const b = from[k] ?? {}, d = {};
      for (const c of [...COUNTS, "cost_usd"]) if (u[c] !== undefined) d[c] = Math.max(0, c === "cost_usd" ? money(u[c] - (b[c] ?? 0)) : u[c] - (b[c] ?? 0));
      if (u.guess) delete d.cost_usd;
      if (COUNTS.some((c) => d[c] > 0)) this.sum.add({ model: u.model, ...level(u.model), ...d, ...(bigs[u.model] ? { big: bigs[u.model] } : {}) });
    }
    this.base = next;
    this.seen.clear();
  }
  /** The requests no result came for, counted as they said. (A process that goes on after this may have them in its next
   *  result's totals: that one is counted by its messages too.) */
  flush(model, effort) {
    if (!this.seen.size) return;
    for (const s of this.seen.values()) this.sum.add({ ...s, ...(s.model && s.model === model && effort ? { effort } : {}) }, promptOf(s));
    this.seen.clear();
  }
  /** The turn's end: all it used. */
  end(model, effort) {
    if (this.seen.size) this.base = null;
    this.flush(model, effort);
    return this.sum.take();
  }
  /** So far, while the turn goes on. */
  soFar(model, effort) {
    const s = new UseSum();
    for (const x of this.sum.list()) s.add(x);
    for (const x of this.seen.values()) s.add({ ...x, ...(x.model && x.model === model && effort ? { effort } : {}) }, promptOf(x));
    return s.list();
  }
}

const CODEX = { inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 };
/** What one `codex app-server` used. It says, after each request, what the THREAD has used in all (total) and what the
 *  last request did (last); the same numbers come again, for a turn that was stopped, a compaction, a resumed thread, so
 *  only what the total grew by counts. A subagent's thread says its own, and is counted under its own model. */
export class CodexMeter {
  constructor() { this.sum = new UseSum(); this.threads = new Map(); this.models = new Map(); this.turns = new Set(); this.context = null; }
  /** Each note it sends. `main`: the conversation's thread; `model`, `effort`: what that runs on now. */
  note(m, main, model, effort) {
    const p = m.params ?? {}, th = String(p.threadId ?? main ?? "");
    if (m.method === "turn/started" && p.turn?.id) { this.turns.add(String(p.turn.id)); return false; }
    // (what a subagent runs on: said as it's made)
    const it = p.item;
    if (it?.type === "collabAgentToolCall") for (const id of Array.isArray(it.receiverThreadIds) ? it.receiverThreadIds : []) this.runs(id, it.model, it.reasoningEffort);
    if (it?.type === "subAgentActivity") this.runs(it.agentThreadId, it.model, it.reasoningEffort);
    if (m.method === "thread/started" && p.thread?.id && p.thread.id !== main) this.runs(p.thread.id, p.thread.model);
    if (m.method === "thread/settings/updated" && th !== main) this.runs(th, p.threadSettings?.model, p.threadSettings?.effort);
    if (m.method !== "thread/tokenUsage/updated" || !p.tokenUsage) return false;
    const read = (x) => Object.fromEntries(Object.keys(CODEX).map((k) => [k, num(x?.[k]) ?? 0]));
    // (a Codex that says no total: each request by itself)
    const last = read(p.tokenUsage.last);
    if (th === main && last.inputTokens) this.context = { tokens: last.inputTokens + last.outputTokens, ...(model ? { model } : {}) };
    const was = this.threads.get(th), total = p.tokenUsage.total ? read(p.tokenUsage.total) : null;
    let d = last;
    if (total) {
      // (a thread's first word: its last request is this process's if a turn started here made it; what a resumed thread
      //  says of itself was counted when it ran, and so was anything said before it's known which thread is the chat's)
      const from = was ?? (main && th !== main || this.turns.has(String(p.turnId)) ? Object.fromEntries(Object.keys(CODEX).map((k) => [k, Math.max(0, total[k] - last[k])])) : total);
      this.threads.set(th, total);
      d = Object.fromEntries(Object.keys(CODEX).map((k) => [k, total[k] - from[k]]));
      // (less than before: the thread was cut back, and what follows counts from here)
      if (Object.values(d).some((v) => v < 0)) return false;
    }
    if (!Object.values(d).some((v) => v > 0)) return false;
    const its = th === main ? { model, effort } : { by: "subagent", ...this.models.get(th) };
    const read_ = Math.min(d.cachedInputTokens, d.inputTokens), wrote = Math.min(d.cacheWriteInputTokens, d.inputTokens - read_);
    const says = (k) => p.tokenUsage.total?.[k] !== undefined || p.tokenUsage.last?.[k] !== undefined;
    this.sum.add({
      ...(its.model ? { model: its.model } : {}), ...(its.effort ? { effort: its.effort } : {}), ...(its.by ? { by: its.by } : {}),
      input_tokens: d.inputTokens - read_ - wrote, output_tokens: d.outputTokens, cache_read_tokens: read_, ...(says("cacheWriteInputTokens") ? { cache_write_tokens: wrote } : {}), ...(says("reasoningOutputTokens") ? { thinking_tokens: Math.min(d.reasoningOutputTokens, d.outputTokens) } : {}),
    }, d.inputTokens);
    return true;
  }
  runs(id, model, effort) {
    if (typeof id !== "string" || !id) return;
    const x = this.models.get(id) ?? {};
    if (typeof model === "string" && model) x.model = model;
    if (typeof effort === "string" && effort) x.effort = effort;
    this.models.set(id, x);
  }
}
