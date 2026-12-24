// What a conversation's agent may do on this host without asking, by its program's own modes: Claude Code's permission
// modes, and Codex's sandbox and approval policy. The host passes the chosen one to the program, which is what holds it
// (not this host); nothing chosen is as ever, everything the person's account can do. Only the person's paired browsers
// choose (chat.set); no tool of an agent's does. An open model's reach is chosen with the model (openmodel/).
//   - A mode is its parts' ids joined by "/" ("plan"; "workspace-write/on-request"). The first of each part is the
//     default, and a mode of defaults only is kept as none.
//   - One this host doesn't know (a newer host kept it) starts nothing: never taken for the default.
import type { ChatAgent } from "./programs.ts";

export type ModeChoice = { id: string; label: string; about: string };
export type ModePart = { label: string; choices: ModeChoice[] };
/** `careful`: what a conversation that wasn't on the default gets when it changes to this agent */
export type Modes = { parts: ModePart[]; careful: string };

export const MODES: Partial<Record<ChatAgent, Modes>> = {
  claude: {
    careful: "default",
    parts: [{ label: "Permission mode", choices: [
      { id: "bypassPermissions", label: "Bypass permissions", about: "Does everything without asking." },
      { id: "default", label: "Manual", about: "Asks before edits and most commands, not before most reading." },
      { id: "acceptEdits", label: "Accept edits", about: "Edits files in its folder, and moves and deletes them, without asking. Asks before most other things." },
      { id: "plan", label: "Plan", about: "Reads and makes a plan, then asks before starting on it." },
      { id: "auto", label: "Auto", about: "Claude checks each action itself, and can be wrong. Not every subscription has it." },
      { id: "dontAsk", label: "Don't ask", about: "Never asks. What would need asking is refused." },
    ] }],
  },
  codex: {
    careful: "workspace-write/on-request",
    parts: [
      { label: "Sandbox", choices: [
        { id: "danger-full-access", label: "Full access", about: "Commands can do everything." },
        { id: "workspace-write", label: "Workspace write", about: "Commands change files only in its folder and temporary folders. They can read all your files. No network." },
        { id: "read-only", label: "Read only", about: "Commands change no files. They can read all your files. No network." },
      ] },
      { label: "Approvals", choices: [
        { id: "never", label: "Never", about: "Never asks. What the sandbox stops, fails." },
        { id: "on-request", label: "On request", about: "Codex asks when it wants to go past the sandbox." },
        { id: "untrusted", label: "Untrusted", about: "Asks before every command it doesn't know to only read." },
      ] },
    ],
  },
};
const defaultOf = (m: Modes) => m.parts.map((p) => p.choices[0].id).join("/");

/** A mode chosen for `agent`, as it's kept: undefined for the default. Throws for one it hasn't. */
export function modeOf(agent: ChatAgent, mode: string): string | undefined {
  if (mode === "") return undefined;
  const m = MODES[agent], ids = mode.split("/");
  if (!m) throw new Error("mode: this agent has none to choose");
  if (ids.length !== m.parts.length || !m.parts.every((p, i) => p.choices.some((c) => c.id === ids[i]))) throw new Error(`mode: ${m.parts.map((p) => `one of ${p.choices.map((c) => c.id).join(", ")}`).join(", then / and ")}`);
  return mode === defaultOf(m) ? undefined : mode;
}
/** The mode a conversation has after changing agent, when it was on `mode`: never the default if it wasn't on it. */
export const carried = (to: ChatAgent, mode: string | undefined) => (mode === undefined ? undefined : MODES[to]?.careful);

/** Claude Code's flags for a mode. `quiet`: the host's own tools that are never asked about. Its own question tool goes
 *  (the host's ask_person is there for that): no one could answer it. */
export function claudeModeArgs(mode: string | undefined, quiet: readonly string[]): string[] {
  const m = mode === undefined ? undefined : modeOf("claude", mode);
  if (m === undefined) return ["--dangerously-skip-permissions"];
  return ["--permission-mode", m, "--permission-prompt-tool", "stdio", "--disallowedTools", "AskUserQuestion", ...(quiet.length ? ["--allowedTools", quiet.join(",")] : [])];
}
/** Codex's own flags for a mode: a command never asks for a wider reach with it. Codex tells a client like this one only of
 *  the command then, so the person would allow what they weren't shown. */
export const codexModeArgs = (mode: string | undefined): string[] => (mode === undefined ? [] : ["-c", "features.exec_permission_approvals=false"]);
/** Codex's thread options for a mode. (What it asks goes to the person, whoever its own settings name.) */
export function codexModeOpts(mode: string | undefined): { approvalPolicy: string; sandbox: string; approvalsReviewer?: string } {
  const m = mode === undefined ? undefined : modeOf("codex", mode);
  if (m === undefined) return { approvalPolicy: "never", sandbox: "danger-full-access" };
  const [sandbox, approvalPolicy] = m.split("/");
  return { approvalPolicy, sandbox, approvalsReviewer: "user" };
}
