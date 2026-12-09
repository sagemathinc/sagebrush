// DEMO page build: `bun web/host-demo/build.ts` -> web/host-demo/dist/main.js (one file; xterm's CSS is inlined).
import { join } from "node:path";
const here = import.meta.dir;
const r = await Bun.build({ entrypoints: [join(here, "main.ts")], outdir: join(here, "dist"), target: "browser", minify: true, sourcemap: "none" });
if (!r.success) { for (const m of r.logs) console.error(m); process.exit(1); }
for (const o of r.outputs) console.log(o.path, o.size);
