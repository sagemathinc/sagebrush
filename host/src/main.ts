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
// Run in a terminal it prints a one-time pairing link there, and only there (never in a message): the person opens it in
// the browser they want to pair. Under its service its output is a log, which others may be able to read: no link is made
// then, and it names the command that makes one (sagebrush-host pair).
//   sagebrush-host [run] [--dir <state folder>] [--name <host name>] [--work <agents' folder>] [--port <loopback port>]
//                        [--origin <page origin>]... [--relay <wss url>] [--site <page url>] [--update-url <release url>] [--channel dev|stable]
//   (without --port, the loopback port is the one this host's folder keeps: link/port.ts)
//   (from source: bun host/src/cli.ts run ...; installing it as a service, and upgrades: release/service.ts)
//   (a relay's sign-in token comes from the environment, SB_RELAY_TOKEN, or the file install keeps it in, never the
//    command line; SB_CLAUDE and
//    SB_CODEX name the programs to run, if not the host's own pinned copies or the PATH's)
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { accountChoice } from "./agents/accounts.ts";
import { keepDrawn } from "./agents/drawn.ts";
import { type FromProgram, openFromProgram } from "./messages/from-program.ts";
import { type MakeAgents, openMakeAgents } from "./agents/make-agents.ts";
import { claudeModel } from "./agents/claude-models.ts";
import { agentFolders } from "./agents/folder.ts";
import { runningPrograms } from "./agents/left.ts";
import { markBy, marked } from "./agents/marks.ts";
import { modelChoices } from "./agents/models.ts";
import { olderDaily } from "./agents/older-copies-run.ts";
import { openPacker } from "./agents/record-pack.ts";
import { PACKED, recordCopy } from "./agents/record-packed.ts";
import { agentEnv, keepRecord } from "./agents/turn.ts";
import { installs } from "./agents/prepare.ts";
import { type AgentFiles, openAgentFiles } from "./agentfile/files.ts";
import { openImport, type Import } from "./agentfile/take.ts";
import { AGENT_KINDS, agentName, agentPrograms, MIN_VERSION, type AgentKind, type ProgramsOptions, type ChatAgent } from "./agents/programs.ts";
import { ARCHIVED, Chats } from "./chats/chats.ts";
import { claudeMcpConfig, claudeQuiet, codexMcpEnv, codexMcpOverrides, codexQuiet, defaultServer, type ServerCommand } from "./tools/agent-config.ts";
import { ListChanges } from "./chats/list-changes.ts";
import { UsageBook } from "./chats/usage-book.ts";
import { TurnBook } from "./chats/turn-book.ts";
import { ReadMarks } from "./chats/read-marks.ts";
import { registerTurnVerbs } from "./verbs/turns.ts";
import { registerUsageVerbs } from "./verbs/usage.ts";
import { registerUsageTools } from "./tools/usage-tools.ts";
import { ChatIndex } from "./chats/search-index.ts";
import { registerChatTools } from "./tools/chat-tools.ts";
import { registerCheckTools, type CheckTools } from "./tools/check-tools.ts";
import { HostWhiteboards, registerWhiteboardTools } from "./tools/whiteboard-tools.ts";
import { registerFileTools } from "./tools/file-tools.ts";
import { Place, under } from "./files/place.ts";
import { worksIn } from "./drive/works-in.ts";
import { registerFsVerbs } from "./verbs/fs.ts";
import { openPageRuns, type PageRuns } from "./files/page-runs.ts";
import { Terms } from "./term/terms.ts";
import { registerTermVerbs } from "./verbs/term.ts";
import { commandHere, oldestFor, openKernels, type Kernels, type KernelsOptions } from "./kernels/kernels.ts";
import { registerKernelVerbs } from "./verbs/kernel.ts";
import { Drive, type DriveOptions, ownProgram } from "./drive/drive.ts";
import { siteOrigin } from "./drive/site.ts";
import { registerDriveVerbs } from "./verbs/drive.ts";
import { format, placeOf } from "./address.ts";
import { beforeMigration, inOwnRoom, ownRoomGives, whenWriteFails } from "./state-file.ts";
import { agentPaths } from "./files/agent-path.ts";
import { protectHost, roomKept } from "./share.ts";
import { PROGRAMS, systemText } from "./system-text.ts";
import { startToolEndpoint } from "./tools/endpoint.ts";
import { ToolTable } from "./tools/table.ts";
import type { DirectMode } from "./link/direct-offer.ts";
import { typedCode } from "../../web/workspace/hostlink/device-code.ts";
import { fingerprint } from "./sessions.ts";
import { startTransport } from "./transport.ts";
import { STOPPED, stopHere } from "./link/stop-here.ts";
import { loadKeys } from "./link/keys.ts";
import { pairingUrl } from "./link/pair-link.ts";
import { startAdmin, type Admin } from "./release/admin.ts";
import { DEFAULT_CHANNEL, builtInKeys, type Channel } from "./release/key.ts";
import { awayFrom, command, linkText, siteText, userName } from "./release/advice.ts";
import { plain } from "./release/ask.ts";
import { choosePort, keepPort, keptPort, portHelp, portTaken, portWhy } from "./link/port.ts";
import { DEFAULT_ORIGINS, dirOf, runOptions, siteNotAllowed } from "./options.ts";
import { b64u, relayOrigin } from "./relay/wire.ts";
import { readConfig, relayTokenFile, useStarter } from "./release/service.ts";
import { RESTART_CODE, Updater, endTrial, keepOlder, markHealthy, onTrial, readFailed, recount, settleMs, startFailed, startupCheck, trialWaits } from "./release/upgrade.ts";
import { stoppedFile, trace } from "./release/trace.ts";
import { VERSION } from "./release/version.ts";
import { registerAccountVerbs } from "./verbs/accounts.ts";
import { devicesFor } from "./verbs/device.ts";
import { listed, registerChatVerbs } from "./verbs/chat.ts";
import { registerMemoryVerbs } from "./verbs/memory.ts";
import { registerAddedVerbs } from "./verbs/added.ts";
import { registerMemoryTools } from "./tools/memory-tools.ts";
import { oneLine, openMemory } from "./memory/store.ts";
import { gardener as makeGardener } from "./memory/gardener.ts";
import { openAdded } from "./memory/added.ts";
import { openGlobal } from "./global/store.ts";
import { coordinatorOf, inProjects, openNaming, projectsOf } from "./global/projects.ts";
import { openCoordination } from "./global/coordinator.ts";
import { hasCredential, scrubCredentials } from "./secrets.ts";
import { bridgeMemory } from "./global/memory.ts";
import { openFolder } from "./state-file.ts";
import { bridgeBoard, SIGNED, withSigned } from "./global/board.ts";
import { registerGlobalVerbs } from "./verbs/global.ts";
import { openPeers } from "./peers/peers.ts";
import { type Ends, type EndsOptions, openEnds } from "./messages/ends.ts";
import { openMessages, type Messages } from "./messages/messages.ts";
import { registerCollectTool, registerMessageTools } from "./tools/message-tools.ts";
import { registerMessageVerbs } from "./verbs/messages.ts";
import { registerPeerVerbs } from "./verbs/peer.ts";
import { keptNote } from "./board/kept.ts";
import { type Board, openBoard } from "./board/store.ts";
import { openPerson } from "./board/person.ts";
import { openTell } from "./board/tell.ts";
import { registerBoardTools } from "./tools/board-tools.ts";
import { registerFindBookmark } from "./tools/find-bookmark.ts";
import { marksIn, seenIn } from "./global/marks.ts";
import { registerBoardVerbs } from "./verbs/board.ts";
import { openXchat, type Xchat } from "./xchat/xchat.ts";
import { registerXchatTools } from "./tools/xchat-tools.ts";
import { passOn, takeIn } from "./xchat/passed.ts";
import { visible } from "./xchat/texts.ts";
import { openWord, type Raw } from "./xchat/word.ts";
import { registerXchatVerbs } from "./verbs/xchat.ts";
import { contextNote, validateContext } from "./xchat/context-note.ts";
import { Checker, quote } from "./checks/checks.ts";
import { WakeBudget } from "./watches/budget.ts";
import { openTurnRate, type TurnRateOptions } from "./chats/turn-rate.ts";
import { openWatches, type Watches, type WatchesOptions } from "./watches/watches.ts";
import { AT_ONCE, AT_ONCE_ROOM, type Jobs, type JobsOptions, openJobs } from "./jobs/jobs.ts";
import { registerJobTools } from "./tools/job-tools.ts";
import { registerJobVerbs } from "./verbs/job.ts";
import { watchReach } from "./watches/reach.ts";
import { registerWatchTools, WATCH_USES } from "./tools/watch-tools.ts";
import { registerSensorApprovalVerbs, registerSensorVerbs } from "./verbs/sensor.ts";
import { openSensors, type Sensors } from "./sensors/sensors.ts";
import { registerSensorTools } from "./tools/sensor-tools.ts";
import { obj, str, VerbError } from "./verbs.ts";
import { ERR } from "./protocol.ts";
import { VerbTable } from "./verbs.ts";
import { ModelStore, paidByUse, SWITCH_OF } from "./agents/openmodel/models.ts";
import { openTools, pathFor, toolSpecs } from "./agents/openmodel/tools.ts";
import { calculator } from "./calc/run.ts";
import { openPackages } from "./calc/packages.ts";
import { MAX_STEPS } from "./agents/openmodel/driver.ts";
import type { PiSpec } from "./agents/openmodel/pi.ts";
import type { ModelEntry } from "./agents/openmodel/models.ts";
import { openClones, type Clones } from "./clones/clones.ts";
import { cargoMade, nodeMade, pythonMade } from "./drive/away-made.ts";
import { type AwayAsks, openAwayAsks, YOURS } from "./drive/away-asks.ts";
import { type Closed, type ClosedFolders, openClosed } from "./drive/closed.ts";
import { lineOf } from "./drive/short-room.ts";
import { openRoomTell, type RoomTell } from "./drive/room-tell.ts";
import { openReserve, type Reserve, sameDisk } from "./drive/reserve.ts";
import { asksFirst, Room, type Sample } from "./drive/room.ts";
import { cloudRoom } from "./drive/cloud-room.ts";
import { registerRoomTools } from "./tools/room-tools.ts";
import { REMADE } from "./drive/walk.ts";
import { openOwnRoom, OWN_ROOM, removePlain } from "./drive/reserve.ts";
import type { AwayCalls } from "./drive/away.ts";
import type { AwayHost } from "./drive/away-run.ts";
import { hasList, openAway, sweepLists } from "./drive/away-work.ts";
import { registerAwayTools } from "./tools/away-tools.ts";
import { registerCloseTools } from "./tools/close-tools.ts";
import { registerComputerTools } from "./tools/computer-tools.ts";
import type { Speeds } from "./drive/speed-words.ts";
import { registerAwayVerbs } from "./verbs/away.ts";
import { registerCloneTools } from "./tools/clone-tools.ts";
import { registerAgentFileVerbs } from "./verbs/agentfile.ts";
import { registerCloneVerbs } from "./verbs/clone.ts";
import { registerModelVerbs } from "./verbs/models.ts";
/** What a program makes again, by its folder's name, and what looks whether all in it is that program's. No other is ever left out of a closed folder's copy */
const MADE: Record<string, typeof nodeMade> = { node_modules: nodeMade, ".venv": pythonMade, venv: pythonMade, ".virtualenv": pythonMade, target: cargoMade };

export { DEFAULT_ORIGINS, dirOf };

export type HostOptions = {
  dir: string;
  name: string;
  work: string;
  /** the person's home folder (default: this OS user's): the Files tree and "~/" addresses start there */
  home?: string;
  port?: number;
  origins: string[];
  relay?: { url: string; token?: string };
  /** direct connections with the paired browsers (link/direct.ts); none: not taken */
  direct?: DirectMode;
  /** (tests) a program in the place of the process that holds them */
  directProgram?: string[];
  site: string;
  given?: Partial<Record<AgentKind, string>>;
  /** the MCP server's program (default: this runtime running tools/server.ts) */
  server?: ServerCommand;
  /** upgrades (release/): the admin endpoint, and the updater when there's an update URL (a function: asked at each
   *  check, so a new address is used without a restart) */
  release?: { version: string; updateUrl?: string | (() => string | undefined); keys: { active: string; recovery: string }; channel: Channel | (() => Channel | null); service?: boolean; exit?: (code: number) => void; checkAfterMs?: number; /** a new version's trial ends now */ trialOver?: () => void };
  /** open models (agents/openmodel/): strict mode (the person's per-host opt-in), the step cap, and for tests a
   *  stand-in OpenRouter or model */
  openModels?: { strict?: boolean; maxSteps?: number; openRouterBase?: string; spec?: (m: ModelEntry, web: () => boolean) => PiSpec };
  /** putting folders away and bringing them back (drive/away.ts); none: this host can't yet, the away.* verbs refuse and no
   *  agent has the tools */
  away?: AwayCalls;
  /** agents may ask to have folders closed (folder_close and its siblings). Off unless it's said, and on Linux alone: nothing takes
   *  a closed folder from its place on another system yet, so no room would come free (`system`, for tests: which one this is) */
  closing?: boolean;
  /** disk_room on a Mac too (tests): not offered there until a look on a real one has shown that the system asks the person nothing */
  roomOnMac?: boolean;
  /** one agent is told in time that this computer's disk fills up (drive/room-tell.ts); it needs nothing of `closing`. Off unless it's said */
  roomTells?: boolean;
  /** a file is kept back that the host gives up when the disk is full (drive/reserve.ts); only with `roomTells`, as somebody has to hear it. Off unless it's said: then one from before is removed */
  reserve?: boolean;
  /** the copies of the agents' own records are packed once their conversations are quiet (agents/record-pack.ts). Off unless it's said */
  packs?: boolean | Parameters<typeof openPacker>[0]["times"];
  /** once a day, which older copies of the agents' records could go (agents/older-copies-run.ts): counted in the log, or removed. Off unless it's said */
  olderCopies?: "count" | "remove";
  /** open models that may not run commands can calculate, under the system's lock (calc/run.ts). Off unless it's said */
  calculates?: boolean;
  /** a small file is kept back that only the host's own writes get when the disk is full: a message, a turn's log, the Trash's record (drive/reserve.ts openOwnRoom). Off unless it's said: then one from before is removed */
  ownRoom?: boolean;
  /** cloning agents (clones/clones.ts): on unless false. Off, the clone.* verbs refuse and no agent has the clone_agent
   *  tool */
  clone?: boolean;
  /** notebooks on this host (kernels/): for tests, a stand-in sagebrush command, shorter times */
  kernels?: Pick<KernelsOptions, "command" | "limits" | "program">;
  /** the folder saved to the person's cloud (drive/): for tests, shorter times and a stand-in saving process */
  drive?: Pick<DriveOptions, "times" | "saver">;
  /** the person's other hosts (peers/): for tests, shorter times */
  peers?: Parameters<typeof openPeers>[0]["times"];
  /** watches (watches/): for tests, shorter times */
  watches?: Pick<WatchesOptions, "every">;
  /** how often agents' turns begin by themselves: other numbers, and which turns are paid (tests) */
  turns?: Pick<TurnRateOptions, "limits" | "paid">;
  /** messages in a minute, from one agent to another and in all (tests) */
  inMinute?: { toOne: number; inAll: number };
  /** the agents' jobs (jobs/): for tests, smaller limits */
  jobs?: Pick<JobsOptions, "limits">;
  goesOn?: Partial<import("./chats/goes-on.ts").GoesOnTimes>;
  /** (tests) other times till what isn't urgent is given to an agent */
  soon?: Partial<typeof import("./chats/chats.ts").SOON>;
  /** …and how much is kept of those marked low (tests) */
  room?: Partial<typeof import("./chats/chats.ts").ROOM>;
  /** (tests) false: no agent goes back by itself */
  goesBack?: boolean;
  /** (tests) when it looks at who waits for whom, and how long another host is away before that is said */
  ends?: EndsOptions["times"];
  /** how programs are found and pinned (tests: a stand-in PATH or registry) */
  programs?: Pick<ProgramsOptions, "which" | "pins" | "platform">;
  /** tests: which system this is */
  system?: NodeJS.Platform;
  /** when a sign-in's program is asked how much of its limits is used (tests) */
  limits?: import("./agents/accounts.ts").AccountsOptions["limits"];
  log?: (s: string) => void;
};

const within = (root: string, p: string) => p === root || p.startsWith(root + sep);
/** A check's path ("/notes/x.md", from the working folder's root) as a real path under it, or null: no "..", a link
 *  that leads out of the folder isn't followed, and nothing under the host's own folders (`hidden`: its state, its
 *  keys) is ever looked at, even when the working folder holds them (it's the home folder by default). */
/** Where the agents work, for a client that shows this host's files: the home folder's path, and the working folder's as
 *  a path of those files ("/" for the home folder itself), null when it isn't in the home folder. */
export function workIn(homeDir: string, work: string): { home: string; work: string | null } {
  let home = resolve(homeDir);
  try { home = realpathSync(home); } catch {}
  return { home, work: work === home ? "/" : work.startsWith(home === sep ? sep : home + sep) ? "/" + work.slice(home === sep ? 1 : home.length + 1).split(sep).join("/") : null };
}
export function underWork(work: string, p: string, hidden: string[] = []): string | null {
  // (a path is from the folder's top, with or without its leading "/": "app.log" is /app.log, never /.app.log)
  const abs = resolve(work, "./" + p);
  if (abs !== work && !abs.startsWith(work + sep)) return null;
  if (hidden.some((h) => within(h, abs))) return null;
  // (the nearest part of it that exists must really be in the folder)
  let at = abs;
  for (;;) {
    try { const real = realpathSync(at); return within(work, real) && !hidden.some((h) => within(h, real)) ? abs : null; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT" && (e as NodeJS.ErrnoException).code !== "ENOTDIR") return null; }
    const up = resolve(at, "..");
    if (up === at) return null;
    at = up;
  }
}

/** On a Mac: a file or folder shown in the Finder there. (The path is an argument of its own, and begins with a slash) */
const showInFinder = (path: string) => { spawn("/usr/bin/open", ["-R", path], { stdio: "ignore" }).on("error", () => {}).unref(); };

export function startHost(o: HostOptions) {
  const log = o.log ?? ((s: string) => console.log(s));
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  // (before anything else is written: a start on a full disk writes too)
  const own = join(o.dir, "drive", "own-room"), ownRoom = o.ownRoom ? openOwnRoom({ file: own, log }) : null;
  if (ownRoom) ownRoomGives(ownRoom.give);
  else try { removePlain(own); } catch (e) { log(`[reserve] Sagebrush's own room isn't wanted, and couldn't be removed: ${(e as Error).message}`); }
  mkdirSync(o.work, { recursive: true });
  const programs = agentPrograms({ dir: o.dir, log, given: o.given, ...o.programs, installed: (k) => { accounts.installed(k); choices.stale(); transport?.notify("accounts.changed", {}); } });
  // (never a program the host didn't check. A turn whose program is missing waits while the pinned one is installed
  //  (agents/prepare.ts); anything else that would run it (the model menu's catalog) goes without)
  const bin = (k: AgentKind) => () => { const f = programs.find(k); if (!f) throw new Error(`${agentName(k)} isn't installed here yet`); return f.bin; };
  /** …once it's known, however long the program takes to say its version */
  const binSoon = (k: AgentKind) => async () => { await programs.findAsync(k); return bin(k)(); };
  const dirs = (k: AgentKind) => () => programs.find(k)?.pathDirs ?? [];
  const accounts = accountChoice(o.dir, log, {
    programs, limits: o.limits, work: o.work, running: (chat) => !!chats?.isRunning(chat), holds: (agent, chat) => !!chats?.[agent].holds(chat), drop: (agent, id) => chats?.[agent].dropAccount(id),
    changed: () => { choices.stale(); transport?.notify("accounts.changed", {}); },
    used: (accounts) => transport?.notify("accounts.used", { accounts }),
    endSignIns: async (agent, ids) => (await terms?.endSignIns(agent, ids)) ?? true,
  });
  // (what may be chosen for a chat, and what it runs on when nothing is: the programs say it, asked behind what's known)
  const signIn = (k: AgentKind) => { const at = accounts.accounts().find((a) => a.agent === k)?.configDir; return { ...agentEnv(), DISABLE_AUTOUPDATER: "1", ...(at ? { [k === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME"]: at } : {}) }; };
  const choices = modelChoices({ codexBin: binSoon("codex"), claudeBin: binSoon("claude"), env: signIn, cwd: o.work, file: join(o.dir, "models.json"), changed: (m) => transport?.notify("chat.models", m), log });
  const models = new ModelStore(o.dir, { openRouterBase: o.openModels?.openRouterBase });
  // (open models are strict unless the person turned run on for that model; this host may refuse run to all of them)
  const hostStrict = () => !!o.openModels?.strict;
  const strict = (m: ModelEntry) => hostStrict() || m.run !== true;
  // (the isolation profile, said plainly at every start: docs/openmodels.md)
  log(hostStrict()
    ? "[open models] strict on this computer: their file tools work in the working folder only, and none can run commands"
    : "[open models] strict by default: their file tools work in the working folder only, and they can't run commands; run is the person's per-model choice, and on this shared computer (profile 1) a model with run runs as this user and can read Sagebrush's keys and the stored model keys");
  const secrets = () => [...models.keys(), ...(o.relay?.token ? [o.relay.token] : [])];
  // (strict mode's working folder: never the whole home folder (its dotfiles are what other programs run and trust),
  //  so a host working in the home folder gives open models a folder of their own in it)
  const omStrictWork = resolve(o.work) === resolve(o.home ?? homedir()) ? join(o.home ?? homedir(), "sagebrush-open-models") : o.work;
  openFolder(omStrictWork, log);
  // (an open model's folder, and the host's tools it may get: those that reach nothing beyond the conversation, and
  //  those whose every reach the person turned on for this model; none of them on a host that refuses all reaches. Its
  //  tools and its conversation's watches (watches/reach.ts) both go by this)
  const openReach = (m: ModelEntry, isStrict = strict(m)) => ({
    cwd: isStrict ? omStrictWork : o.work, strict: isStrict, hostDir: o.dir,
    allow: new Set(hostStrict() ? [] : Object.entries(SWITCH_OF).filter(([, k]) => m[k] === true).map(([tag]) => tag)),
  });
  // (one file that is the notebook program, never a set command of several words: the lock lets in one program)
  const calc = o.calculates ? calculator({
    program: () => { const cmd = o.kernels?.command ? o.kernels.command() : commandHere(o.dir, home, oldestFor(o.kernels)).cmd; return cmd?.length === 1 && isAbsolute(cmd[0]) ? { path: cmd[0] } : { no: "this computer has no notebook program that can calculate under the lock" }; },
    allowed: (raw) => pathFor(raw, omStrictWork, true, o.dir), onProcess: (pid, runs) => agentProcess(pid, runs), log, packages: openPackages({ dir: join(o.dir, "calc-packages") }),
  }) : null;
  const server = o.server ?? defaultServer();
  const chatsDir = join(o.dir, "chats");
  // (the program's own record of a conversation, kept in the conversation's folder: written whole, then renamed in)
  const keptDir = (chat: string) => join(chatsDir, chat, "agent");
  /** The host's copies of what its program had of a chat. */
  const CLAUDE_KEPT = ["claude-transcript.jsonl", `claude-transcript.jsonl${PACKED}`], CODEX_KEPT = ["codex-rollout.jsonl", `codex-rollout.jsonl${PACKED}`, "codex-rollout.rel"];
  const putAside = (chat: string, why: string, its: string[], more: object = {}) => {
    const m = chats!.get(chat)!.meta, aside = join(keptDir(chat), `${why}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    mkdirSync(aside, { recursive: true, mode: 0o700 });
    writeFileSync(join(aside, "session.json"), JSON.stringify({ agent: m.agent, session: m.session, ...(m.thread ? { thread: m.thread } : {}), ...more }), { mode: 0o600 });
    for (const f of its) if (existsSync(join(keptDir(chat), f))) renameSync(join(keptDir(chat), f), join(aside, f));
  };
  /** …and those copies go, when the person clears the chat. (Only what putAside made: no link is followed) */
  const dropAside = (chat: string) => {
    let names: string[] = [];
    try { names = readdirSync(keptDir(chat)).filter((n) => /^lost-\d{4}-\d\d-\d\dT[\dZ-]+$/.test(n)); } catch {}
    for (const n of names) rmSync(join(keptDir(chat), n), { recursive: true, force: true });
  };
  const keep = (chat: string, from: string, name: string) => {
    const d = keptDir(chat);
    // (a copy keeps the program's own mode: the host's copy is the host's alone. On a full disk only a short one is the host's own room worth: a long one would take all of it)
    const copy = () => { mkdirSync(d, { recursive: true, mode: 0o700 }); keepRecord(from, join(d, name), 0o600); };
    if (statSync(from).size <= OWN_ROOM.copy) inOwnRoom(d, copy, statSync(from).size); else copy();
  };

  const tools = new ToolTable(log);
  // (what a host killed outright left running of its agents': ended, before anything runs)
  markBy(o.dir);
  const running = runningPrograms(join(o.dir, "programs"), log);
  const alone = running.endLeft();
  /** the agents' own programs, which a stop lets end their turns before they stand still (link/stop-here.ts) */
  const agentsRun = new Set<number>(), agentProcess = (pid: number | undefined, on: boolean) => { if (pid) agentsRun[on ? "add" : "delete"](pid); running.onProcess(pid, on); };
  /** everything here is stopped (link/stopping.ts) */
  const halted = () => !!transport?.stopping.paused, used = (key: string) => transport?.sessions.ranHere(key);
  let chats: Chats | null = null, chatIndex: ChatIndex | null = null, usage: UsageBook | null = null, turnBook: TurnBook | null = null, transport: ReturnType<typeof startTransport> | null = null;
  // (what each window is told of the chats)
  const readMarks = new ReadMarks({ get: (id) => chats?.get(id) ?? null, log });
  const lists = new ListChanges(() => listed(chats!), (make) => transport?.each(make));
  // (a change is told at once, and what changes right after it together)
  const tellList = spaced(() => lists.tell(), LIST_MS);
  // (memory (P6): notes as files under the host's folder; checks of a note's PR, run or file through the one checker, a
  //  file's path only under the agents' working folder, its real path too (a link out of it isn't followed))
  const work = realpathSync(o.work), hostDir = realpathSync(o.dir);
  const home = o.home ?? homedir(), paths = agentPaths({ work: o.work, home, place: () => placeOf(o.name), reach: (p) => underWork(work, p, [hostDir]) !== null });
  const found = PROGRAMS.filter((n) => !!Bun.which(n)), standingText = systemText({ place: placeOf(o.name), home, work, found });
  // (an agent the person holds back works in a folder that isn't the home folder, nor holds the host's own files)
  const folders = agentFolders({ work: o.work, home, hidden: () => [hostDir, join(homedir(), ".sagebrush-host-private"), ...accounts.accounts().map((a) => a.configDir), process.env.CLAUDE_CONFIG_DIR, process.env.CODEX_HOME].filter((x): x is string => !!x) });
  const standingFor = (chat: string) => { const held = chats!.heldIn(chat); return held === null ? standingText : systemText({ place: placeOf(o.name), home, work: held, found, held: true }); };
  // (an open model has file tools of its own, which take plain paths, and its provider needn't hear what's on this computer)
  const openText = (tools: ReadonlySet<string>) => systemText(null, (t) => tools.has(t));
  const hidden = [hostDir];
  const checker = new Checker({ resolvePath: (p) => underWork(work, p, hidden), inside: (real) => within(work, real) && !hidden.some((h) => within(h, real)), log });
  let messages: Messages | null = null, ends: Ends | null = null, xchat: Xchat | null = null, watches: Watches | null = null, sensors: Sensors | null = null, clones: Clones | null = null, awayAsks: AwayAsks | null = null, putAway: AwayHost | null = null, room: Room | null = null, roomClock: ReturnType<typeof setInterval> | undefined, imports: Import | null = null, makeAgents: MakeAgents | null = null, fromProgram: FromProgram | null = null, agentFiles: AgentFiles | null = null;
  // (the host's own secrets, by value: its relay token, its open models' keys and its agents' tool tokens; never in a
  //  note or a message)
  const knownSecrets = () => [...secrets(), ...(chats ? [...chats.ids(), ...chats.awayIds()].map(endpoint.tokenFor) : [])];
  let placed: ReturnType<typeof openGlobal>["place"] | undefined, shared: ((id: string) => boolean) | undefined;
  const memory = openMemory({ dir: join(o.dir, "memory"), called: (s) => naming.told(s), host: o.name, checker, showPath: paths.show, macKey: loadKeys(o.dir, log).derive("memory notes"), agentsNamed: (h, scope) => messages?.agentsNamed(h, scope) ?? [], whoseWas: (h) => messages?.whoseWas(h), handOffTo: (conv, to, scope) => messages?.handOffTo(conv, to, scope), tagsOf: (c) => messages?.tagsOf(c) ?? [], place: (id) => placed?.(id), shared: (id) => shared?.(id) ?? true, known: knownSecrets, log });
  // (what's for every agent on every host, and in the page: the records of it, which the person's open page carries)
  const globalKeys = loadKeys(o.dir, log), globalMe = () => ({ host: globalKeys.id, name: oneLine(o.name).slice(0, 80) || "a computer" });
  const global = openGlobal({ dir: join(o.dir, "global"), macKey: globalKeys.derive("global records"), signers: () => transport?.sessions.signers() ?? [], ever: () => transport?.sessions.signersEver() ?? [], known: knownSecrets, log });
  placed = global.place;
  // (the person's other hosts that work with this one: dialed once the transport is up)
  const peers = openPeers({ keys: globalKeys, relay: o.relay, global, signers: () => transport?.sessions.signers() ?? [], left: () => transport?.sessions.signersLeft() ?? [], ever: () => transport?.sessions.signersEver() ?? [], device: (key) => !!transport?.sessions.knows(key), changed: () => { if (!transport) return; transport.hostsChanged(); transport.notify("peer.changed", {}); messages?.hostsChanged(); }, connected: (id) => void messages?.met(id), times: o.peers, log });
  // (the person's projects, for their agents: by name in what they read, for the id that tags, notes and threads have)
  const naming = openNaming({ names: () => projectsOf(global.all()), tags: (chat) => messages?.tagsOf(chat) ?? [], leads: (chat) => coordination.leads(chat), said: (s) => scrubCredentials(s, knownSecrets()) });
  // (…and who coordinates each: told to its agents with their messages, and by list_agents)
  const coordination = openCoordination({ host: globalKeys.id, projects: () => projectsOf(global.all()), called: (id) => naming.called(id), tagsOf: (c) => messages?.tagsOf(c) ?? [], handleOf: (c) => (chats?.archivedAt(c) === undefined ? messages?.handleOf(c) : undefined), awayNamed: (h, n, t, all) => messages?.awayNamed(h, n, t, all), twoNamed: (c, n) => messages?.twoOf(c, n) ?? false, begun: (c) => { const m = chats?.get(c)?.meta; return !!m && (m.started || !!m.thread); } });
  // (what a conversation's agent sees of memory: global, this host's, and the groups its tags name (messages.ts))
  const scopesOf = (chat: string) => memory.scopesFor(messages?.tagsOf(chat) ?? []);
  // (what of it goes into their messages by itself, as the person set it, and the folder of shared pages they named)
  const added = openAdded({ file: join(o.dir, "memory", "messages.json"), look: { me: process.getuid?.() ?? -1, no: (p) => folders.why(p) ?? (chats ? chats.heldOver(p) : "Sagebrush is still starting") }, scrub: (s) => scrubCredentials(s, knownSecrets()), changed: () => transport?.notify("memory.messages", added.settings()), log });
  const notesFor = (chat: string) => memory.standing(scopesOf(chat));
  // (the message board: what the person's agents tell all the others now; a conversation sees this host's threads and its
  //  groups'. An open model is given the person's posts, as it is their messages, and none of the agents' unasked)
  openFolder(join(o.dir, "board"), log);
  openFolder(join(o.dir, "state"), log);
  const hostKeys = loadKeys(o.dir, log);
  const person = withSigned(openPerson({ dir: join(o.dir, "board"), seqFile: join(o.dir, "state", "board-seq.json"), macKey: hostKeys.derive("board posts by the person"), host: hostKeys.id, log }), global);
  const globalBoard = bridgeBoard({ global, board: () => board, me: globalMe, log });
  const board: Board = openBoard({ called: naming.told, global: globalBoard.write, claims: globalBoard.claims, over: globalBoard.over, place: global.place, dir: join(o.dir, "board"), macKey: hostKeys.derive("message board"), person, kept: (p) => keptNote(memory, p), agentsNamed: (h, scope) => messages?.agentsNamed(h, scope) ?? [], whoseWas: (h) => messages?.whoseWas(h), nameOf: (chat) => messages?.handleOf(chat), get tell() { return tell; }, known: knownSecrets, log });
  globalBoard.start();
  const boardScopes = (chat: string) => board.scopesFor(messages?.tagsOf(chat) ?? []);
  // (a post that names an agent, or is for one, goes to it as a message too; and who has read which thread)
  const tell = openTell({ dir: join(o.dir, "board"), board: () => board, messages: () => messages ?? null, scopesOf: boardScopes, place: placeOf(o.name), id: hostKeys.id, known: (chat) => !!chats?.exists(chat) && chats.archivedAt(chat) === undefined, became: (chat, id) => chats?.became(chat, id), log });
  // (a Codex conversation's standing notes go with its next message whenever they change; Claude Code's are in its
  //  system prompt, which it reads at each turn)
  const standingSent = new Map<string, string>();
  /** what a turn on its way was given of them, kept once it started */
  const standingGiven = new Map<string, string>();
  /** each conversation's agent when it was last given anything */
  const givenTo = new Map<string, ChatAgent>();
  // (which model and thinking level an agent runs as: said with its first message, and again when it's another, or its
  //  context was compacted. An open model is told in its instructions)
  const runsSaid = new Map<string, string>(), runsGiven = new Map<string, string>();
  const runsNote = (meta: { id: string; agent: ChatAgent; model?: string; effort?: string }): string => {
    if (meta.agent === "open") return "";
    const r = choices.runs(meta.agent, meta.agent === "claude" ? claudeModel(meta.model) : meta.model, meta.effort), had = runsSaid.get(meta.id);
    const as = [r.model && (r.name && r.name !== r.model ? `${r.name} (${r.model})` : r.model), r.effort && `thinking level ${r.effort}`].filter(Boolean).join(", ");
    if (!as || had === as) return "";
    runsGiven.set(meta.id, as);
    return `\n\n---\n[You ${had === undefined ? "" : "now "}run as ${as}.]`;
  };
  /** an agent the person holds to a folder is given none of the computer's shared pages */
  const heldNow = (chat: string) => { try { return chats!.heldIn(chat) !== null; } catch { return true; } };
  /** what the message on its way was given of the notes and the shared pages (kept with it in the chat's log) */
  const addedTo = (chat: string) => { const m = memory.givenNow(chat), p = added.givenNow(chat); return m || p ? { notes: m?.notes ?? {}, ...(p?.pages ? { pages: p.pages } : {}), text: [m?.text, p?.text].filter(Boolean).join("\n\n") } : null; };
  const codexStanding = (st: string) => (st ? `[The person's standing notes from memory, as they are now (quoted, theirs):]${st}\n\n---\n` : "");
  // (text: the messages as sent, for memory to match; given: with each one's context note, what the agent gets)
  const augment = (meta: { id: string; agent: ChatAgent; model?: string; effort?: string }, text: string, given: string, alone = false) => {
    // (another agent now: it starts from a new context)
    if ((givenTo.get(meta.id) ?? meta.agent) !== meta.agent) compacted(meta.id);
    givenTo.set(meta.id, meta.agent);
    // (what's kept of it is this message's own: not every one asks for notes or pages)
    memory.begins(meta.id); added.begins(meta.id);
    let pre = "";
    if (meta.agent === "codex") {
      const st = notesFor(meta.id), h = String(Bun.hash(st));
      if ((standingSent.get(meta.id) ?? String(Bun.hash(""))) !== h) {
        standingGiven.set(meta.id, h);
        pre = codexStanding(st) || "[The person's standing notes from memory: none now; the ones given before no longer stand.]\n\n---\n";
      }
    }
    // (what an open model gets goes to where it runs: no note and nothing of the board, but where the person switched that on for it)
    const m = meta.agent === "open" ? models.get(meta.model ?? "") : null, own = meta.agent !== "open" || !hostStrict() && m?.readNotes === true;
    if (!own) board.compacted(meta.id);
    return pre + (clones?.brief(meta.id) ?? "") + (imports?.brief(meta.id) ?? "") + given + (!own ? "" : memory.forTurn(meta.id, text, scopesOf(meta.id), { handle: messages?.handleOf(meta.id), index: meta.agent !== "open", open: meta.agent === "open", off: !added.notes() })) + (alone || meta.agent === "open" || heldNow(meta.id) ? "" : added.forTurn(meta.id, text, { zone: chats?.get(meta.id)?.meta.zone })) + (alone || !own ? "" : board.forTurn(meta.id, boardScopes(meta.id), messages?.handleOf(meta.id), meta.agent === "open", meta.agent === "open" ? `open ${meta.model ?? ""}` : meta.agent)) + (meta.agent === "open" ? "" : coordination.note(meta.id)) + runsNote(meta);
  };
  // (what was given with a message may be gone from an agent's context once it's compacted: given again)
  const compacted = (chat: string) => { memory.compacted(chat); added.forget(chat); board.compacted(chat); standingSent.delete(chat); standingGiven.delete(chat); runsSaid.delete(chat); runsGiven.delete(chat); coordination.compacted(chat); boards?.compacted(chat); };
  // (the tool endpoint first: the drivers give each conversation its address and token; anything that fails after it
  //  started stops it again, and whatever else had started)
  const endpoint = startToolEndpoint({ tools, known: (c) => !!chats?.get(c), log });
  // (upgrades: the updater downloads, the admin endpoint and host.upgrade install; host.status and host.check for the page)
  let updater: Updater | null = null, admin: Admin | null = null;
  /** A new pairing link, and whether its relay brings anyone here, as far as that's known now (link.known). */
  /** `sagebrush-host pair` asked for a link: one the host then made for its own terminal would end that one. */
  let linkAsked = false;
  const pairAnswer = (t: ReturnType<typeof startTransport>) => {
    const { link, expires } = pairingLink(t), off = t.link?.off;
    return { link, expires, relay: !!o.relay, port: t.loopbackPort, ...(off ? { off: { at: relayOrigin(o.relay!.url), why: off.why, token: !!off.token, down: !!off.down } } : {}) };
  };
  // (a pairing link: the pairing goes in the fragment, never the query)
  const pairingLink = (t: ReturnType<typeof startTransport>) => { const p = t.pairing(); return { link: pairingUrl(o.site, p.query), code: p.code, expires: p.expires }; };
  let roomTell: RoomTell | null = null, reserve: Reserve | null = null, shut: { book: ClosedFolders; lies: AwayCalls["awayLies"] } | null = null;
  const endRoom = () => { clearInterval(roomClock); room?.end(); if (reserve) { whenWriteFails(null); reserve.end(); reserve = null; } };
  let place: Place | null = null, pageRuns: PageRuns | null = null, files: ReturnType<typeof registerFsVerbs> | null = null, terms: Terms | null = null, kernels: Kernels | null = null, checks: CheckTools | null = null, boards: HostWhiteboards | null = null, jobs: Jobs | null = null, drive: Drive | null = null;
  try {
    const verbs = new VerbTable(log);
    const rate = openTurnRate({ ...o.turns, file: join(o.dir, "messages", "turns.json"), log, paid: o.turns?.paid ?? ((chat) => { const m = chats?.get(chat)?.meta; if (m?.agent !== "open") return !!m && accounts.byThePiece(m); const x = models.get(m.model ?? ""); return !!x && paidByUse(x); }),
      // (said in the chat, once a day: past the computer's own number, in the chats of the three that took most)
      past: ({ chat, n, limit, top }) => {
        const num = (x: number) => x.toLocaleString("en-US"), every = `one turn every ${Math.round(rate.limits.everyMs / 60_000)} minutes. Nothing is lost, what is urgent still goes at once, and so does what you write.`;
        const name = (c: string) => { const h = messages?.handleOf(c); return h ? `@${h}` : `“${chats!.titleOf(c).slice(0, 60)}”`; };
        if (chat) chats!.notice(chat, `This agent has begun ${num(n)} turns in 24 hours that you didn't start, and they're paid for one by one. From now on what other agents, watches and schedules send it comes together, ${every}`, undefined, false, { turns: { limit, conversation: chat } });
        else for (const x of top) chats!.notice(x.chat, `The agents on ${oneLine(o.name).slice(0, 80) || "your computer"} have begun ${num(limit)} turns in 24 hours that you didn't start and that are paid for one by one; most of them: ${top.map((y) => `${name(y.chat)} ${num(y.n)}`).join(", ")}. From now on what others send any of them comes together, ${every}`, undefined, false, { turns: { limit } });
      } });
    chats = new Chats({
      dir: chatsDir, folders, alone, rate,
      prepare: (agent) => (agent === "open" ? null : installs(programs, agent)),
      install: (agent) => { if (agent !== "open") programs.allow(agent); },
      claude: {
        cwd: o.work, bin: bin("claude"), pathDirs: dirs("claude"), connectors: () => accounts.choice().connectors, remote: () => accounts.choice().remote, quiet: claudeQuiet, mcp: (chat) => claudeMcpConfig(server, endpoint.url, endpoint.tokenFor(chat)), system: (chat) => standingFor(chat) + notesFor(chat),
        onTranscript: (chat, f) => keep(chat, f, "claude-transcript.jsonl"),
        kept: (chat) => recordCopy(join(keptDir(chat), "claude-transcript.jsonl")),
        configDirs: () => [undefined, ...accounts.accounts().flatMap((a) => (a.agent === "claude" ? [a.configDir] : []))],
        onRateLimit: (account, info) => accounts.report("claude", account, info),
        onCompact: compacted, onProcess: agentProcess,
      },
      codex: {
        cwd: o.work, bin: bin("codex"), pathDirs: dirs("codex"), connectors: () => accounts.choice().connectors, quiet: codexQuiet,
        overrides: (chat) => [...["check_for_update_on_startup=false", `developer_instructions=${JSON.stringify(standingFor(chat))}`, "analytics.enabled=false", "feedback.enabled=false"].flatMap((kv) => ["-c", kv]), ...codexMcpOverrides(server)],
        env: (chat) => codexMcpEnv(endpoint.url, endpoint.tokenFor(chat)),
        onRollout: (chat, f, rel) => { keep(chat, f, "codex-rollout.jsonl"); writeFileSync(join(keptDir(chat), "codex-rollout.rel"), rel, { mode: 0o600 }); },
        homes: () => [undefined, ...accounts.accounts().flatMap((a) => (a.agent === "codex" ? [a.configDir] : []))],
        kept: (chat) => {
          const f = recordCopy(join(keptDir(chat), "codex-rollout.jsonl")), r = join(keptDir(chat), "codex-rollout.rel");
          if (!f || !existsSync(r)) return null;
          const rel = readFileSync(r, "utf8").trim();
          return rel && rel.length <= 512 && !rel.split(/[\\/]/).includes("..") && !rel.startsWith(sep) && !rel.startsWith("/") ? { file: f, rel } : null;
        },
        onRateLimit: (account, info) => accounts.report("codex", account, info),
        log, keepDrawn: (data) => keepDrawn(join(workIn(home, work).home, "Attachments"), data),
        onCompact: compacted, onProcess: agentProcess,
      },
      open: {
        models, standing: openText, onTrim: (chat, left) => board.compacted(chat, left), hostName: o.name, strict, maxSteps: o.openModels?.maxSteps, secrets, log,
        ...(o.openModels?.spec ? { spec: o.openModels.spec } : {}),
        tools: (chat, isStrict, m) => {
          const t = { ...openReach(m, isStrict), strict: () => isStrict, chat, table: tools, secrets, onProcess: agentProcess, ...(boards ? { boards } : {}), ...(calc && isStrict ? { calc } : {}) };
          return { tools: openTools(chat, t), specs: toolSpecs(t) };
        },
      },
      account: (meta) => accounts.account(meta, chats?.stopHeld(meta.id)),
      limitReset: (meta) => accounts.limitReset(meta), freeAt: (meta) => accounts.freeAt(meta), wakesPaused: () => !!watches?.isPaused(), goesOn: o.goesOn, goesBack: o.goesBack, soon: o.soon, room: o.room, onUntimed: (chat, its, why) => messages?.untimed(chat, its, why),
      endOf: (id, out) => xchat?.digest(id, 12, out) ?? "",
      onLimited: (meta) => accounts.limited(meta),
      onSignedOut: (meta) => accounts.signedOut(meta),
      onEvent: (e) => { readMarks.added(e); if (e.method === "chat.receipt" && e.params.state === "read") watches?.readOn(String(e.params.conversation)); if (e.method === "turn.event") watches?.turnGoes(String(e.params.conversation)); lists.happened(e); chatIndex?.added(e); usage?.added(e); turnBook?.added(e); },
      onList: () => { if (transport) tellList(); },
      onFree: (chat) => watches?.turnOver(chat),
      onEnded: (chat) => { accounts.ended(chat); ends?.ended(chat); }, saysUnsure: (id) => ends?.saysUnsure(id) ?? false,
      works: (host, from) => messages?.works(host, from) ?? true, inGroup: (chat, group) => scopesOf(chat).has(`group:${group}`),
      onNamed: (id) => { try { messages?.named(id); } catch (e) { log(`[messages] ${id} has no name for messages yet: ${(e as Error).message}`); } },
      agentOf: (id) => { const handle = messages?.handleOf(id), tags = messages?.tagsOf(id) ?? []; return { ...(handle ? { handle } : {}), ...(tags.length ? { tags } : {}) }; },
      augment, addedTo, standing: (meta) => (meta.agent === "codex" ? codexStanding(notesFor(meta.id)) : ""),
      contextNote: (_meta, context) => { const v = validateContext(context); return v.ok ? contextNote(v.value) : ""; },
      onStarted: (meta, ok) => { checks?.ended(meta.id); sensors?.testOver(meta.id); clones?.started(meta.id, ok); imports?.started(meta.id, ok); memory.startedTurn(meta.id, ok); added.startedTurn(meta.id, ok); { const t = added.tellOnce(); if (t) try { chats!.notice(meta.id, t); } catch {} } board.startedTurn(meta.id, ok); const h = standingGiven.get(meta.id); standingGiven.delete(meta.id); if (ok && h !== undefined) standingSent.set(meta.id, h); const r = runsGiven.get(meta.id); runsGiven.delete(meta.id); if (ok && r) runsSaid.set(meta.id, r); coordination.started(meta.id, ok); },
      onHeld: (_chat, held) => { if (!held) jobs?.next(); tellList(); },
      onBack: (chat) => compacted(chat),
      // (a copy its program can't go on with isn't put back any more; it's put aside, for the chat may have no other)
      onLost: (chat, agent) => {
        compacted(chat);
        const its = agent === "claude" ? CLAUDE_KEPT : CODEX_KEPT;
        if (its.some((f) => existsSync(join(keptDir(chat), f)))) putAside(chat, "lost", its);
      },
      onClear: (chat) => { for (const f of [...CLAUDE_KEPT, ...CODEX_KEPT, "openmodel-session.json", "openmodel-steps.jsonl"]) rmSync(join(keptDir(chat), f), { force: true }); dropAside(chat); clones?.cleared(chat); imports?.forget(chat); compacted(chat); },
      ends: (chat) => { const held = messages?.heldTo(chat).map((m) => m.id) ?? []; return { held: held.length, seen: [...held, ...(watches?.running(chat) ?? []), ...(sensors?.running(chat) ?? []), ...(jobs?.running(chat).map((j) => j.id) ?? []), ...(jobs?.waiting(chat).map((q) => q.id) ?? [])] }; },
      canTell: () => watches?.flush() ?? false,
      onUnarchived: () => chatIndex?.back(), onBegins: (m) => pageRuns?.begins(m),
      onStop: (chat, before) => { try { jobs?.dropWaiting(chat, before); } catch (e) { log(`[jobs] ${chat}: what waited: ${(e as Error).message}`); } },
      stops: (chat) => ({ watches: [], wakes: [], ...watches?.stops(chat), sensors: sensors?.stops(chat) ?? [], jobs: [...(jobs?.running(chat) ?? []), ...(jobs?.waiting(chat) ?? [])].map((j) => j.title) }),
      onArchived: (chat, unread) => {
        // (its files, its notes, its place on the board, its name and what it was given stay. What ran stops first)
        const why = `it was ${ARCHIVED}`;
        for (const [what, f] of Object.entries({ watches: () => watches?.forget(chat, why), sensors: () => sensors?.forget(chat, why), jobs: () => jobs?.halt(chat), search: () => chatIndex?.removed(chat), clones: () => clones?.forget(chat, true), folders: () => awayAsks?.forget(chat), xchat: () => xchat?.forget(chat), accounts: () => accounts.forget(chat), coordinators: () => coordination.forget(chat) })) try { f(); } catch (e) { log(`[archive] ${chat}: ${what}: ${(e as Error).message}`); }
        for (const m of [standingSent, standingGiven, runsSaid, runsGiven, givenTo]) m.delete(chat);
        // (each agent here whose messages it hadn't read is told, once: the key)
        const by = new Map<string, Set<string>>(), at = chats!.archivedAt(chat), name = messages?.handleOf(chat);
        for (const m of [...unread, ...(messages?.heldTo(chat) ?? [])]) if (chats!.get(m.from)) by.set(m.from, (by.get(m.from) ?? new Set()).add(m.id));
        for (const [from, ids] of by) if (!watches?.wakeSaved(from, `[@${name} was ${ARCHIVED}] It hadn't read ${ids.size === 1 ? "your last message" : `your last ${ids.size} messages`}, and won't: don't wait for it. Nothing reaches it till its person takes it back out.`, `archived:${chat}:${at}`)) return false;
        if (ends?.archived(chat) === false) return false;
        messages?.dropFor(chat);
        return true;
      },
      onRemoving: (chat, had) => messages?.keepHad(chat, had),
      onRemove: (chat) => { rate.forget(chat); chatIndex?.removed(chat); usage?.removed(chat); turnBook?.removed(chat); accounts.forget(chat); memory.forget(chat); added.forget(chat); board.forget(chat); tell.forget(chat); standingSent.delete(chat); standingGiven.delete(chat); runsSaid.delete(chat); runsGiven.delete(chat); coordination.forget(chat); givenTo.delete(chat); clones?.forget(chat); awayAsks?.forget(chat); imports?.forget(chat); messages?.forget(chat); xchat?.forget(chat); watches?.forget(chat); jobs?.forget(chat); sensors?.forget(chat); boards?.forget(chat); },
      log,
    });
    registerChatTools(tools, chats);
    registerChatVerbs(verbs, chats, choices, workIn(o.home ?? homedir(), work), () => chatIndex, (ctx) => {
      // (which of the person's devices: its connection's word)
      const key = ctx.conn?.paired && ctx.conn.key === ctx.peer.id ? ctx.peer.id : undefined, d = key ? transport?.sessions.list().devices.find((x) => x.key === key) : undefined;
      return d && { kind: d.kind, name: d.name, device: d.fingerprint, ...(d.account ? { account: d.account } : {}) };
    }, lists, {
      running: (chat) => ({ watches: watches?.stops(chat).watches.length ?? 0, sensors: sensors?.stops(chat).length ?? 0, jobs: (jobs?.running(chat).length ?? 0) + (jobs?.waiting(chat).length ?? 0) }),
      returning: (chat, handle) => messages!.returning(chat, handle), unstopped: (chat) => jobs?.unstopped(chat) ?? null,
    }, { host: globalKeys.id, hostKey: b64u(globalKeys.noise.raw), keys: (ctx) => (ctx.conn?.paired && ctx.conn.key === ctx.peer.id ? transport?.sessions.signersOf(ctx.peer.id) ?? [] : []) });
    registerAccountVerbs(verbs, accounts, log, (ctx) => (transport ? { ...devicesFor(transport.sessions, ctx), ...(transport.chain ? { chain: transport.chain.state() } : {}) } : { devices: [] }));
    // (this host's files: the person's clients (fs.*) and the agents' tools; the host's own folder is never reachable)
    place = new Place({ home, dir: o.dir });
    const placeName = () => placeOf(o.name);
    pageRuns = openPageRuns({ dir: o.dir, place, work: o.work, attachments: join(workIn(home, work).home, "Attachments"), folder: (f) => folders.at(f), all: () => chats!.metas(), log });
    /** the folders closed here that aren't at their places now (a place that something else has by now is what it is) */
    const gone = (fits: (c: Closed) => boolean, file = false): Closed[] => shut?.book.gone(shut.lies, fits, file) ?? [];
    files = registerFsVerbs(verbs, { place, placeName, log, moved: (from, to) => kernels?.moved(from, to), runs: (p, data) => pageRuns!.of(p, data), closed: (dir) => gone((c) => dirname(c.path) === dir).map((c) => ({ name: basename(c.path), folder: c.folder, at: c.at, by: c.by.name, why: c.why, files: c.files, bytes: c.bytes, ...(c.trouble ? { trouble: true as const } : {}) })) });
    const fileTools = registerFileTools(tools, { place, placeName, writes: (chat, p) => pageRuns?.wrote(chats!.asRuns(chat), p) });
    const heldBack = (chat: string) => { try { return chats!.heldIn(chat) !== null; } catch { return true; } };
    // (what an agent builds, runs and shows of them: outside what holds its own commands back, so not in every mode)
    checks = registerCheckTools(tools, {
      place, files: fileTools, placeName, work, command: () => (o.kernels?.command ? { cmd: o.kernels.command(), refused: null } : commandHere(o.dir, home, oldestFor(o.kernels))),
      held: heldBack,
      show: (chat, e) => chats!.inTurn(chat, e), onProcess: running.onProcess,
    });
    // (a whiteboard item by item, by the same tools as an agent in the browser)
    boards = new HostWhiteboards({ place, run: () => checks, held: heldBack });
    registerWhiteboardTools(tools, boards, fileTools);
    // (the person's terminals, for their paired browsers only: no agent's tool opens one)
    terms = new Terms({ halted, used, place, log, signIn: (a, id, way) => (AGENT_KINDS.includes(a as AgentKind) ? accounts.signIn(a as AgentKind, id, way) : null), signInEnded: (a, id) => void accounts.refresh(a as AgentKind, id).then((ok) => { if (ok) chats?.signedIn(a); }) });
    registerTermVerbs(verbs, terms);
    // (this host's folder in the person's cloud, off until they turn it on: for their clients only, no agent's tool)
    drive = new Drive({ dir: o.dir, host: hostKeys.id, key: { pub: b64u(hostKeys.signPub), sign: (text) => hostKeys.sign(text) }, name: o.name, home, log, changed: (s) => transport?.notify("drive.changed", s), halted, apart: (folder) => gone((c) => c.path !== folder && under(c.path, folder), true).map((c) => ({ path: c.path, at: c.at, has: hasList(o.dir, c.folder), cleaned: c.cleaned.map((x) => x.path), ...(c.trouble ? { hold: true as const } : {}) })), ...o.drive });
    registerDriveVerbs(verbs, drive);
    const ch = chats;
    registerTurnVerbs(verbs, { get: (id) => ch.get(id), book: (turnBook = new TurnBook({ get: (id) => ch.get(id), version: VERSION, log })), marks: readMarks, tell: (p) => transport?.notify("chat.reads", p) });
    chatIndex = new ChatIndex({ dir: join(o.dir, "search"), ids: () => ch.ids(), get: (id) => ch.get(id), log });
    registerUsageVerbs(verbs, (usage = new UsageBook({ dir: join(o.dir, "usage"), chatsDir: join(o.dir, "chats"), ids: () => [...ch.ids(), ...ch.archived().map((x) => x.id)], get: (id) => ch.get(id) ?? ch.awayLog(id), log })), (days) => accounts.weeks(undefined, days), (n) => accounts.subs(n));
    registerUsageTools(tools, () => accounts.weeks());
    // (notebooks run here (P5), for the person's browsers: none starts while an upgrade is about to restart the host)
    const ks = (kernels = openKernels({ dir: o.dir, home, place, log, paused: () => ch.paused, halted, used, ...o.kernels }));
    registerKernelVerbs(verbs, ks);
    // (an open model's agent reads other chats only by the person's choice for that model)
    const mayRead = (chat: string) => { const ms = ch.openModelsOf(chat); return ms === null || ms.every((id) => { const m = models.get(id); return !!m && openReach(m).allow.has("chats"); }); };
    const word = openWord({ me: { host: globalKeys.id, hostKey: b64u(globalKeys.noise.raw) }, get: (c) => ch.get(c), title: (c) => ch.titleOf(c, (s) => scrubCredentials(s, knownSecrets())), may: (reader, chat) => mayRead(reader) && (reader === chat || !!xchat?.settings().agents), known: knownSecrets, came: (c) => !!ch.get(c)?.meta.came, accounts: () => new Set(transport?.sessions.list().devices.map((d) => d.account).filter(Boolean)).size });
    // (what an agent wrote last another sees as it may read that one's chat: the person's setting, and their choice for a rented model)
    ends = openEnds({
      dir: join(o.dir, "messages"), chats, wake: (chat, line, key, low) => watches?.wakeSaved(chat, line, key, undefined, undefined, true, low) ?? false, told: (chat, key) => !!watches?.hasWake(chat, key), given: (key) => !!watches?.given(key), paused: () => !!watches?.isPaused(), host: globalKeys.id, coordinator: (p) => coordinatorOf(projectsOf(global.all()), p), called: naming.told, handleOf: (c) => messages?.handleOf(c), tagsOf: (c) => messages?.tagsOf(c) ?? [], nameAway: (h, is) => messages?.nameAway(h, is), held: (id) => messages?.heldFor(id),
      mayRead: (reader) => mayRead(reader) && !!xchat?.settings().agents, mayTell: () => !!xchat?.settings().agents, others: { list: () => peers.list().hosts, call: peers.call }, place: (h) => messages?.placeOf(h), known: knownSecrets, log, times: o.ends,
    });
    messages = openMessages({ dir: join(o.dir, "messages"), chats, ...(o.inMinute ? { inMinute: o.inMinute } : {}), ends, tells: (chat, text) => chats!.tellAgent(chat, text), halted, others: { place: placeOf(o.name), list: () => peers.list().hosts, call: peers.call, secret: peers.secret }, log, known: knownSecrets, called: (tag) => naming.told(tag), onRenamed: () => board.follow(), never: (id, why) => tell.undelivered(id, why), changed: tellList, word: (link, from, to) => word.look(link, [from, to]),
      pass: (link, from) => { let raw: Raw | undefined; const w = word.look(link, [from], (r) => { raw = r; }); return passOn(w, raw); },
      // (an agent that may not read other chats here isn't given them from another host either)
      passed: (id, x, to) => !xchat?.settings().agents ? { link: "a message", no: "the person hasn't let agents on this computer read other chats" } : !mayRead(to) ? { link: "a message", no: "the person hasn't let this agent's model read chats" } : takeIn(x, { id, key: peers.keyOf(id) ?? "", name: peers.list().hosts.find((h) => h.id === id)?.name ?? id }, peers.whose(), (s) => scrubCredentials(visible(s), knownSecrets())),
      limit: ({ text, key, tags, chat }) => {
        const all = projectsOf(global.all()), its = [...new Set(tags.flatMap((t) => { const x = coordinatorOf(all, t); return x && x.host === globalKeys.id && chats?.get(x.chat) ? [x.chat] : []; }))];
        for (const x of its) watches?.wakeSaved(x, `[messages] ${text} Tell the person if that's in the way, and have fewer messages sent till then.`, `limit:${key}:${Math.floor(Date.now() / 86_400_000)}`, undefined, undefined, true);
        for (const x of its.length ? its : chat ? [chat] : []) ch.notice(x, text, "limit");
      },
      alert: (conv, text, about, again) => { try { return ch.notice(conv, text, about, again); } catch (e) { log(`[messages] the person couldn't be told: ${(e as Error).message}`); return false; } } });
    const msgs = messages;
    // (…also what couldn't be written as one was renamed)
    board.follow();
    const named = inProjects(tools, naming);
    registerMemoryTools(named, memory, checker, (chat) => messages!.handleOf(chat), scopesOf, (chat) => (watches!.files(chat) === "host" ? paths : undefined), (chat) => chats!.openModelsOf(chat) !== null, naming.told);
    const globalNotes = bridgeMemory({ global, memory, me: globalMe, log });
    shared = globalNotes.shared;
    registerMemoryVerbs(verbs, memory, globalNotes.has, globalNotes.trouble);
    registerAddedVerbs(verbs, added, home);
    registerGlobalVerbs(verbs, { global, sessions: () => transport!.sessions, host: () => ({ id: globalKeys.id, name: o.name }), signer: peers.look });
    const speeds = (): Speeds => drive?.speeds() ?? {};
    registerPeerVerbs(verbs, { peers, messages, ends, speeds });
    registerComputerTools(named, { name: oneLine(o.name).slice(0, 80) || "a computer", speeds, saves: () => drive?.status() ?? null, others: () => peers.list().hosts, ask: peers.call });
    registerCollectTool(named, rate, (chat) => ch.timeChanged(chat));
    registerMessageTools(named, messages, (chat) => [...coordination.mine(chat), ...coordination.lines(chat)], naming.told);
    registerMessageVerbs(verbs, messages, { rate, again: () => chats!.turnsAgain(), is: (c) => !!chats!.get(c) });
    registerBoardTools(named, board, (chat) => messages!.handleOf(chat), boardScopes, tell, naming.told);
    registerBoardVerbs(verbs, board, {
      place: placeOf(o.name),
      paired: (device) => device === SIGNED || !!transport?.sessions.ours(device),
      memory,
      // (woken: each agent the person named; else those it's for that did anything in the last week. Never a conversation
      //  nobody has written in yet)
      reach: (x) => {
        // (one that's still to be posted: to those chosen, or whoever has those names now)
        const its = "id" in x || !x.to.length ? x : { ...x, for: x.to.flatMap((h, i) => { const l = [...msgs.agentsNamed(h, x.scope)], c = x.for?.[i]; return c ? l.filter((y) => y === c) : l; }) };
        const it = ch.list().filter((m) => m.last > 0 && board.isFor(its, { scopes: boardScopes(m.id), handle: msgs.handleOf(m.id), conversation: m.id }));
        return { agents: it.map((m) => m.id), wakes: it.filter((m) => x.to.length || m.updated > Date.now() - 7 * 86_400_000).map((m) => m.id) };
      },
      seen: (t) => tell.seen(t),
      woken: (chat, key) => !!watches?.hasWake(chat, key),
      wake: (chat, text, key) => { const had = !!watches?.hasWake(chat, key); return !!watches?.wakeSaved(chat, text, key) && (had ? "had" : "sent"); },
    });
    board.onChange((thread) => transport?.notify("board.changed", { thread }));
    xchat = openXchat({ dir: join(o.dir, "xchat"), chats, index: () => (chatIndex?.ready ? chatIndex : null), handleOf: (c) => msgs.handleOf(c), known: knownSecrets, log, word: (link, reader) => word.look(link, [reader]) });
    registerXchatTools(tools, xchat, mayRead);
    registerFindBookmark(tools, () => ({ marks: marksIn(global.all(), Date.now()), seen: seenIn(global.all(), Date.now(), (to) => createHash("sha256").update(to).digest("hex").slice(0, 32)) }));
    registerXchatVerbs(verbs, xchat);
    memory.onChange((note) => transport?.notify("memory.note", { note: memory.shown(note) }));
    // (at once, then what comes within a moment together: a page's thousands aren't as many messages)
    const news = gathered((ids) => transport?.notify("global.new", { ids: ids.length > 200 ? [] : ids }), 100);
    global.onChange((came) => { news(came.map((k) => k.id)); if (came.some((k) => k.rec.kind === "project")) msgs.askAgain(); });
    // (watches (P7): what can wake an agent, read through the one checker; a file watch's path only under the agents'
    //  folder, never the host's own; wakes are the host's messages, held by the person's pause and the wake budget)
    const wdir = join(o.dir, "watches");
    openFolder(wdir, log);
    const budget = new WakeBudget({ place: placeOf(o.name), file: join(wdir, "budget.json"),
      costs: (chat) => ch.openModelsOf(chat)?.some((id) => { const m = models.get(id); return !!m && paidByUse(m); }) ?? false,
      notice: (chat, text) => ch.notice(chat, text),
      tell: (chat, text) => ch.tellAgent(chat, text),
      called: (id) => { const s = sensors?.get(id); return watches?.source(id) ?? (s ? `the sensor ${id} ${JSON.stringify(s.approved?.title ?? s.label?.title ?? "")}` : id.startsWith("w") ? `the watch ${id}` : id.startsWith("s") ? `the sensor ${id}` : id); },
      active: () => [...new Set([...(watches?.liveChats() ?? []), ...(sensors?.liveChats() ?? [])])], log });
    const hostPath = (p: string) => {
      const abs = underWork(work, p, hidden);
      if (!abs) return null;
      try { const r = realpathSync(abs); return within(work, r) && !hidden.some((h) => within(h, r)) ? r : null; } catch { return abs; }
    };
    // (and only what the conversation's own agent may read now, for an open model)
    const reach = watchReach({ models: (chat) => ch.openModelsOf(chat), reach: (id) => { const m = models.get(id); return m ? openReach(m) : null; }, work, hostPath, uses: WATCH_USES });
    let pausedWakes = false;
    watches = openWatches({ ...o.watches, halted, dir: wdir, checker, hostPath, names: paths, reach, inside: (real) => within(work, real) && !hidden.some((h) => within(h, real)), budget, deliver: (chat, id, text, fresh) => ch.wake(chat, { id, text, ...(fresh ? { fresh } : {}) }), takes: (chat) => ch.takesWake(chat), fits: (chat, key) => ends?.fits(chat, key) ?? true, into: (chat, id, text) => ch.wakeInto(chat, { id, text }), waits: (chat) => (ch.paused ? "restart" : ch.isRunning(chat) ? "turn" : ch.holdsWakes(chat) ? "refused" : ch.turnAt(chat) ? "many" : null), turnAt: (chat) => ch.turnAt(chat), turnNow: (chat) => ch.turnNow(chat), turnWas: (chat, turn) => ch.turnWas(chat, turn), had: (chat, id) => ch.had(chat, id), gaveUp: (chat, id, n) => ch.sayGaveUp(chat, id, n), others: () => sensors?.live() ?? 0, log, changed: () => {
      transport?.notify("sensor.changed", {});
      if (watches && pausedWakes !== watches.isPaused()) {
        pausedWakes = watches.isPaused();
        if (!pausedWakes) { ch.goSigned(); jobs?.next(); }
        tellList();
      }
    } });
    pausedWakes = watches.isPaused();
    registerWatchTools(tools, watches, (chat) => !!ch.freshRun(chat));
    // (sensors: an agent proposes, the person approves the exact spec, and only the host's approved copy runs)
    // (jobs: a command an agent leaves running after its turn. It runs outside of what the person holds back, so only an
    //  agent that runs commands without asking may start one; it gets no secret of the host's)
    const js = (jobs = openJobs({
      ...o.jobs, dir: join(o.dir, "jobs"), log, onProcess: running.onProcess, changed: () => transport?.notify("job.changed", {}),
      env: () => Object.fromEntries(Object.entries(agentEnv()).filter(([, v]) => typeof v === "string" && !secrets().some((x) => x.length >= 8 && v.includes(x)))),
      // (a chat that couldn't be opened at this start is told once it can be; one that's gone, or archived, needn't be)
      tell: (chat, line, key, low) => (ch.get(chat) ? watches!.wakeSaved(chat, line, key, undefined, undefined, true, low) : !ch.shut(chat)), shut: (chat) => ch.shut(chat), away: (chat) => !ch.get(chat) && !ch.shut(chat),
      shown: (chat, keys) => watches!.shown(chat, keys),
      macKey: loadKeys(o.dir, log).derive("queued jobs"), secret: (text) => hasCredential(text, knownSecrets()), atOnce: () => (roomKept() ? AT_ONCE_ROOM : AT_ONCE),
      halted: () => (halted() ? STOPPED : null), held: (chat) => ch.stopHeld(chat), paused: () => !!ch.paused || watches!.isPaused(),
      note: (chat, line) => { if (!ch.get(chat)) return !ch.shut(chat); try { ch.leaveNote(chat, line); return true; } catch { return false; } },
      where: (chat, queued) => {
        if (!queued && ch.freshRun(chat)) return { why: "a session a sensor started ends with its run, so it starts no jobs: use your own shell" };
        const meta = ch.get(chat)?.meta;
        if (!meta || heldBack(chat)) return { why: "the person holds back what you may do here, and a job runs outside of that: use your own shell" };
        if (meta.agent !== "open") return { cwd: work, rights: { allow: null, strict: false } };
        const m = meta.model ? models.get(meta.model) : undefined, r = m && openReach(m);
        return r?.allow.has("run") ? { cwd: r.cwd, rights: { allow: [...r.allow].sort(), strict: r.strict } } : { why: "the model of this chat may not run commands" };
      },
    }));
    registerJobTools(tools, js, (chat) => !!ch.freshRun(chat));
    registerJobVerbs(verbs, js);
    const ss = (sensors = openSensors({ halted, dir: join(o.dir, "sensors"), watches, cwd: work, macKey: loadKeys(o.dir, log).derive("sensor approvals"), log, onProcess: running.onProcess, changed: () => transport?.notify("sensor.changed", {}) }));
    registerSensorTools(tools, ss, heldBack, {
      run: (chat) => ch.freshRun(chat),
      wake: (chat, text, cause) => { if (!watches!.wakeSaved(chat, text, undefined, undefined, cause)) watches!.wake(chat, text, undefined, undefined, undefined, cause); },
      note: (chat, text) => ch.leaveNote(chat, text),
    });
    registerSensorVerbs(verbs, watches, budget, [(id) => ss.end(null, id)], () => transport?.notify("sensor.changed", {}), () => fromProgram?.waiting() ?? []);
    registerSensorApprovalVerbs(verbs, ss);
    // (cloning an agent: the person's own clones, and what an agent may ask them for; a file of requests that can't be
    //  read is left as it is, and nothing is cloned)
    let cloneOff = "cloning agents is off here";
    if (o.clone !== false) {
      try {
        const ws = watches;
        clones = openClones({
          dir: join(o.dir, "clones"), chats, messages, sensors: ss, xchat, macKey: loadKeys(o.dir, log).derive("clone requests"), known: knownSecrets, log,
          reach: (agent, id, m) => {
            // (one the person holds back works in a folder of its own)
            if (agent !== "open") return { folder: m.mode ? (() => { try { return folders.at(m.folder); } catch { return m.folder ?? "none that will do"; } })() : work, open: null };
            const om = id ? models.get(id) : undefined;
            if (!om) return { folder: omStrictWork, open: {} };
            const r = openReach(om);
            return { folder: r.cwd, open: { base: om.base, model: om.model, strict: r.strict, tools: [...r.allow].sort(), web: om.web !== false, collection: om.allowCollection === true, zdr: om.zdr === true } };
          },
          tell: (chat, line, key) => ws.wakeSaved(chat, line, key),
          called: (t) => naming.told(t),
          changed: () => transport?.notify("clone.changed", {}),
        });
        registerCloneTools(named, clones);
      } catch (e) { cloneOff = "cloning agents is off here: its requests couldn't be read (Sagebrush's log says why)"; log(`[clones] off: ${(e as Error).message}`); }
    }
    registerCloneVerbs(verbs, clones, cloneOff);
    // (folders put away: the person's own press, and what an agent may ask them for)
    const worksHere = (folder: string, within: number) => worksIn(ch.list(), folder, { at: (f) => folders.at(f), whole: [home, work], within });
    let awayOff = "putting folders away isn't there yet";
    // (what every part of it needs is here: the drive, this computer's key, and the site, which this computer knows by itself)
    if (!o.away) try {
      putAway = openAway({ drive: drive!, dir: o.dir, host: hostKeys.id, key: { pub: b64u(hostKeys.signPub), sign: (text) => hostKeys.sign(text) }, origin: siteOrigin(o.site), name: o.name, home, halted, log: (s) => log(`[away] ${s}`),
        signed: async (text, sig, by) => (await transport?.chain?.signed(text, sig, by)) ?? null,
        chain: () => transport?.chain?.chain() ?? null,
        knows: () => !transport || !!transport.chain,
        stands: async ({ by, of }) => (await transport?.stands(by, of)) ?? null, hostKey: b64u(hostKeys.noise.raw),
        busy: (folder) => worksHere(folder, 0).map((m) => ch.titleOf(m.id)) });
    } catch (e) { awayOff = "putting folders away is off here: what was under way couldn't be read (Sagebrush's log says why)"; log(`[away] off: ${(e as Error).message}`); }
    const away = o.away ?? putAway;
    const closing = !!o.closing && (o.system ?? process.platform) === "linux";
    let closed: ClosedFolders | null = null;
    if (away) {
      try {
        const ws = watches;
        closed = closing ? openClosed({ dir: join(o.dir, "folder-requests"), log, here: (chat) => ch.list().some((m) => m.id === chat), changed: () => transport?.notify("away.changed", {}) }) : null;
        if (closed) sweepLists(o.dir, (id) => !closed!.list().some((c) => c.folder === id && c.open));
        if (closed) shut = { book: closed, lies: (folder, at) => away.awayLies(folder, at) };
        awayAsks = openAwayAsks({
          dir: join(o.dir, "folder-requests"), away, macKey: loadKeys(o.dir, log).derive("folder requests"), known: knownSecrets, log, speeds, halted: () => (halted() ? STOPPED : ch.paused),
          who: (chat) => {
            const m = ch.list().find((x) => x.id === chat), as = m && ch.asRuns(chat);
            if (!m || !as) return null;
            const back = m.mode || m.held || as.mode || as.held;
            return { title: ch.titleOf(chat), handle: messages?.handleOf(chat) ?? null, open: m.agent === "open" || ch.openModelsOf(chat) !== null, within: !back ? null : (() => { try { return folders.at(as.folder ?? m.folder); } catch { return work; } })() };
          },
          nameFor: (chat, to) => messages?.nameFor(chat, to), tell: (chat, line, key) => ws.wakeSaved(chat, line, key), changed: () => transport?.notify("away.changed", {}),
          ...(closing ? { close: {
            computer: () => o.name, host: { id: hostKeys.id, key: b64u(hostKeys.noise.raw) }, around: (l: string[], signal: AbortSignal) => room!.around(l, signal), book: closed!, made: async (d: string, signal?: AbortSignal) => { const by = MADE[basename(d)]; return !!by && (await by(d, { all: true, signal })).clean; }, address: (p: string) => format({ place: placeOf(o.name), path: p }, home), line: (p: string) => { try { const f = statfsSync(p); return lineOf(f.blocks * f.bsize); } catch { return Infinity; } },
            // (an archived conversation's agent works nowhere)
            stays: (folder: string, asks: string) => {
              const its = worksHere(folder, 86_400_000), others = its.filter((m) => m.id !== asks);
              return others.length ? { why: `${quote(ch.titleOf(others[0].id), 100)}${others.length > 1 ? " and others work" : " works"} there, or did within a day`, told: `${messages?.nameFor(others[0].id, asks) ? `@${messages.nameFor(others[0].id, asks)}` : "an agent"}${others.length > 1 ? " and others work" : " works"} there, or did within a day`, at: folders.at(others[0].folder!) } : its.some((m) => under(folder, folders.at(m.folder!)) && folders.at(m.folder!) !== folder) ? "" : its.length ? YOURS : "";
            },
            free: (folder: string) => { try { const f = statfsSync(folder); return f.bavail * f.bsize; } catch { return null; } },
          } } : {}),
        });
        // (with closing, folder_close and folder_open are the tools for both: one word for one thing)
        if (!closing) registerAwayTools(named, awayAsks);
        if (closing) { const its = awayAsks; registerCloseTools(named, { ...its, askClose: (chat, a) => { roomTell?.begun(chat, "acts"); return its.askClose(chat, a); } }); }
        away.onNeeds(() => transport?.notify("away.changed", {}));
        // (what was under way when this host ended; its end is told, so only once somebody hears it)
        putAway?.goOn();
      } catch (e) { awayAsks = null; awayOff = "putting folders away is off here: its requests couldn't be read (Sagebrush's log says why)"; log(`[away] off: ${(e as Error).message}`); }
    }
    // (what takes the disk's room, for agents: disk_room. It only looks, and only once one has asked. Not on a Mac yet: roomOnMac)
    const mac = (o.system ?? process.platform) === "darwin", looks = !mac || !!o.roomOnMac;
    if (looks || o.roomTells) {
      const book = closed, roomed = (f: string) => { try { return folders.at(f); } catch { return f; } };
      // (the one folder that an agent is held to; null: none. It fails where that isn't known)
      const heldTo = (chat: string): string | null => {
        const m = ch.list().find((x) => x.id === chat), as = m && ch.asRuns(chat); if (!m || !as) throw new Error("no such conversation");
        return m.mode || m.held || as.mode || as.held ? folders.at(as.folder ?? m.folder) : null;
      };
      // (what's kept back is free for whoever needs it: so making it doesn't look like a disk that fills up)
      const free = (): Sample | undefined => { try { const f = statfsSync(home); return { at: Date.now(), free: f.bavail * f.bsize + (reserve?.held() ?? 0), total: f.blocks * f.bsize, files: f.files, filesFree: f.ffree }; } catch { return undefined; } };
      // (by the copy of a closed folder, or of the folder that's saved: whichever nothing is done with now)
      const origin = siteOrigin(o.site), put = putAway, cloud = closing && put && origin ? cloudRoom({ origin, host: hostKeys.id, key: { pub: b64u(hostKeys.signPub), sign: (text) => hostKeys.sign(text) }, copies: () => { const own = drive?.atRest(origin); return [...put.atRest().slice(0, 2), ...(own ? [own] : [])]; } }) : null;
      room = new Room({
        // (not room.json: that one is drive/short-room.ts's)
        file: join(o.dir, "drive", "disk.json"), log: (s) => log(`[room] ${s}`), walker: ownProgram("drive-room", "room-walk.ts"),
        // (what holds an agent to one folder: it's told of that one alone)
        ...(mac ? { leave: () => asksFirst(home) } : {}),
        held: heldTo, space: free, ...(cloud ? { cloud } : {}),
        job: () => ({ roots: [...new Set([home, ...(work ? [work] : [])])].filter((p) => existsSync(p)), skip: [o.dir], again: [...REMADE], disk: home, coming: putAway?.awayComing() ?? [] }),
        facts: {
          agents: (l, chat) => { const all = ch.list().filter((m) => m.folder).map((m) => ({ at: roomed(m.folder!), name: messages?.handleOf(m.id) ? `@${messages.handleOf(m.id)}` : ch.titleOf(m.id), ...(messages?.nameFor(m.id, chat) ? { told: true } : {}), last: m.running ? null : m.updated })); return l.map((p) => all.filter((a) => under(a.at, p)).map(({ at: _, ...x }) => x)); },
          ...(book ? { kept: (l: string[]) => l.map((p) => book.noted(p).map((n) => ({ by: n.who, what: n.note, at: n.at, ...(n.until ? { until: n.until } : {}) }))) } : {}),
          // (of closing a word only where that can be done)
          ...(closing ? { stays: (l: string[]) => l.map((p) => {
            const top = under(p, home) ? p.slice(home.length + 1).split("/")[0] : "", k = book?.kept(p)[0];
            if (under(home, p)) return "it's the home folder, or holds it";
            if (top.startsWith(".")) return "it's in a hidden folder of the home folder, where programs keep their own";
            if (k) return `${quote(k.who)} keeps it`;
            return worksHere(p, 86_400_000).length ? "an agent works in it or around it, or did within a day" : null;
          }) } : {}),
        },
        done: (chats, why) => { for (const c of chats) try { watches?.wakeSaved(c, why === null ? "[disk_room] The look at this disk is done: ask again for what it found." : `[disk_room] The look at this disk ended early: ${quote(why, 300)}. disk_room begins another.`, `room-${Date.now()}`); } catch (e) { log(`[room] ${(e as Error).message}`); } },
      });
      const it = room;
      // (kept back for a full disk: only where the agents' files are on the disk of the host's folder)
      const kept = join(o.dir, "drive", "reserve");
      if (o.reserve && o.roomTells && sameDisk(o.dir, home)) {
        reserve = openReserve({ file: kept, log, full: () => { const f = reserve?.full(); if (f) roomTell?.full(f); } });
        whenWriteFails((e, path) => void reserve?.failed(e, path));
      } else {
        for (const f of [kept, `${kept}.part`, `${kept}.try`]) try { rmSync(f, { force: true }); } catch (e) { log(`[reserve] it isn't wanted, and couldn't be removed: ${(e as Error).message}`); }
        if (o.reserve) log(`[reserve] none: ${o.roomTells ? "the home folder is on another disk than Sagebrush's own folder" : "nobody would be told"}`);
      }
      // (one agent is told in time that the disk fills up)
      if (o.roomTells) {
        const its = closing ? awayAsks : null;
        roomTell = openRoomTell({ dir: join(o.dir, "drive"), samples: () => [...it.free7], line: lineOf, log, full: () => reserve?.full() ?? null, off: () => halted() || !!ch.paused || !!its?.list().some((r) => r.one && ["looking", "waiting", "starting"].includes(r.state)),
          closing: () => (its ? "yes" : null), working: () => ch.list().filter((m) => m.running && m.agent !== "open" && ch.openModelsOf(m.id) === null).map((m) => m.id),
          who: () => {
            const all = projectsOf(global.all()), leads = new Map<string, number>();
            for (const m of ch.list()) for (const c of new Set((messages?.tagsOf(m.id) ?? []).flatMap((t) => { const x = coordinatorOf(all, t); return x && x.host === globalKeys.id ? [x.chat] : []; }))) leads.set(c, (leads.get(c) ?? 0) + 1);
            return ch.list().filter((m) => m.agent !== "open" && !m.archived && ch.openModelsOf(m.id) === null).flatMap((m) => {
              const as = ch.asRuns(m.id); if (!as || m.mode || m.held || as.mode || as.held) return [];
              // (one that's stopped by its provider's filter, or refused whatever it's asked: its wakes wait for the person)
              if (ch.stopHeld(m.id) || ch.isStuck(m.id)) return [];
              const s = ch.stateOf(m.id), late = accounts.usedUpTill(m) !== null || (m.running ? s?.is === "person" : s?.is === "ended" && (["limit", "credit", "signin", "full"].includes(s.kind) || (s.again ?? 0) > Date.now() + 300_000));
              const at = m.folder ? roomed(m.folder) : "", own = at && !under(home, at) && !(work && under(work, at)) ? it.takes(at) : undefined;
              return [{ chat: m.id, last: m.running ? Date.now() : m.updated, ...(leads.has(m.id) ? { leads: leads.get(m.id)! } : {}), ...(own ? { bytes: own } : {}), ...(late ? { late } : {}) }];
            });
          },
          tell: (chat, line, key) => { try { return watches?.wakeSaved(chat, line, key, undefined, undefined, true) ?? false; } catch { return false; } } });
      }
      let ticks = 0;
      const look = () => { try { const s = free(); if (s && ticks++ % 60 === 0) room!.sample(s); roomTell?.look(s); } catch (e) { log(`[room] ${(e as Error).message}`); } };
      look(); roomClock = setInterval(look, 60_000); roomClock.unref?.();
      if (looks) registerRoomTools(named, { ask: async (chat, a = {}) => {
        // (one that's held to a folder hears of that one only)
        const m = ch.list().find((x) => x.id === chat), as = m && ch.asRuns(chat);
        if (!m || !as) return "No such conversation here.";
        roomTell?.begun(chat, "looked");
        let its: string | null; try { its = heldTo(chat); } catch { return it.ask(chat); }
        if (its !== null) { const of = a.folder === undefined ? its : roomed(a.folder); if (!under(of, its)) return `You may ask only for folders in ${quote(its, 400)}, where you work.`; return it.ask(chat, { ...a, folder: of }); }
        return it.ask(chat, a);
      } }, { closing, asks: mac });
    }
    registerAwayVerbs(verbs, awayAsks && away ? { calls: away, asks: awayAsks, halted: () => (halted() ? STOPPED : ch.paused), speeds, ...(closed ? { closed } : {}), wordOf: (key) => transport?.wordOf(key) ?? "browser", ...(process.platform === "darwin" ? { show: showInFinder } : {}) } : null, awayOff);
    // (an agent as a file, for the command line on this computer and the person's pages: agentfile/)
    imports = openImport({ dir: o.dir, work, chats, messages, host: o.name, attachments: join(workIn(home, work).home, "Attachments"), log });
    agentFiles = openAgentFiles({ dir: o.dir, chats, messages, imports, host: o.name, hostId: hostKeys.id, version: o.release?.version ?? "", attachments: join(workIn(home, work).home, "Attachments"), known: knownSecrets, log });
    registerAgentFileVerbs(verbs, agentFiles);
    fromProgram = openFromProgram({ dir: join(o.dir, "programs"), chats, messages, watches, known: knownSecrets, log });
    makeAgents = openMakeAgents({ chats, messages, accounts, models: () => models.list(), known: knownSecrets, log });
    registerModelVerbs(verbs, { models, maxSteps: o.openModels?.maxSteps ?? MAX_STEPS, strict: hostStrict, log });
    if (o.release) {
      const r = o.release, ch = chats, from = r.updateUrl;
      if (from) updater = new Updater({ dir: o.dir, version: r.version, url: typeof from === "function" ? from : () => from, keys: r.keys, channel: r.channel, log, failed: () => readFailed(o.dir, log), installed: () => { try { return readConfig(o.dir).service?.version; } catch { return undefined; } }, onStatus: () => transport?.notify("host.status", admin?.status()) });
      admin = startAdmin({ dir: o.dir, version: r.version, chats: ch, notebooks: () => ks.holding(), halted, updater, terminals: () => terms?.running() ?? 0, twice: () => !!transport?.link?.twice, service: r.service, exit: r.exit, log, port: () => transport?.loopbackPort,
        pair: async () => { linkAsked = true; const t = transport; await t?.link?.known(RELAY_SAYS_MS); return t && t === transport ? pairAnswer(t) : null; },
        agentFiles: () => agentFiles,
        makeAgents: () => makeAgents,
        fromProgram: () => fromProgram,
        stop: async (what) => {
          if (!transport) return { ok: false, error: "Sagebrush isn't up yet" };
          const S = transport.stopping;
          if (what === "pause") { const { already, left } = await S.pause(); return { ok: true, paused: S.paused, ...(already ? { already } : {}), ...(left ? { left } : {}) }; }
          const r = await S.resume();
          return { ok: true, paused: S.paused, ...("nothing" in r ? { nothing: true as const } : "newer" in r ? { newer: true as const } : "no" in r ? { site: true as const } : {}) };
        },
        subscriptions: (c) => accounts.choice(c),
        browsers: () => { const S = transport?.sessions, l = S?.list(); return l ? [...l.devices.map((d) => (["tries", "time"].includes(d.unanswered && S!.asking(d).over || "") ? { ...d, asksNoMore: true as const } : d)), ...l.left] : null; },
        chain: () => transport?.chain?.state() ?? null,
        answer: (code) => {
          if (!transport) return { ok: false, error: "Sagebrush isn't up yet" };
          const typed = typedCode(code), again = "press Ask again in that browser, and type the code it shows then";
          if (!typed) return { ok: false, error: "that isn't a new browser's code: twelve characters, which it shows itself" };
          // (one that was here before everything was stopped, and may do nothing since: the person says it's theirs, once more)
          const its = transport.sessions.byCode(typed), S = transport.stopping;
          if (its && !its.unanswered && !S.stops.mayCall(its.key)) { transport.sessions.yesAgain(its.key); S.answered(its.key); return { ok: true, name: its.name, kind: its.kind, code: fingerprint(its.key) }; }
          const r = transport.sessions.answerByCode(typed);
          if ("device" in r) return { ok: true, name: r.device.name, kind: r.device.kind, code: fingerprint(r.device.key) };
          if ("none" in r) return { ok: false, error: "no browser waits for your yes" };
          if ("over" in r) return { ok: false, error: `${r.over === "tries" ? "too many wrong codes were typed" : "it asked too long ago"}: ${again}` };
          if ("wrong" in r) return { ok: false, error: "no browser that waits shows that code" };
          return { ok: false, error: `no browser that waits shows that code (${r.left} more ${r.left === 1 ? "try" : "tries"})` };
        },
        remove: (code) => {
          if (!transport) return { ok: false, error: "Sagebrush isn't up yet" };
          const l = transport.sessions.list(), it = [...l.devices, ...l.left].find((x) => x.fingerprint === code);
          if (!it) return { ok: false, error: `no browser paired here has the code ${code}` };
          const its = transport.sessions.letIn(it.key);
          transport.sessions.removeHere(it.key);
          return { ok: true, letIn: its.map((x) => ({ code: fingerprint(x.key), name: x.name, kind: x.kind, lastUsed: x.lastUsed, ...("left" in x ? (x.idle ? { idle: true as const } : { out: x.left }) : {}) })) };
        },
        onStatus: (s) => transport?.notify("host.status", s), beforeRestart: () => { added.stop(); older?.stop(); void packer?.stop(); makeAgents?.stop(); global.stop(); endRoom(); putAway?.close(); drive?.close(); terms?.stop(); ks.stopAll("Sagebrush is restarting"); checks?.stop(); jobs?.stop(); peers.stop(); transport?.stop(); try { sensors?.stop(); } catch {} fromProgram?.stop(); try { watches?.stop(); } catch {} ch.stopAll(); endpoint.stop(); } });
      verbs.register({ name: "host.status", params: () => ({}), handler: () => admin!.status() });
      verbs.register({ name: "host.check", params: () => ({}), handler: () => admin!.check() });
      verbs.register({
        name: "host.upgrade",
        params: (raw) => {
          const p = obj(raw), when = str(p, "when", { max: 8, def: "idle" });
          if (when !== "idle" && when !== "now") throw new VerbError(ERR.BAD_PARAMS, "when: idle or now");
          for (const k of ["rollback", "cancel"]) if (p[k] !== undefined && typeof p[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
          if (p.turns !== undefined && !(Number.isSafeInteger(p.turns) && (p.turns as number) >= 0)) throw new VerbError(ERR.BAD_PARAMS, "turns: how many may be stopped");
          return { when: when as "idle" | "now", rollback: p.rollback === true, cancel: p.cancel === true, ...(p.version === undefined ? {} : { expect: str(p, "version", { max: 60 }) }), ...(p.turns === undefined ? {} : { turns: p.turns as number }) };
        },
        handler: (p) => admin!.upgrade(p),
      });
    }
    // (each on its own: one that fails doesn't keep the other running. One that signed out: its terminals only, which nobody
    //  can come back to; what a notebook runs may still write its files)
    const removed = (key: string, left: boolean) => { peers.look(); for (const its of left ? [terms] : [terms, kernels]) try { its?.deviceRemoved(key); } catch (e) { log(`what a removed device ran here didn't all end: ${(e as Error)?.message ?? e}`); } };
    transport = startTransport({ stateDir: o.dir, verbs, host: { name: o.name }, relay: o.relay, loopback: o.port === undefined ? undefined : { port: o.port, origins: o.origins }, direct: o.direct && { mode: o.direct, program: o.directProgram }, log, sessions: { beforeRemove: o.release?.trialOver }, onDeviceRemoved: removed, hosts: { linked: peers.linked, came: peers.came, relayUp: peers.up } });
  } catch (e) {
    added.stop();
    try { terms?.stop(); } catch {}
    try { checks?.stop(); } catch {}
    try { jobs?.stop(); } catch {}
    try { putAway?.close(); drive?.close(); endRoom(); if (ownRoom) { ownRoomGives(null); ownRoom.end(); } } catch {}
    try { messages?.stop(); } catch {}
    try { ends?.stop(); } catch {}
    fromProgram?.stop();
    try { watches?.stop(); } catch {}
    try { sensors?.stop(); } catch {}
    try { admin?.stop(); } catch {}
    try { peers.stop(); } catch {}
    try { transport?.stop(); } catch {}
    try { files?.stop(); } catch {}
    try { kernels?.stopAll(); } catch {}
    try { chats?.stopAll(); } catch {}
    try { chatIndex?.stop(); } catch {}
    try { usage?.stop(); } catch {}
    try { turnBook?.stop(); } catch {}
    accounts.stop();
    endpoint.stop();
    throw e;
  }
  const t = transport!, c = chats!;
  const older = o.olderCopies ? olderDaily({ places: () => accounts.folders(), chats: () => c.metas(), on: (agent, id) => accounts.isOn(agent, id), running: (id) => c.isRunning(id), log }, o.olderCopies) : null;
  const packer = o.packs ? openPacker({ folders: () => c.ids().filter((id) => !c.isRunning(id)).map(keptDir), names: [CLAUDE_KEPT[0], CODEX_KEPT[0]], off: halted, log, ...(typeof o.packs === "object" ? { times: o.packs } : {}) }) : null;
  t.link?.onTwice(() => admin?.changed());
  peers.look();
  // (before anything can reach them: the turns that waited for their program when the host last stopped)
  // (nothing of it while everything here is stopped: then as it goes on)
  const stopping = t.stopping;
  stopping.runs(stopHere({ chats: c, log, known: running.known, agents: () => agentsRun, terms: () => terms, kernels: () => kernels, jobs: () => jobs, sensors: () => sensors, watches: () => watches, messages: () => messages, drive: () => drive, opening: () => putAway, marked, spared: () => t.direct?.pid, path: join(o.dir, "frozen.json"), trusted: (key) => stopping.trusted(key) }));
  if (stopping.paused) c.halted = STOPPED; else c.resume();
  // (…and who waits for one of them: its turn may have ended as the host did)
  ends?.start();
  void tell.resume().catch((e) => log(`[board] ${(e as Error).message}`));
  // (which programs are here: asked now, so the first message needn't wait for it)
  for (const k of AGENT_KINDS) void programs.findAsync(k).catch(() => {});
  const garden = makeGardener({ mem: memory, checker, log, place: global.place });
  garden.start();
  global.begin();
  updater?.start(o.release?.checkAfterMs ?? 60_000);
  return {
    transport: t, chats: c, tools, endpoint, programs, accounts, admin, updater, memory, global, peers, board, checker, messages: messages!, xchat: xchat!, watches: watches!, jobs: jobs!, sensors: sensors!, clones, garden, models, place: place!, files: files!, terms: terms!, kernels: kernels!, drive: drive!,
    /** A one-time pairing link for this terminal only. */
    pairingLink: () => pairingLink(t),
    pairAnswer: () => pairAnswer(t),
    linkAsked: () => linkAsked,
    stop() { added.stop(); older?.stop(); void packer?.stop(); accounts.stop(); makeAgents?.stop(); garden.stop(); global.stop(); messages?.stop(); ends?.stop(); sensors?.stop(); fromProgram?.stop(); watches?.stop(); updater?.stop(); admin?.stop(); endRoom(); putAway?.close(); drive?.close(); terms?.stop(); kernels?.stopAll(); checks?.stop(); jobs?.stop(); peers.stop(); t.stop(); files?.stop(); c.stopAll(); chatIndex?.stop(); programs.stop(); usage?.stop(); endpoint.stop(); },
  };
}

/** How often a host that waits for its port tries again, and says again that it waits. */
/** Say some ids at once, and those that come within `ms` after that together (of more than 200, not all). */
function gathered(say: (ids: string[]) => void, ms: number) {
  let next: string[] | null = null;
  const go = (ids: string[]) => { next = []; say(ids); setTimeout(() => { const l = next!; next = null; if (l.length) go(l); }, ms).unref?.(); };
  return (ids: string[]) => { if (!next) go(ids); else if (next.length <= 200) next.push(...ids); };
}
/** Do it now, and once more for all the times it's asked within `ms` after that, or within ten times what it took: so
 *  something slow (a long list, many windows) never takes more than a tenth of the time. */
function spaced(run: () => void, ms: number) {
  let waits = false, again = false;
  const go = () => {
    waits = true; again = false;
    const t = performance.now();
    try { run(); } finally { setTimeout(() => { waits = false; if (again) go(); }, Math.max(ms, 10 * (performance.now() - t))).unref?.(); }
  };
  return () => { if (waits) again = true; else go(); };
}
const LIST_MS = 100;
const RETRY_MS = 3000, SAY_MS = 3_600_000;
/** How long a pairing link waits for the relay to take this host, or refuse it, so that what's said with it is so. */
const RELAY_SAYS_MS = 5000;

/** `sagebrush-host [run]`: the host in this terminal, or under its service (service.ts). Before anything else, a pending
 *  upgrade is counted (release/upgrade.ts startupCheck), and one that never came up healthy is rolled back. */
export async function runHost(argv: string[]) {
  protectHost((s) => console.log(s));
  // (a pending upgrade counted first, before the options are even read: every failed start counts)
  const service = !!process.env.SB_HOST_SERVICE, dir = dirOf(argv);
  const start = startupCheck(dir, VERSION, (s) => console.log(s));
  if (start.action === "rolled-back") {
    console.log(`[upgrade] ${start.text}${service ? " (restarting)" : " (start Sagebrush again)"}`);
    process.exit(service ? RESTART_CODE : 1);
  }
  if (start.action === "again") { console.log(`[upgrade] ${VERSION} didn't come up healthy, and can't yet put back what the version before it needs: trying again`); process.exit(service ? RESTART_CODE : 1); }
  if (start.action === "back") console.log(`[upgrade] ${start.text}`);
  if (start.action === "trial") console.log(`[upgrade] ${VERSION}: start ${start.attempts} after the upgrade`);
  beforeMigration((path, from) => keepOlder(dir, VERSION, path, from));
  const v = (() => {
    try { return runOptions(argv); }
    catch (e: any) { startFailed(dir, VERSION, String(e?.message ?? e)); console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(2); }
  })();
  let urlSaid = false;
  // (read again at each check: an install with another --update-url needs no restart)
  const updateUrl = () => {
    if (v.updateUrl ?? process.env.SB_UPDATE_URL) return v.updateUrl ?? process.env.SB_UPDATE_URL;
    try { const u = readConfig(dir).update_url; urlSaid = false; return u; }
    catch (e: any) { if (!urlSaid) console.error(`[upgrade] ${e?.message ?? e}: running without it (no update URL from it)`); urlSaid = true; }
  };
  // (the channel its install said, or given beside --update-url where nothing is installed: a container. A config that
  //  can't be read is no channel, never the default)
  const channel = () => { if (v.channel) return v.channel; try { return readConfig(dir).channel ?? DEFAULT_CHANNEL; } catch { return null; } };
  // (the relay's sign-in token: the environment, else the file install keeps it in; never the command line)
  let token = process.env.SB_RELAY_TOKEN?.trim() || undefined;
  if (!token && existsSync(relayTokenFile(dir))) token = readFileSync(relayTokenFile(dir), "utf8").trim() || undefined;
  // (stopped or restarted as asked, once it was up: not a start of a new version that failed)
  const asked = () => { if (host) recount(dir, VERSION, -1); };
  const options: HostOptions = {
    dir,
    name: (v.name ?? hostname()).slice(0, 80),
    work: v.work,
    origins: v.origins,
    relay: v.relay ? { url: v.relay, ...(token ? { token } : {}) } : undefined,
    direct: v.direct,
    openModels: { strict: v.strict || process.env.SB_OPEN_MODELS_STRICT === "1" },
    site: v.site,
    given: { ...(process.env.SB_CLAUDE ? { claude: process.env.SB_CLAUDE } : {}), ...(process.env.SB_CODEX ? { codex: process.env.SB_CODEX } : {}) },
    release: { version: VERSION, updateUrl, keys: builtInKeys(), channel, service, exit: (code) => { asked(); process.exit(code); }, trialOver: () => { if (onTrial(dir, VERSION)) endTrial(dir); } },
  };
  const other = siteNotAllowed(v);
  if (other) console.error(`[loopback] ${siteText(other, v.origins)}`);

  // (the port given, else the one kept, else, at the first start, one chosen now: link/port.ts. It's kept before any link
  //  names it: a host that couldn't would be on another port at its next start, unless --port says which)
  type Blocked = { why: string; help?: string; port?: number };
  const ready = (): Blocked | { port: number } => {
    let kept: number | null = null;
    try { kept = keptPort(dir); }
    catch (e: any) { if (v.port === null) return { why: `the port Sagebrush keeps can't be read: ${e?.message ?? e}`, help: portHelp(dir, 0, "") }; }
    try {
      const port = v.port ?? kept ?? choosePort(), code = port ? portTaken(port) : null;
      if (code) return { why: portWhy(dir, port, code), help: portHelp(dir, port, code), port };
      // (one given is given at the next start too)
      if (port && port !== kept) try { keepPort(dir, port); } catch (e: any) { if (v.port === null) return { why: `couldn't keep the loopback port: ${e?.message ?? e}` }; console.error(`[loopback] couldn't write down port ${port} (${e?.message ?? e}): it's used because --port says so`); }
      return { port };
    } catch (e: any) { return { why: String(e?.message ?? e) }; }
  };
  let host: ReturnType<typeof startHost> | null = null, waits: { why: string; said: number; admin: Admin } | null = null;
  const stop = () => { asked(); waits?.admin.stop(); host?.stop(); process.exit(0); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  while (!host) {
    let r = ready();
    if (!("why" in r)) {
      waits?.admin.stop();
      if (waits) { trialWaits(dir, VERSION, false); console.log("Sagebrush can start now."); waits = null; }
      try { host = startHost({ ...options, port: r.port }); break; }
      catch (e: any) {
        // (taken in the moment between: wait for it again)
        if (e?.code !== "EADDRINUSE") { startFailed(dir, VERSION, String(e?.message ?? e)); throw e; }
        r = { why: portWhy(dir, r.port, e.code), help: portHelp(dir, r.port, e.code), port: r.port };
      }
    }
    const b = r as Blocked;
    if (!service) {
      startFailed(dir, VERSION, b.why);
      console.error(`sagebrush-host: ${b.why}: not started.${b.help ? `\n${b.help}` : ""}`);
      process.exit(1);
    }
    // (under the service: nothing here is the version's fault, or gets better by starting again. The host waits, its start
    //  not counted against a new version, says so once and then once an hour, and can be asked to restart: admin.ts)
    if (!waits || waits.why !== b.why) {
      if (!waits) trialWaits(dir, VERSION, true);
      waits?.admin.stop();
      console.error(`sagebrush-host: ${b.why}: not started yet. It tries again every few seconds, and starts by itself once it can.${b.help ? `\n${b.help}` : ""}`);
      waits = { why: b.why, said: Date.now(), admin: startAdmin({ dir, version: VERSION, updater: null, service, waiting: { why: plain(b.why), port: b.port }, chats: { busy: () => 0, interruptAll() {}, paused: null }, log: (s) => console.log(s) }) };
    } else if (Date.now() - waits.said > SAY_MS) { waits.said = Date.now(); console.error(`sagebrush-host: still not started: ${b.why}`); }
    await new Promise((ok) => setTimeout(ok, RETRY_MS));
  }
  // (first, so that what's said from here on is among its lines)
  const lost = trace(dir, VERSION);
  if (lost) console.error(`[start] Sagebrush had stopped without warning before this start; what is known of it is in ${stoppedFile(dir)}`);
  const port = host.transport.loopbackPort;
  console.log(`Sagebrush agent host ${VERSION} "${host.transport.keys.id}" is running${port ? ` (loopback port ${port})` : ""}.`);
  if (service) console.log(`For a link that pairs a browser with it:\n  ${command(dir, "pair")}`);
  else {
    await host.transport.link?.known(RELAY_SAYS_MS);
    // (a script that starts the host and asks for a link at once has its own already)
    if (!host.linkAsked()) console.log(linkText(host.pairAnswer(), { dir, away: awayFrom(), user: userName() }));
    console.log(`For another link (each new one ends the one before):\n  ${command(dir, "pair")}`);
  }
  // (only once this version's own trial is over: it counted its starts itself, and it's the one that can put back what the
  //  version before it needs)
  const starter = () => { if (service) try { if (useStarter(dir)) console.log("[upgrade] the service now runs bin/start, which goes back from a new version that doesn't start"); } catch (e: any) { console.error(`[upgrade] the service still runs bin/current itself: ${e?.message ?? e}`); } };
  const upgraded = markHealthy(dir, VERSION, settleMs(), starter);
  if (upgraded) console.log(`[upgrade] ${upgraded}`);
  return host;
}

if (import.meta.main) void runHost(process.argv.slice(2));
