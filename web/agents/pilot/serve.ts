// The agent-hosts pilot, built and served in one command (no backend: everything runs in the page):
//   bun web/agents/pilot/serve.ts [port]        then open http://localhost:8790/
// The chat's look is the Agents page's own: its turn, tool, prompt and diff rules are taken from web/agents/index.html.
import { join } from "node:path";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

const here = import.meta.dir, out = join(here, "dist");
const port = Number(process.argv[2] ?? process.env.PORT ?? 8790);
mkdirSync(out, { recursive: true });

async function build() {
  const r = await Bun.build({ entrypoints: [join(here, "app.ts")], outdir: out, target: "browser", minify: false });
  if (!r.success) { for (const l of r.logs) console.error(l); throw new Error("build failed"); }
  const agents = readFileSync(join(here, "..", "index.html"), "utf8");
  const style = agents.slice(agents.indexOf("<style>") + 7, agents.indexOf("</style>"));
  // (the chat's own rules only: turns, a person's messages, tools, prompts, diffs)
  const chat = style.split("\n").filter((l) => /^\s*(details\.tool|\.(user|turn|msg|tag|tool|out|diff|attention|att-|thinking|bubble|who|who-info|demo|meta|spinner|status|turn-error|avatar))\b/.test(l)).join("\n");
  writeFileSync(join(out, "chat.css"), chat);
  writeFileSync(join(out, "index.html"), readFileSync(join(here, "index.html"), "utf8"));
  writeFileSync(join(out, "favicon.svg"), readFileSync(join(here, "favicon.svg"), "utf8"));
}
await build();
Bun.serve({
  port,
  async fetch(req) {
    let p = new URL(req.url).pathname;
    // (every screen has its own URL: a path without a file extension is the page, which routes it)
    if (p === "/" || !/\.[a-z0-9]+$/i.test(p)) {
      // (a reload rebuilds: the demo tracks the working tree; a failed build is shown, never a hang)
      try { await build(); } catch (e) { return new Response(`<pre>The pilot didn't build:\n${String((e as Error).stack ?? e).replace(/</g, "&lt;")}</pre>`, { status: 500, headers: { "content-type": "text/html" } }); }
      p = "/index.html";
    }
    const f = Bun.file(join(out, p.replace(/^\/+/, "").replace(/\.\.+/g, "")));
    return (await f.exists()) ? new Response(f) : new Response("not found", { status: 404 });
  },
});
console.log(`agent-hosts pilot: http://localhost:${port}/`);
