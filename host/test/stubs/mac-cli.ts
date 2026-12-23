// The sagebrush-host executable as it is on a Mac, for test-release-e2e.mjs on another system: launchd's part is played by
// a stand-in launchctl. Built only by the suite; no released executable has it.
import { cli } from "../../src/cli.ts";
import { pretend } from "../../src/release/service.ts";

pretend("darwin");
cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
