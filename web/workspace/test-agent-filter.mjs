// ci: web-runner order=485 runner=bun
// The agents that a few typed letters find, the nearest first (agent-filter.ts).
//   bun web/workspace/test-agent-filter.mjs
import { filterAgents } from "./agent-filter.ts";
let bad = 0;
const ok = (c, m, got) => { console.log(`${c ? "ok  " : "FAIL"} ${m}${c ? "" : ` ${JSON.stringify(got)}`}`); if (!c) bad++; };
const a = (name, title, last, more = {}) => ({ id: name || title, name, title, last, where: "Sagebrush · lab box", tags: [], ...more });
const all = [a("fleet-26-plans", "Fleet 26 plans", 90), a("claude-2", "Claude 2", 80), a("claude-126", "Numbers", 70), a("claude-26", "Tables", 1), a("runs-2026", "Runs", 60), a("lab", "The École page", 50, { tags: ["thesis"] }), a("", "Notes 2026", 40, { where: "this browser" })];
const is = (typed, want) => { const got = filterAgents(all, typed).map((x) => x.id).join(); ok(got === want, `"${typed}": ${want || "nobody"}`, got); };
is("26", "claude-26,fleet-26-plans,claude-126,runs-2026,Notes 2026");
is("claude-2", "claude-2,claude-26");
is("@claude-26", "claude-26");
is("claude 26", "claude-26,claude-126");
is("CLAUDE", "claude-2,claude-126,claude-26");
is("ecole", "lab");
is("#thesis", "lab");
is("this browser", "Notes 2026");
is("claude nobody", "");
is("  ", "");
is("@", "");
console.log(bad ? `agent-filter: ${bad} FAILED` : "agent-filter: all passed"); process.exit(bad ? 1 : 0);
