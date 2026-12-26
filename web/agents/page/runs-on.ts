// What a chat's agent runs on, in words: the model and thinking level chosen for it, or, when none is, the ones its
// program runs by default, as its host says them (chat.models). Never only "default" where the name is known.
import { modelWords } from "../../workspace/agent-chat/use-box";
import type { ModelChoice, Models } from "../../workspace/hostlink/host-chats";

export type Row = { v: string; t: string };
const str = (v: unknown): v is string => typeof v === "string" && !!v && v.length <= 200;

/** A menu's rows, the default's own row in its place among them and saying so quietly ("low (default)"), its value ""
 *  (it's whatever the program runs by default, also when that changes). `fallback`: the row when that isn't known. */
export function rows(all: readonly Row[], normal: Row | undefined, fallback: string): Row[] {
  if (!normal) return [{ v: "", t: fallback }, ...all];
  const row = { v: "", t: `${normal.t} (default)` };
  return all.some((x) => x.v === normal.v) ? all.map((x) => (x.v === normal.v ? row : x)) : [row, ...all];
}
/** The row chosen: the default's, when what's chosen is what it is anyway. */
export const rowOf = (chosen: string | undefined, normal: string | undefined) => (chosen && chosen !== normal ? chosen : "");

/** Codex's model when none is chosen, as its host says (an older one marks it in its list, or doesn't say). */
export function codexDefault(m: Models | null): { model: string; name: string; effort?: string } | undefined {
  const d = m?.codex.default;
  if (d && str(d.model)) return { model: d.model, name: str(d.name) ? d.name : modelWords(d.model), ...(str(d.effort) ? { effort: d.effort } : {}) };
  const x = m?.codex.models.find((y) => y.isDefault);
  return x && { model: x.slug, name: x.name, ...(x.defaultEffort ? { effort: x.defaultEffort } : {}) };
}
/** The thinking level of `model` (none: the default one) when none is chosen. */
export function defaultLevel(m: Models | null, agent: string, model: string | undefined): string | undefined {
  if (agent === "claude") return (model ? m?.claude.models.find((x) => x.slug === model) : m?.claude.models[0])?.defaultEffort;
  if (agent !== "codex") return undefined;
  const d = codexDefault(m);
  return m?.codex.models.find((x) => x.slug === (model || d?.model))?.defaultEffort ?? (!model || model === d?.model ? d?.effort : undefined);
}
/** What a chat with these choices runs on. `last`: what its latest turn said, for a host too old to say its defaults. */
export function runsOn(m: Models | null, list: readonly Pick<ModelChoice, "slug" | "name">[], c: { agent: string; model?: string; effort?: string }, last?: { model?: string; effort?: string }): { model: string; effort: string } {
  const d = c.agent === "codex" ? codexDefault(m) : c.agent === "claude" && list[0] ? { model: list[0].slug, name: list[0].name } : undefined;
  const slug = c.model || d?.model || (c.agent === "open" ? undefined : last?.model);
  const name = slug ? (list.find((x) => x.slug === slug)?.name ?? (slug === d?.model ? d.name : modelWords(slug))) : "";
  return { model: name, effort: c.agent === "open" ? "" : c.effort || defaultLevel(m, c.agent, slug) || (last?.model === slug ? last?.effort : undefined) || "" };
}

/** A host's answer to chat.models, or one kept in this browser: null for one that isn't. Only what's known here is taken of
 *  it, and only so much, as it's kept. */
export function modelsFrom(v: unknown): Models | null {
  const m = v as Models | null, words = (x: unknown) => (Array.isArray(x) ? x.filter(str).slice(0, 20) : []);
  const list = (x: unknown): ModelChoice[] => (Array.isArray(x) ? x.filter((y) => str(y?.slug) && str(y?.name)).slice(0, 60) : [])
    .map((y) => ({ slug: y.slug, name: y.name, ...(Array.isArray(y.efforts) ? { efforts: words(y.efforts) } : {}), ...(y.isDefault === true ? { isDefault: true } : {}), ...(str(y.defaultEffort) ? { defaultEffort: y.defaultEffort } : {}) }));
  if (!m || typeof m !== "object" || !m.claude || !m.codex) return null;
  const d = m.codex.default;
  return { claude: { models: list(m.claude.models), efforts: words(m.claude.efforts) }, codex: { models: list(m.codex.models), ...(d && str(d.model) ? { default: { model: d.model, name: str(d.name) ? d.name : d.model, ...(str(d.effort) ? { effort: d.effort } : {}) } } : {}) } };
}
