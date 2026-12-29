// from-cocalc.ts as a program of its own, for a CoCalc project with no Sagebrush host in it: one script for its Node (22 or
// later), made by
//   bun build host/src/agentfile/cocalc-to-sagebrush.ts --target node --outfile cocalc-to-sagebrush.mjs
// and run there as  node cocalc-to-sagebrush.mjs CHAT [--thread ID]
import { fromCocalcCli } from "./from-cocalc.ts";

fromCocalcCli(process.argv.slice(2)).catch((e) => { console.error(`cocalc-to-sagebrush: ${e?.message ?? e}`); process.exit(1); });
