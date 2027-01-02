// The sagebrush-host executable: one program for the host and everything around it.
//   sagebrush-host [run] [host options]       the host (main.ts)
//   sagebrush-host install | uninstall | adopt | pair | upgrade | rollback ...   (release/service.ts)
//   sagebrush-host browsers [yes|remove CODE] the browsers paired with it (release/browsers.ts)
//   sagebrush-host pause | resume             everything it runs here stops, or goes on (release/stop.ts)
//   sagebrush-host subscriptions [move on]    how it chooses among several subscriptions (release/subscriptions.ts)
//   sagebrush-host agent new NAME, list       agents made here, one or many at once (agents/make-agents-cli.ts)
//   sagebrush-host agent send NAME ...        a script's message to an agent here (messages/from-program-cli.ts)
//   sagebrush-host agent export CHAT [FILE]   an agent of this host as a file (agentfile/cli.ts)
//   sagebrush-host agent import FILE          an agent's file, taken in here (agentfile/cli.ts)
//   sagebrush-host agent from-cocalc CHAT     such a file, from a CoCalc chat, in its project (agentfile/from-cocalc.ts)
//   sagebrush-host version                    its version
//   sagebrush-host tools-server               the agents' MCP server (tools/server.ts), as each agent starts it
//   sagebrush-host direct-link                the process of the direct connections (link/direct-run.ts), as the host starts it
//   sagebrush-host agent-file                 one such file made or read (agentfile/worker.ts), as the host starts it
//   sagebrush-host calc-run, calc-in          a calculation under the system's lock (calc/start.ts), as the host starts it
//   sagebrush-host drive-room                 one look at which folders take the disk's room (drive/room-walk.ts), as the host starts it
//   sagebrush-host drive-saver                one save of the host's folder (drive/saver.ts), as the host starts it
//   sagebrush-host drive-room                 one look at which folders take the disk's room (drive/room-walk.ts), as the host starts it
// `sagebrush host ...` runs this program too: the sagebrush command hands its arguments over (packages/sagebrush).
import { browsersCli } from "./release/browsers.ts";
import { adopt, install, pairCli, uninstall, upgradeCli } from "./release/service.ts";
import { stopCli } from "./release/stop.ts";
import { subscriptionsCli } from "./release/subscriptions.ts";
import { VERSION } from "./release/version.ts";

const HELP = `sagebrush-host ${VERSION}: Sagebrush's program for a computer where agents work
  sagebrush-host [run] [--dir D] [--name N] [--work W] [--relay URL] [--site URL] [--origin O]... [--port P]
                       [--direct on|local|off]
  sagebrush-host install [--dir D] [--name N] [--update-url URL] [--channel dev|stable] [--no-start] [--now] [--wait SECONDS]
                         [--allow-downgrade] [--new-path] [--relay-token] [options of run]
  sagebrush-host pair [--dir D]
  sagebrush-host browsers [--dir D]
  sagebrush-host browsers yes CODE [--dir D]
  sagebrush-host browsers remove CODE... [--yes] [--dir D]
  sagebrush-host pause [--dir D]
  sagebrush-host resume [--dir D]
  sagebrush-host subscriptions [move on|off | ask on|off] [--dir D]
  sagebrush-host agent new NAME [--n 7-10] [--on claude|codex|open] [--title T] [--folder F] [--model M] [--effort E]
                           [--account A] [--tags a,b] [--first FILE | --first-text TEXT] [--dry-run] [--dir D]
  sagebrush-host agent new --from LIST.json [--dry-run] [--dir D]
  sagebrush-host agent list [--json] [--dir D]
  sagebrush-host agent send NAME[,NAME...] (--file F | --text T | -) [--from WORD] [--low] [--wait SECONDS] [--dir D]
  sagebrush-host agent export CHAT [FILE] [--for-other [--context]] [--dir D]
  sagebrush-host agent import FILE [--mine (--copy | --moved) | --theirs [--as-mine]] [--name NAME] [--again] [--dir D]
  sagebrush-host agent from-cocalc CHAT [--thread ID] [--name NAME] [--out FILE] [--site URL] [--no-pictures]
  sagebrush-host uninstall [--dir D] [--name N]
  sagebrush-host upgrade [--now] [--cancel] [--status] [--check] [--dir D]
  sagebrush-host rollback [--now] [--dir D]
  sagebrush-host adopt [--dir D]
  sagebrush-host version
  sagebrush-host licenses`;

export async function cli(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case "install": return install(rest);
    case "uninstall": return uninstall(rest);
    case "adopt": return adopt(rest);
    case "pair": return pairCli(rest);
    case "browsers": return browsersCli(rest);
    case "pause": case "resume": return stopCli(cmd, rest);
    case "subscriptions": return subscriptionsCli(rest);
    case "agent": { const { agentCli } = await import("./agentfile/cli.ts"); return agentCli(rest); }
    case "upgrade": return upgradeCli(rest);
    case "rollback": return upgradeCli(rest, true);
    case "version": case "--version": case "-V": console.log(VERSION); return;
    case "licenses": case "licences": { const { licenses } = await import("./release/licenses.ts"); console.log(await licenses()); return; }
    case "help": case "--help": case "-h": console.log(HELP); return;
    case "tools-server": { const { runToolServer } = await import("./tools/server.ts"); return runToolServer(); }
    case "direct-link": { const { runDirect } = await import("./link/direct-run.ts"); return runDirect(); }
    case "agent-file": { const { runWorker } = await import("./agentfile/worker.ts"); return runWorker(); }
    // (one save of the host's folder, as the host starts it: drive/saver.ts)
    case "calc-run": { const { outer } = await import("./calc/start.ts"); return outer(rest, [process.execPath, "calc-in"]); }
    case "calc-in": { const { inner } = await import("./calc/start.ts"); return inner(rest); }
    case "drive-room": { const { runRoomWalk } = await import("./drive/room-walk.ts"); return runRoomWalk(); }
    case "drive-saver": { const { runSaver } = await import("./drive/saver.ts"); return runSaver(); }
    case "drive-room": { const { runRoomWalk } = await import("./drive/room-walk.ts"); return runRoomWalk(); }
    case "run": { const { runHost } = await import("./main.ts"); await runHost(rest); return; }
    default:
      if (cmd !== undefined && !cmd.startsWith("-")) { console.error(`sagebrush-host: no command ${cmd}\n${HELP}`); process.exit(2); }
      { const { runHost } = await import("./main.ts"); await runHost(argv); }
  }
}

if (import.meta.main) {
  cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
}
