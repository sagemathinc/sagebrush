// The Claude models the host offers, each by its exact API ID, so the menu says which version runs ("Opus 5.6", not
// "Opus") and Claude Code is always started with that exact ID (--model), never an alias it resolves on its own.
//   - Updated with each Claude Code pin bump (pins.json): every ID here is one the pinned Claude Code knows (2.1.354
//     added Opus 5.6 and Sonnet 5.6).
//   - Only the newest model of each line is offered; an older one isn't. A conversation's saved model counts as its
//     line's current one: an alias ("opus"), an older ID (claude-opus-5-5), or a dated one all run, and show, as the
//     line's ID here. No model, or one naming no line here, is the default: the first, Opus.
export type ClaudeLine = "opus" | "fable" | "sonnet" | "haiku";
export type ClaudeModel = { id: string; label: string; line: ClaudeLine };

/** In menu order; the first is the default. */
export const CLAUDE_MODELS: readonly ClaudeModel[] = Object.freeze([
  { id: "claude-opus-5-6", label: "Opus 5.6", line: "opus" },
  { id: "claude-fable-5-2", label: "Fable 5.2", line: "fable" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6", line: "sonnet" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5", line: "haiku" },
].map((m) => Object.freeze(m as ClaudeModel)));
export const DEFAULT_CLAUDE_MODEL = CLAUDE_MODELS[0].id;

/** The line a saved model names (an alias, an ID of any version, "opus[1m]", "opusplan"), or null if none. */
export function claudeLine(saved: string | undefined): ClaudeLine | null {
  const s = (saved ?? "").toLowerCase();
  // (Fable before Opus: no ID names both, but the order says which line wins if one ever did)
  for (const line of ["fable", "opus", "sonnet", "haiku"] as const) if (s.includes(line)) return line;
  return null;
}
/** The exact ID a Claude conversation runs, and shows, for its saved model (none, or no line: the default). */
export function claudeModel(saved: string | undefined): string {
  const line = claudeLine(saved);
  return (line && CLAUDE_MODELS.find((m) => m.line === line)?.id) || DEFAULT_CLAUDE_MODEL;
}
/** The list for clients (the menu), in order, the default first. */
export const claudeModelList = () => CLAUDE_MODELS.map((m) => ({ ...m }));
