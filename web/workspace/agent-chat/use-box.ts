// The small box a click on a message's tokens opens: what the turn ran on (model, thinking level), its tokens by kind,
// its time, and what it cost: what was paid, and what a subscription's part would cost through the provider's API. From the turn's own record (usage.ts); what isn't known isn't
// in it. HTML from fixed words, numbers, and the record's checked names, escaped.
import type { Turn } from "./events";
import { costOf, isCharged, openPriceOf, turnCost } from "./prices";
import { modelsOf, paidOf, tokensOf, type ModelUse } from "./usage";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const n = (x: number) => x.toLocaleString();

/** A model by the name people know it by ("Opus 5.6", "GPT-6.3-Astra"), out of its id; any other, as its agent named it. */
export function modelWords(id: string): string {
  const c = /^claude-([a-z]{3,12})-(\d{1,2})-(\d{1,2})(?:-\d{8})?$/.exec(id);
  if (c) return `${c[1][0].toUpperCase()}${c[1].slice(1)} ${c[2]}.${c[3]}`;
  const g = /^gpt-(\d{1,2}(?:\.\d{1,2})?)((?:-[a-z]{2,12}){0,2})$/.exec(id);
  return g ? `GPT-${g[1]}${g[2].replace(/-([a-z])/g, (_, x: string) => `-${x.toUpperCase()}`)}` : id;
}

/** A sign-in by its id: one the person hasn't named, as what it is ("Claude 2"). */
export const signInName = (id: string): string => { const m = /^(claude|codex)(?:-(\d{1,3}))?$/.exec(id); return m ? `${m[1] === "claude" ? "Claude" : "Codex"} ${m[2] ?? 2}` : id; };

/** An amount of money: to the cent, or as many places as a small one needs. */
export const usdWords = (x: number): string => (x === 0 ? "$0" : x < 0.00005 ? "under $0.0001" : `$${x < 0.01 ? x.toFixed(4) : x.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`);

const dayWords = (day: string) => { const d = new Date(`${day}T12:00:00`); return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
/** What the turn cost: `paid`, what was charged for it, and `api`, what a subscription's part of it would have cost
 *  through the API; two numbers that are never added. Each a row, and what it is, in words. [] and "": nothing's known. */
export function costOfTurn(turn: Turn): { rows: [string, string][]; words: string[] } {
  const all = modelsOf(turn.models), how = paidOf(turn.paid), rows: [string, string][] = [], words: string[] = [];
  const open = all.filter((m) => m.from && m.from !== "browser"), its = all.filter((m) => !m.from);
  const say = (label: string, c: { usd?: number; unknown: string[] }, sure = false) => { if (c.usd !== undefined) rows.push([label, `${sure ? "" : c.unknown.length ? "at least " : "about "}${usdWords(c.usd)}`]); };
  if (open.length) {
    const c = turnCost(open), said = open.every((m) => m.cost_usd !== undefined), who = open.every((m) => m.from === "openrouter") ? "OpenRouter" : "its provider";
    say("Paid", c, said);
    const day = open.map((m) => (m.cost_usd === undefined ? m.prices ?? openPriceOf(m.model)?.at : undefined)).find(Boolean);
    if (c.usd !== undefined) words.push(said ? `What ${who} charged` : `An estimate: ${who} didn't say what it charged, so it's by its prices${day ? ` of ${dayWords(day)}` : ""}`);
  }
  if (its.length) {
    const c = turnCost(its);
    if (isCharged("", how)) {
      say("Paid", c);
      if (c.usd !== undefined) words.push(`An estimate, by the prices of its API: paid ${how === "key" ? "with your API key" : "as your subscription's extra usage"}`);
      else words.push(how === "key" ? "Paid with your API key" : "Paid as your subscription's extra usage");
    } else {
      if (how === "plan") rows.push(["Paid", "in your subscription"]);
      say("API price", c);
    }
  }
  // (a model no price is known of: said, never left out of a sum without a word)
  const unknown = [...new Set(all.filter((m) => m.from !== "browser" && costOf(m) === undefined).map((m) => (m.model ? modelWords(m.model) : "a model it didn't name")))];
  if (unknown.length) words.push(`No price known for ${unknown.join(", ")}`);
  return { rows, words };
}

/** The name the host's sign-in list uses. Fill in who only when the person opens this panel. */
export function subscriptionHtml(turn: Turn, place?: string): string {
  const sub = turn.subscription;
  if (!sub || typeof sub.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sub.id)) return "";
  const name = sub.id === "default" ? `${place?.replace(/^on /, "") || "this host"}'s own` : signInName(sub.id);
  const who = typeof sub.identity === "string" && /^[a-f0-9]{32}$/.test(sub.identity) ? `<span data-identity="${sub.identity}"></span>` : "";
  return esc(name) + who;
}

export function useBox(turn: Turn, time: string, place?: string): string {
  const sub = subscriptionHtml(turn, place);
  const all = modelsOf(turn.models), main = all.filter((m) => !m.by), info = turn.info ?? {};
  const word = (v: unknown, re: RegExp) => (typeof v === "string" && re.test(v) ? v : undefined);
  const model = word(info.model, /^[A-Za-z0-9._:\/@[\]-]{1,128}$/) ?? main[0]?.model, effort = word(info.effort, /^[a-z0-9]{1,16}$/) ?? main[0]?.effort;
  const u = turn.usage ?? { input_tokens: 0, output_tokens: 0 }, num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : 0);
  // (its own model first, then what else worked in it)
  const order = [...all].sort((a, b) => Number(!!a.by || a.model !== model) - Number(!!b.by || b.model !== model));
  // (the thinking only where every model of the turn tells it apart)
  const thought = all.length && all.every((m) => m.thinking_tokens !== undefined) ? all.reduce((s, m) => s + m.thinking_tokens!, 0) : 0, searches = all.reduce((s, m) => s + (m.searches ?? 0), 0);
  const named = (m: ModelUse) => `${m.model ? modelWords(m.model) : "Unknown model"}${m.effort ? `, ${m.effort}` : ""}${m.by ? " (subagent)" : ""}`;
  const cost = costOfTurn(turn), rows: [string, string, string?][] = [
    ["Model", model ? modelWords(model) : "not known", model],
    // (an open model that has no levels has nothing here)
    ...(effort || !main.some((m) => m.from) ? [["Thinking level", effort ?? "not known"] as [string, string]] : []),
    ["New input", n(num(u.input_tokens))],
    ...(u.cache_read_tokens !== undefined ? [["Read from cache", n(num(u.cache_read_tokens))] as [string, string]] : []),
    ...(u.cache_write_tokens !== undefined ? [["Written to cache", n(num(u.cache_write_tokens))] as [string, string]] : []),
    ["Output", `${n(num(u.output_tokens))}${thought ? ` (${n(thought)} thinking)` : ""}`],
    ...(all.length > 1 ? order.map((m) => [named(m), `${n(tokensOf(m))} tokens`, m.model] as [string, string, string?]) : []),
    ...(searches ? [["Web searches", n(searches)] as [string, string]] : []),
    ...(time ? [["Time", time] as [string, string]] : []),
    ...cost.rows,
  ];
  return `<div class="use-box"><dl>${sub ? `<dt>Subscription</dt><dd>${sub}</dd>` : ""}${rows.map(([k, v, id]) => `<dt>${esc(k)}</dt><dd${id ? ` title="${esc(id)}"` : ""}>${esc(v)}</dd>`).join("")}</dl>${cost.words.map((w) => `<p>${esc(w)}.</p>`).join("")}${turn.outcome === "interrupted" ? `<p>It was stopped, so its last request may count more than this.</p>` : ""}<p><button type="button" class="use-all" data-use-all>All usage</button></p></div>`;
}
