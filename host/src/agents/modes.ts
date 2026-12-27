// What a conversation's agent may do on this host without asking, by its program's own modes: Claude Code's permission
// modes, and Codex's sandbox and approval policy. The host passes the chosen one to the program, which is what holds it
// (not this host); nothing chosen is as ever, everything the person's account can do. Only the person's paired browsers
// choose (chat.set); no tool of an agent's does. An open model's reach is chosen with the model (openmodel/).
//   - A mode is its parts' ids joined by "/" ("plan"; "workspace-write/on-request"). The first of each part is the
//     default, and a mode of defaults only is kept as none.
//   - One this host doesn't know (a newer host kept it) starts nothing: never taken for the default.
//   - An agent on any mode but the default works in a folder that isn't the home folder (folder.ts).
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
      { id: "plan", label: "Plan", about: "Explores and writes a plan, then asks before starting on it. Commands it runs while planning can change files, and it doesn't always ask about them." },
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
/** Is it a mode of this agent's? */
export const knowsMode = (agent: ChatAgent, mode: string) => { try { modeOf(agent, mode); return true; } catch { return false; } };
/** The mode a conversation held back gets on another agent: one that asks (none: that agent has no modes). */
export const carried = (to: ChatAgent) => MODES[to]?.careful;

/** What an agent may do: its program, its mode there (none: everything), whether it's held back on a program without
 *  modes, and the folder it works in. */
export type May = { agent: ChatAgent; mode?: string; held?: true; folder: string };
/** The modes of Claude Code known to allow nothing that the one named doesn't, or doesn't ask for first (as its own page on
 *  permission modes has them). Not plan in any: its commands may go to Claude's own check instead of the person. None in
 *  auto: it drops the person's broad allow rules, which the others keep. */
const WITHIN: Record<string, readonly string[]> = { default: ["dontAsk"], acceptEdits: ["dontAsk", "default"] };
const SANDBOXES = ["read-only", "workspace-write", "danger-full-access"];
/** May `a` do something without asking that `b` can't? No only where it's known: `b` may do everything, or both are on
 *  the same program, in the same folder, and `a`'s mode is within `b`'s. */
export function mayDoMore(a: May, b: May): boolean {
  if (!b.mode && !b.held) return false;
  if (!a.mode || !b.mode || a.agent !== b.agent || a.folder !== b.folder) return true;
  if (a.mode === b.mode) return false;
  if (a.agent === "claude") return !(Object.hasOwn(WITHIN, b.mode) && WITHIN[b.mode].includes(a.mode));
  if (a.agent !== "codex") return true;
  const [as, ap] = a.mode.split("/"), [bs, bp] = b.mode.split("/"), ai = SANDBOXES.indexOf(as), bi = SANDBOXES.indexOf(bs);
  if (ai < 0 || bi < 0 || ai > bi) return true;
  // (the same approvals in a narrower sandbox; or approvals that ask no later than b's do)
  return !(ap === bp || (bp === "on-request" && (ap === "untrusted" || (ap === "never" && as !== "danger-full-access"))));
}

/** Claude Code's flags for a mode. `quiet`: the host's own tools that are never asked about. Its own question tool goes
 *  (the host's ask_person is there for that): no one could answer it. */
export function claudeModeArgs(mode: string | undefined, quiet: readonly string[]): string[] {
  const m = mode === undefined ? undefined : modeOf("claude", mode);
  if (m === undefined) return ["--dangerously-skip-permissions"];
  return ["--permission-mode", m, "--permission-prompt-tool", "stdio", "--disallowedTools", "AskUserQuestion", ...(quiet.length ? ["--allowedTools", quiet.join(",")] : [])];
}
/** Codex's own flags for a mode: a command never asks for a wider reach with it (Codex tells a client like this one only
 *  of the command then, so the person would allow what they weren't shown); and its sandbox is what the mode's words say,
 *  whatever the person's own Codex settings add to it: no network, no other folder, and none of the temporary folders that
 *  hold the home folder or the host's own (`temps`). */
export const codexModeArgs = (mode: string | undefined, temps: { slashTmp: boolean; tmpdir: boolean } = { slashTmp: false, tmpdir: false }): string[] => (mode === undefined ? [] : [
  "features.exec_permission_approvals=false", "sandbox_workspace_write.network_access=false", "sandbox_workspace_write.writable_roots=[]",
  ...(temps.slashTmp ? ["sandbox_workspace_write.exclude_slash_tmp=true"] : []), ...(temps.tmpdir ? ["sandbox_workspace_write.exclude_tmpdir_env_var=true"] : []),
].flatMap((x) => ["-c", x]));
const SANDBOX_TYPES: Record<string, string> = { "danger-full-access": "dangerFullAccess", "workspace-write": "workspaceWrite", "read-only": "readOnly" };
/** Does Codex say it runs a thread as the mode has it (its answer to thread/start or thread/resume)? What it says
 *  otherwise, or null. */
export function codexDiffers(mode: string | undefined, r: any): string | null {
  const m = mode === undefined ? undefined : modeOf("codex", mode);
  if (m === undefined) return null;
  const [sandbox, policy] = m.split("/"), s = r?.sandbox;
  if (s?.type !== SANDBOX_TYPES[sandbox]) return `its sandbox is ${typeof s?.type === "string" ? s.type : "not known"}`;
  if (r.approvalPolicy !== policy) return `its approvals are ${JSON.stringify(r.approvalPolicy ?? null).slice(0, 80)}`;
  if (sandbox !== "danger-full-access" && s.networkAccess !== false) return "its commands have the network";
  if (sandbox === "workspace-write" && !(Array.isArray(s.writableRoots) && s.writableRoots.length === 0)) return "its commands can change files in other folders too";
  return null;
}
/** Codex's thread options for a mode. (What it asks goes to the person, whoever its own settings name.) */
export function codexModeOpts(mode: string | undefined): { approvalPolicy: string; sandbox: string; approvalsReviewer?: string } {
  const m = mode === undefined ? undefined : modeOf("codex", mode);
  if (m === undefined) return { approvalPolicy: "never", sandbox: "danger-full-access" };
  const [sandbox, approvalPolicy] = m.split("/");
  return { approvalPolicy, sandbox, approvalsReviewer: "user" };
}
