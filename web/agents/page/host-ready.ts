// What a new chat on a host is offered: what can answer there now. The person's own choice always stands; this is only for
// a chat they haven't chosen for.
//   - The one used last there that is ready; else Claude Code or Codex, installed and signed in; else an open model that
//     has its key. With none of them, as ever: the last one, or Claude Code, with what it lacks said beside its name.
//   - What isn't known (the host hasn't said, or the program didn't) is no reason to pass one over.
import type { AgentKind, ChatSummary } from "../../workspace/hostlink/host-chats";
import type { HostModel } from "./host-models";
import type { Program } from "./host-facts";

export type Offer = { agent: AgentKind; model?: string; effort?: string };
/** `lacks`: what it hasn't got there ("" when it's ready, null when that isn't known); `size`: what installing it downloads. */
export type Standing = { lacks: "" | "program" | "sign-in" | "key" | "model" | null; size?: number; /** the model it had isn't there any more */ gone?: true };
/** `models`: the host's open models; null: not known, or it has none to offer. */
export type There = { program(agent: "claude" | "codex"): Program | null; models: readonly HostModel[] | null };

export function standingOf(there: There, c: { agent: AgentKind; model?: string }): Standing {
  if (c.agent === "open") {
    if (!there.models) return { lacks: null };
    const m = there.models.find((x) => x.id === c.model);
    if (!m && c.model) return { lacks: "model", gone: true };
    return { lacks: !m ? "model" : m.provider === "openrouter" && !m.key ? "key" : "" };
  }
  const p = there.program(c.agent);
  if (!p || p.asking) return { lacks: null };
  if (!p.installed) return { lacks: "program", ...(p.size ? { size: p.size } : {}) };
  if (p.accounts.some((a) => a.signedIn)) return { lacks: "" };
  return { lacks: p.accounts.length && p.accounts.every((a) => !a.asking && !a.unknown) ? "sign-in" : null };
}

/** `last`: what was chosen last in this browser for a new chat there. */
export function offerOf(there: There, last: Offer | undefined, chats: readonly ChatSummary[]): Offer {
  const used = [...(last ? [last] : []), ...[...chats].sort((a, b) => b.updated - a.updated).map(({ agent, model, effort }): Offer => ({ agent, ...(model ? { model } : {}), ...(effort ? { effort } : {}) }))]
    .filter((c) => c.agent === "claude" || c.agent === "codex" || (c.agent === "open" && !!c.model));
  const lacks = (c: Offer) => standingOf(there, c).lacks;
  // (an open model is never offered before the host has said that it has it)
  const may = (c: Offer) => { const l = lacks(c); return l === "" || (l === null && c.agent !== "open"); };
  const agents: Offer[] = [{ agent: "claude" }, { agent: "codex" }], open = (there.models ?? []).map((m): Offer => ({ agent: "open", model: m.id }));
  return used.find(may) ?? agents.find((c) => lacks(c) === "") ?? agents.find(may) ?? open.find(may) ?? used.find((c) => c.agent !== "open") ?? agents[0];
}

/** What it lacks, beside its name ("" when nothing, as far as is known). */
export function lackWords(s: Standing, sized = false): string {
  return s.lacks === "program" ? `not installed here${sized && s.size ? ` (${megabytes(s.size)})` : ""}` : s.lacks === "sign-in" ? "not signed in" : s.lacks === "key" ? "no key" : s.gone ? "model removed" : "";
}
export const megabytes = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`;
