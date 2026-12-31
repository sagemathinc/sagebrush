// How each agent program is told about the host's MCP server (server.ts), so that the conversation's token never
// reaches a command line (other users of a computer can read every process's arguments):
//   - Claude Code: an MCP config with the token in the server's env, written to the conversation's private file
//     (claude.ts privateFile: 0600 in a 0700 folder of this user's), and passed as --mcp-config <that file>.
//   - Codex: -c overrides that name the server and list which environment variables it passes on (env_vars), by name
//     only; the values are in Codex's own environment (the driver's env option), which other users can't read.
import { fileURLToPath } from "node:url";
import { SERVER_NAME } from "./server.ts";

/** The MCP server's program: this runtime, running server.ts (a packaged build gives its own). */
export const SERVER_SCRIPT = fileURLToPath(new URL("./server.ts", import.meta.url));
export const ENV_URL = "SB_HOST_URL", ENV_TOKEN = "SB_HOST_TOKEN";

export type ServerCommand = { command: string; args: string[] };
/** Run from source: this runtime running server.ts. The packaged sagebrush-host (bun build --compile) has no source
 *  files beside it: it is its own MCP server, as `sagebrush-host tools-server`. */
export const defaultServer = (): ServerCommand => {
  const packaged = Bun.main.startsWith("/$bunfs/") || /^[A-Za-z]:\\~BUN\\/.test(Bun.main);
  return { command: process.execPath, args: packaged ? ["tools-server"] : [SERVER_SCRIPT] };
};

/** Claude Code's MCP config for one conversation (it goes in a private file, never on argv). */
export function claudeMcpConfig(server: ServerCommand, url: string, token: string): string {
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: { command: server.command, args: server.args, env: { [ENV_URL]: url, [ENV_TOKEN]: token } } } });
}

/** Codex's -c overrides for the MCP server: the program and the names of the variables it gets, never their values. */
export function codexMcpOverrides(server: ServerCommand): string[] {
  return [
    `mcp_servers.${SERVER_NAME}.command=${JSON.stringify(server.command)}`,
    `mcp_servers.${SERVER_NAME}.args=${JSON.stringify(server.args)}`,
    // (how long, in seconds, it waits for the server to start and for a tool's answer: on a busy machine they're late,
    //  not missing)
    `mcp_servers.${SERVER_NAME}.startup_timeout_sec=300`,
    `mcp_servers.${SERVER_NAME}.tool_timeout_sec=600`,
    `mcp_servers.${SERVER_NAME}.env_vars=${JSON.stringify([ENV_URL, ENV_TOKEN])}`,
  ].flatMap((kv) => ["-c", kv]);
}

/** The host's tools an agent needn't ask about in a mode that asks (agents/modes.ts): asking the person, and reading its
 *  own notes, watches and the board, showing them a file, saying what a turn is about, and what a fresh run says to its own conversation's agent. Not those that read or change files, other chats, or write to anyone. */
const QUIET = ["ask_person", "withdraw_question", "memory_search", "memory_index", "memory_read", "memory_brief", "board_read", "board_search", "list_agents", "usage_rate", "watches", "jobs", "sensors", "sensor_log", "open", "notify_agent", "turn_meta"];
export const claudeQuiet = QUIET.map((t) => `mcp__${SERVER_NAME}__${t}`);
export const codexQuiet = QUIET.flatMap((t) => ["-c", `mcp_servers.${SERVER_NAME}.tools.${t}.approval_mode="approve"`]);

/** Codex's environment for one conversation: where the host is and its token (inherited by its MCP server). */
export const codexMcpEnv = (url: string, token: string): Record<string, string> => ({ [ENV_URL]: url, [ENV_TOKEN]: token });
