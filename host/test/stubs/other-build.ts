// Another build of the same version, for test-release-e2e.mjs: the same host, other bytes. Built only by the suite.
import { cli } from "../../src/cli.ts";

process.title = "sagebrush-host, another build";
cli(process.argv.slice(2)).catch((e) => { console.error(`sagebrush-host: ${e?.message ?? e}`); process.exit(1); });
