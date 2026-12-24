// The Claude models the host offers, each by its exact API ID, so the menu says which version runs ("Opus 5.6", not
// "Opus") and Claude Code is always started with that exact ID (--model), never an alias it resolves on its own.
//   - Updated with each Claude Code pin bump (pins.json): every ID here is one the pinned Claude Code knows (2.1.354
//     added Opus 5.6 and Sonnet 5.6).
//   - Only the newest model of each line is offered; an older one isn't. A conversation's saved model counts as its
//     line's current one: an alias ("opus"), an older ID (claude-opus-5-5), or a dated one all run, and show, as the
//     line's ID here. No model, or one naming no line here, is the default: the first, Opus. Only a whole name names a
//     line (claudeLine): chat.set refuses any other.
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

// (what names a line, whole names only, never a name with a line's name somewhere in it ("sonneteer", "unfabled"): the
//  line's alias ("opus"), one of Claude Code's own ("opusplan", "opus[1m]", "sonnet[1m]"), or an exact Claude model ID of
//  the line, of any version, dated or not: claude-opus-5-6, claude-sonnet-4-5-20250929, or the older claude-3-5-sonnet-20241022)
const LINES = "fable|opus|sonnet|haiku";
const NAMES_LINE = [
  new RegExp(`^(${LINES})$`),
  /^(opus)plan$/,
  /^(opus|sonnet)\[1m\]$/,
  new RegExp(`^claude-(${LINES})-\\d{1,2}(?:-\\d{1,2})?(?:-\\d{8})?$`),
  new RegExp(`^claude-\\d{1,2}(?:-\\d{1,2})?-(${LINES})(?:-\\d{8}|-latest)?$`),
];
/** The line a saved model names, or null if none: its alias ("opus"), one of Claude Code's own ("opusplan", "opus[1m]"),
 *  or an exact ID of the line, any version (claude-opus-5-5, claude-sonnet-4-5-20250929). */
export function claudeLine(saved: string | undefined): ClaudeLine | null {
  const s = (saved ?? "").toLowerCase();
  for (const re of NAMES_LINE) { const m = re.exec(s); if (m) return m[1] as ClaudeLine; }
  return null;
}
/** The exact ID a Claude conversation runs, and shows, for its saved model (none, or no line: the default). */
export function claudeModel(saved: string | undefined): string {
  const line = claudeLine(saved);
  return (line && CLAUDE_MODELS.find((m) => m.line === line)?.id) || DEFAULT_CLAUDE_MODEL;
}
/** The list for clients (the menu), in order, the default first. */
export const claudeModelList = () => CLAUDE_MODELS.map((m) => ({ ...m }));
