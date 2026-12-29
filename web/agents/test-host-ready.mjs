// ci: web-runner order=184 runner=bun
// What a new chat on a host is offered (page/host-ready.ts).
//   bun web/agents/test-host-ready.mjs
import { lackWords, offerOf, standingOf } from "./page/host-ready.ts";

let bad = 0;
const ok = (id, good, got) => { console.log(`${good ? "ok" : "NOT OK"} ${id}${good ? "" : ` ${JSON.stringify(got)}`}`); if (!good) bad++; };
const eq = (id, got, want) => ok(id, JSON.stringify(got) === JSON.stringify(want), { got, want });

const acc = (x = {}) => ({ id: "default", key: "", signedIn: false, who: "", removable: false, inUse: false, asking: false, unknown: false, ...x });
const prog = (agent, x = {}) => ({ agent, name: agent, installed: true, managed: true, asking: false, accounts: [acc()], ...x });
const IN = { accounts: [acc({ signedIn: true })] }, GONE = { installed: false, size: 166_400_000 };
const model = (id, x = {}) => ({ id, provider: "openrouter", name: id, key: "…1a2b", ...x });
const there = (claude, codex, models = null) => ({ program: (a) => (a === "claude" ? claude && prog("claude", claude) : codex && prog("codex", codex)) || null, models });
const chat = (agent, updated, x = {}) => ({ id: `c${updated}`, title: "", agent, created: 0, updated, ...x });

eq("HR-first: nothing known yet: Claude Code, as ever", offerOf(there(null, null), undefined, []), { agent: "claude" });
eq("HR-claude: both ready, nothing used: Claude Code", offerOf(there(IN, IN), undefined, []), { agent: "claude" });
eq("HR-codex: only Codex is installed: Codex", offerOf(there(GONE, IN), undefined, []), { agent: "codex" });
eq("HR-codex-signed-in: Claude Code isn't signed in: Codex", offerOf(there({}, IN), undefined, []), { agent: "codex" });
eq("HR-open: only an open model is there: that one", offerOf(there(GONE, GONE, [model("a", { key: null }), model("b")]), undefined, []), { agent: "open", model: "b" });
eq("HR-open-endpoint: a server of the person's own needs no key", offerOf(there(GONE, {}, [model("a", { key: null, provider: "endpoint" })]), undefined, []), { agent: "open", model: "a" });
eq("HR-open-used: the open model used last there, the newest chat's", offerOf(there(GONE, GONE, [model("a"), model("b"), model("c")]), undefined, [chat("open", 3, { model: "b" }), chat("open", 9, { model: "c", effort: "high" }), chat("claude", 10)]), { agent: "open", model: "c", effort: "high" });
eq("HR-open-beside: an open model used last stays the choice beside a ready Claude Code", offerOf(there(IN, IN, [model("a")]), undefined, [chat("open", 9, { model: "a" }), chat("claude", 3)]), { agent: "open", model: "a" });
eq("HR-open-gone: one the host has no more isn't offered", offerOf(there(IN, IN, [model("a")]), { agent: "open", model: "x" }, []), { agent: "claude" });
eq("HR-open-unsaid: nor one it hasn't said it has", offerOf(there(null, null), { agent: "open", model: "x" }, []), { agent: "claude" });
eq("HR-last: this browser's own last choice goes first, with its model", offerOf(there(IN, IN), { agent: "codex", model: "gpt", effort: "low" }, [chat("claude", 9)]), { agent: "codex", model: "gpt", effort: "low" });
eq("HR-last-gone: not when it isn't there any more", offerOf(there(IN, GONE), { agent: "codex", model: "gpt" }, [chat("claude", 9)]), { agent: "claude" });
eq("HR-none: nothing is ready: the last used, which says what it lacks", offerOf(there(GONE, {}, []), undefined, [chat("codex", 9)]), { agent: "codex" });
eq("HR-none-ever: nothing is ready, nothing used: Claude Code", offerOf(there(GONE, GONE, []), undefined, []), { agent: "claude" });
eq("HR-unknown: a program that didn't say isn't passed over for an open model", offerOf(there({ accounts: [acc({ unknown: true })] }, GONE, [model("a")]), undefined, []), { agent: "claude" });
eq("HR-asking: nor one its host still asks", offerOf(there({ asking: true, installed: false }, null, [model("a")]), undefined, []), { agent: "claude" });
{ const t = there(IN, {}, [model("a")]);
  eq("HR-gone", [standingOf(t, { agent: "open", model: "b" }), lackWords(standingOf(t, { agent: "open", model: "b" })), lackWords(standingOf(t, { agent: "open" })), lackWords(standingOf(there(IN, null), { agent: "open", model: "b" }))], [{ lacks: "model", gone: true }, "model removed", "", ""], "a model that was taken off its host is said to be; none chosen, or a host that hasn't said, isn't"); }
{ const t = there(GONE, {}, [model("a", { key: null })]), w = (c, sized) => lackWords(standingOf(t, c), sized);
  eq("HR-words", [w({ agent: "claude" }), w({ agent: "claude" }, true), w({ agent: "codex" }, true), w({ agent: "open", model: "a" }), lackWords(standingOf(there(IN, null), { agent: "claude" }), true), lackWords(standingOf(there({ installed: false }, null), { agent: "claude" }), true)], ["not installed here", "not installed here (166 MB)", "not signed in", "no key", "", "not installed here"]); }
{ const t = there(IN, IN, [model("a")]), w = (c) => lackWords(standingOf(t, c));
  eq("HR-words-gone: an open model that was taken away is said to be; one not chosen yet isn't", [w({ agent: "open", model: "x" }), w({ agent: "open" }), w({ agent: "open", model: "a" })], ["model removed", "", ""]); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log("host-ready: all good");
