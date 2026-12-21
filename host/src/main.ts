// `sagebrush host`: the agent host itself. It puts the pieces together and runs until stopped:
//   - the transport (transport.ts): the person's devices reach it over the relay and/or loopback, end to end encrypted;
//   - the verbs: devices (verbs/device.ts) and conversations (verbs/chat.ts);
//   - the conversations (chats/chats.ts) on Claude Code or Codex (agents/), each turn on a subscription the pool
//     picks (agents/accounts.ts), fed what each program reports of its limits; the program's own record of the
//     conversation (Claude Code's transcript, Codex's rollout) kept in the conversation's folder (agent/), so a turn
//     on another subscription, or after a restart, resumes the same conversation;
//   - only a program the host checked (programs.ts find(): given, the host's own pinned copy, or the PATH's at least
//     its minimum version); with none, a turn says so and the pinned one is installed;
//   - the agents' tools (tools/): an MCP server each agent starts, relaying to the host's loopback tool endpoint,
//     where each conversation's own token says which conversation a call is from.
// It prints a one-time pairing link in this terminal, and only here (never in a message): the person opens it in the
// browser they want to pair.
//   bun host/src/main.ts [--dir <state folder>] [--name <host name>] [--work <agents' folder>] [--port <loopback port>]
//                        [--origin <page origin>]... [--relay <wss url>] [--site <page url>]
//   (a relay's sign-in token comes from the environment, SB_RELAY_TOKEN, never the command line; SB_CLAUDE and
//    SB_CODEX name the programs to run, if not the host's own pinned copies or the PATH's)
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { accountChoice } from "./agents/accounts.ts";
import { modelChoices } from "./agents/models.ts";
import { agentEnv } from "./agents/turn.ts";
import { agentName, agentPrograms, MIN_VERSION, type AgentKind, type ProgramsOptions } from "./agents/programs.ts";
import { Chats } from "./chats/chats.ts";
import { claudeMcpConfig, codexMcpEnv, codexMcpOverrides, defaultServer, type ServerCommand } from "./tools/agent-config.ts";
import { registerChatTools } from "./tools/chat-tools.ts";
import { startToolEndpoint } from "./tools/endpoint.ts";
import { ToolTable } from "./tools/table.ts";
import { startTransport } from "./transport.ts";
import { registerChatVerbs } from "./verbs/chat.ts";
import { VerbTable } from "./verbs.ts";

export const DEFAULT_ORIGINS = ["https://sagebrush.space", "https://dev.sagebrush.space"];
export const SYSTEM_TEXT = [
  "You are an agent on the person's own computer, run by Sagebrush's agent host. You work in their files, with their tools.",
  "When you need the person (a decision, something only they know, or to look at something), use the ask_person tool: it never waits, so ask, then finish your turn; their answer comes as their next message.",
].join("\n");

export type HostOptions = {
  dir: string;
  name: string;
  work: string;
  port?: number;
  origins: string[];
  relay?: { url: string; token?: string };
  site: string;
  given?: Partial<Record<AgentKind, string>>;
  /** the MCP server's program (default: this runtime running tools/server.ts) */
  server?: ServerCommand;
  /** how programs are found and pinned (tests: a stand-in PATH or registry) */
  programs?: Pick<ProgramsOptions, "which" | "pins" | "platform">;
  log?: (s: string) => void;
};

export function startHost(o: HostOptions) {
  const log = o.log ?? ((s: string) => console.log(s));
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  mkdirSync(o.work, { recursive: true });
  const programs = agentPrograms({ dir: o.dir, log, given: o.given, ...o.programs });
  // (never a program the host didn't check: none found means the pinned one is installed, and the turn says so)
  const bin = (k: AgentKind) => () => {
    const f = programs.find(k);
    if (f) return f.bin;
    void programs.install(k).catch((e) => log(`[agents] ${agentName(k)} wasn't installed: ${(e as Error).message}`));
    throw new Error(`${agentName(k)} isn't installed here (or the one on the PATH is older than ${MIN_VERSION[k]}): the host is installing its pinned version now; send again in a minute`);
  };
  const dirs = (k: AgentKind) => () => programs.find(k)?.pathDirs ?? [];
  const accounts = accountChoice(o.dir, log);
  const server = o.server ?? defaultServer();
  const chatsDir = join(o.dir, "chats");
  // (the program's own record of a conversation, kept in the conversation's folder: written whole, then renamed in)
  const keptDir = (chat: string) => join(chatsDir, chat, "agent");
  const keep = (chat: string, from: string, name: string) => {
    const d = keptDir(chat);
    mkdirSync(d, { recursive: true, mode: 0o700 });
    const to = join(d, name), tmp = `${to}.${process.pid}.part`;
    copyFileSync(from, tmp);
    // (a copy keeps the program's own mode: the host's copy is the host's alone)
    chmodSync(tmp, 0o600);
    renameSync(tmp, to);
  };

  const tools = new ToolTable(log);
  let chats: Chats | null = null, transport: ReturnType<typeof startTransport> | null = null;
  // (the tool endpoint first: the drivers give each conversation its address and token; anything that fails after it
  //  started stops it again, and whatever else had started)
  const endpoint = startToolEndpoint({ tools, known: (c) => !!chats?.get(c), log });
  try {
    const verbs = new VerbTable(log);
    chats = new Chats({
      dir: chatsDir,
      claude: {
        cwd: o.work, bin: bin("claude"), pathDirs: dirs("claude"), mcp: (chat) => claudeMcpConfig(server, endpoint.url, endpoint.tokenFor(chat)), system: SYSTEM_TEXT,
        onTranscript: (chat, f) => keep(chat, f, "claude-transcript.jsonl"),
        kept: (chat) => join(keptDir(chat), "claude-transcript.jsonl"),
        onRateLimit: (account, info) => accounts.report("claude", account, info),
      },
      codex: {
        cwd: o.work, bin: bin("codex"), pathDirs: dirs("codex"),
        overrides: [...["check_for_update_on_startup=false", `developer_instructions=${JSON.stringify(SYSTEM_TEXT)}`, "analytics.enabled=false", "feedback.enabled=false"].flatMap((kv) => ["-c", kv]), ...codexMcpOverrides(server)],
        env: (chat) => codexMcpEnv(endpoint.url, endpoint.tokenFor(chat)),
        onRollout: (chat, f, rel) => { keep(chat, f, "codex-rollout.jsonl"); writeFileSync(join(keptDir(chat), "codex-rollout.rel"), rel, { mode: 0o600 }); },
        kept: (chat) => {
          const f = join(keptDir(chat), "codex-rollout.jsonl"), r = join(keptDir(chat), "codex-rollout.rel");
          if (!existsSync(f) || !existsSync(r)) return null;
          const rel = readFileSync(r, "utf8").trim();
          return rel && rel.length <= 512 && !rel.split(/[\\/]/).includes("..") && !rel.startsWith(sep) && !rel.startsWith("/") ? { file: f, rel } : null;
        },
        onRateLimit: (account, info) => accounts.report("codex", account, info),
      },
      account: (meta) => accounts.account(meta),
      onLimited: (meta) => accounts.limited(meta),
      onEvent: (e) => transport?.notify("chat.event", { event: e }),
      onList: () => transport?.notify("chat.list", { chats: chats!.list() }),
      log,
    });
    registerChatTools(tools, chats);
    registerChatVerbs(verbs, chats, modelChoices({ codexBin: bin("codex"), env: () => agentEnv(), log }));
    transport = startTransport({ stateDir: o.dir, verbs, host: { name: o.name }, relay: o.relay, loopback: o.port === undefined ? undefined : { port: o.port, origins: o.origins }, log });
  } catch (e) {
    try { transport?.stop(); } catch {}
    try { chats?.stopAll(); } catch {}
    endpoint.stop();
    throw e;
  }
  const t = transport!, c = chats!;
  return {
    transport: t, chats: c, tools, endpoint, programs, accounts,
    /** A one-time pairing link for this terminal only: the pairing goes in the fragment, never the query. */
    pairingLink() { const p = t.pairing(); return { link: `${o.site.replace(/\/+$/, "")}/agents/#${p.query}`, code: p.code, expires: p.expires }; },
    stop() { t.stop(); c.stopAll(); endpoint.stop(); },
  };
}

if (import.meta.main) {
  const { values: v } = parseArgs({
    options: {
      dir: { type: "string" }, name: { type: "string" }, work: { type: "string" }, port: { type: "string" },
      origin: { type: "string", multiple: true }, relay: { type: "string" }, site: { type: "string" },
    },
  });
  const port = v.port === undefined ? 0 : Number(v.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error("--port: a port number"); process.exit(2); }
  if (v.relay && !/^wss?:\/\//.test(v.relay)) { console.error("--relay: a ws:// or wss:// URL"); process.exit(2); }
  const host = startHost({
    dir: resolve(v.dir ?? join(homedir(), ".sagebrush-host")),
    name: (v.name ?? hostname()).slice(0, 80),
    work: resolve(v.work ?? homedir()),
    port,
    origins: v.origin?.length ? v.origin : DEFAULT_ORIGINS,
    relay: v.relay ? { url: v.relay, ...(process.env.SB_RELAY_TOKEN ? { token: process.env.SB_RELAY_TOKEN } : {}) } : undefined,
    site: v.site ?? DEFAULT_ORIGINS[0],
    given: { ...(process.env.SB_CLAUDE ? { claude: process.env.SB_CLAUDE } : {}), ...(process.env.SB_CODEX ? { codex: process.env.SB_CODEX } : {}) },
  });
  const p = host.pairingLink();
  console.log(`Sagebrush agent host "${host.transport.keys.id}" is running${host.transport.loopbackPort ? ` (loopback port ${host.transport.loopbackPort})` : ""}.`);
  console.log(`To pair a browser, open this link in it (it works once, for 5 minutes; never send it to anyone):\n  ${p.link}`);
  const stop = () => { host.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
