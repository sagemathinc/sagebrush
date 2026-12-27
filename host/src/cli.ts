// The sagebrush-host executable: one program for the host and everything around it.
//   sagebrush-host [run] [host options]       the host (main.ts)
//   sagebrush-host install | uninstall | adopt | pair | upgrade | rollback ...   (release/service.ts)
//   sagebrush-host browsers [remove CODE]     the browsers paired with it (release/browsers.ts)
//   sagebrush-host agent export CHAT [FILE]   an agent of this host as a file (agentfile/cli.ts)
//   sagebrush-host agent import FILE          an agent's file, taken in here (agentfile/cli.ts)
//   sagebrush-host agent from-cocalc CHAT     such a file, from a CoCalc chat, in its project (agentfile/from-cocalc.ts)
//   sagebrush-host version                    its version
//   sagebrush-host tools-server               the agents' MCP server (tools/server.ts), as each agent starts it
//   sagebrush-host direct-link                the process of the direct connections (link/direct-run.ts), as the host starts it
//   sagebrush-host agent-file                 one such file made or read (agentfile/worker.ts), as the host starts it
//   sagebrush-host drive-saver                one save of the host's folder (drive/saver.ts), as the host starts it
// `sagebrush host ...` runs this program too: the sagebrush command hands its arguments over (packages/sagebrush).
//   sagebrush-host outside ...                the program of an agent outside, and its commands (outside/cli.ts): loaded alone,
//                                             for an agent runs them often
import { VERSION } from "./release/version.ts";

const HELP = `sagebrush-host ${VERSION}: the Sagebrush agent host
  sagebrush-host [run] [--dir D] [--name N] [--work W] [--relay URL] [--site URL] [--origin O]... [--port P]
                       [--direct on|local|off]
  sagebrush-host install [--dir D] [--name N] [--update-url URL] [--channel dev|stable] [--no-start] [--now] [--wait SECONDS]
                         [--allow-downgrade] [--new-path] [host options]
  sagebrush-host pair [--dir D]
  sagebrush-host browsers [--dir D]
  sagebrush-host browsers remove CODE... [--dir D]
  sagebrush-host agent export CHAT [FILE] [--for-other [--context]] [--dir D]
  sagebrush-host agent import FILE [--mine (--copy | --moved) | --theirs [--as-mine]] [--name NAME] [--again] [--dir D]
  sagebrush-host agent from-cocalc CHAT [--thread ID] [--name NAME] [--out FILE] [--site URL] [--no-pictures]
  sagebrush-host uninstall [--dir D] [--name N]
  sagebrush-host upgrade [--now] [--cancel] [--status] [--check] [--dir D]
  sagebrush-host rollback [--now] [--dir D]
  sagebrush-host adopt [--dir D]
  sagebrush-host outside help                (for an agent that runs where there is no host)
  sagebrush-host version`;

export async function cli(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case "install": return (await import("./release/service.ts")).install(rest);
    case "uninstall": return (await import("./release/service.ts")).uninstall(rest);
    case "adopt": return (await import("./release/service.ts")).adopt(rest);
    case "pair": return (await import("./release/service.ts")).pairCli(rest);
    case "browsers": return (await import("./release/browsers.ts")).browsersCli(rest);
    case "agent": { const { agentCli } = await import("./agentfile/cli.ts"); return agentCli(rest); }
    case "upgrade": return (await import("./release/service.ts")).upgradeCli(rest);
    case "rollback": return (await import("./release/service.ts")).upgradeCli(rest, true);
    case "version": case "--version": case "-V": console.log(VERSION); return;
    case "help": case "--help": case "-h": console.log(HELP); return;
    case "outside": return (await import("./outside/cli.ts")).outsideCli(rest);
    case "tools-server": { const { runToolServer } = await import("./tools/server.ts"); return runToolServer(); }
    case "direct-link": { const { runDirect } = await import("./link/direct-run.ts"); return runDirect(); }
    case "agent-file": { const { runWorker } = await import("./agentfile/worker.ts"); return runWorker(); }
    // (one save of the host's folder, as the host starts it: drive/saver.ts)
    case "drive-saver": { const { runSaver } = await import("./drive/saver.ts"); return runSaver(); }
    case "run": { const { runHost } = await import("./main.ts"); await runHost(rest); return; }
    default:
      if (cmd !== undefined && !cmd.startsWith("-")) { console.error(`sagebrush-host: no command ${cmd}\n${HELP}`); process.exit(2); }
      { const { runHost } = await import("./main.ts"); await runHost(argv); }
  }
}

if (import.meta.main) {
  cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
}
