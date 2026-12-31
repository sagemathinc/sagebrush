// ci: web-runner order=184 runner=bun
// Which setting is found by the words a person would type (settings/find.ts), over the list as settings/list.ts
// has it: read from its text, so that a setting renamed there is renamed here.
//   bun web/agents/test-settings-find.mjs
import { readFileSync } from "node:fs";
import { find } from "./settings/find.ts";

let fails = 0, n = 0;
const ok = (c, m, d) => { n++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${m}${c || d === undefined ? "" : `  ${JSON.stringify(d)}`}`); };
const src = readFileSync(new URL("./settings/list.ts", import.meta.url), "utf8");
const list = [
  ...[...src.matchAll(/^    at\("[\w-]+", ("[^"]+"), ("[^"]+")/gm)].map((m) => ({ name: JSON.parse(m[1]), also: `computer host machine ${JSON.parse(m[2])}`, where: "lab box, Details" })),
  ...[...src.matchAll(/l\.push\(\{ name: ("[^"]+"), where: ([^,]+(?:, this chat[^,]*)?), also: ("[^"]+")/g)].map((m) => ({ name: JSON.parse(m[1]), also: JSON.parse(m[3]), where: "This chat" })),
  ...[...src.matchAll(/\[(?:\/[^/]+\/|"[#\w-]+"), ("[^"]+"), ("[^"]+")\]/g)].map((m) => ({ name: JSON.parse(m[1]), also: JSON.parse(m[2]), where: "Your account's menu" })),
];
ok(list.length >= 20, "the list is read", list.map((s) => s.name));
const first = (q) => find(list, q)[0]?.name, has = (q, name) => find(list, q).some((s) => s.name === name);
for (const [q, name] of [
  ["help", "Help"], ["docs", "Help"], ["wakes", "Wakes a day"], ["how often can my agents start", "Wakes a day"], ["how often may my agents wake", "Wakes a day"], ["project", "Name and project"], ["tags", "Name and tags"], ["wake limit", "Wakes a day"], ["budget", "Wakes a day"], ["pause wakes", "Pause all wake-ups"], ["maximum wakeups lab box", "Wakes a day"],
  ["API key", "Open model and its API key"], ["api keys", "Open model and its API key"], ["openrouter key", "Open model and its API key"], ["API key", "Agent and model"], ["API key", "Model settings"], ["API keys", "Agent and model"], ["API keys", "Model settings"], ["model", "Agent and model"], ["thinking", "Agent and model"], ["update", "Version and updates"], ["log in to Claude", "Sign-ins"], ["recovery code", "Browsers and recovery"],
  ["permission mode", "What it may do"], ["permissions", "What it may use"], ["hold messages", "Hold agents' messages to each other"], ["email", "Account"], ["usage", "Usage and cost"], ["Délete account", "Delete account"], ["rename", "Rename this chat"], ["log out", "Sign out"], ["add computer", "Add a computer"], ["add a host", "Add a computer"],
]) ok(first(q) === name || has(q, name) && find(list, q).length <= 6, `“${q}” finds ${name}`, find(list, q).map((s) => s.name));
for (const [q, name] of [["wakes", "Wakes a day"], ["sign out", "Sign out"], ["delete account", "Delete account"], ["memory", "Memory"], ["rename", "Rename this chat"], ["forget a computer", "Forget a computer"], ["forget this host", "Forget a computer"], ["pause all", "Pause all wake-ups"]]) ok(first(q) === name, `“${q}”: ${name} comes first`, first(q));
ok(!find(list, "").length && !find(list, "  ").length && !find(list, "zebra").length && !find(list, "wakes zebra").length, "nothing typed, or a word no setting has: nothing");
console.log(`${n - fails}/${n}`);
process.exit(fails ? 1 : 0);
