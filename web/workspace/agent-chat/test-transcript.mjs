// ci: web-runner order=372 runner=bun
// A chat as Markdown (web/workspace/agent-chat/transcript.ts), what Copy chat and a message's Copy put on the clipboard:
// the person's and the agent's messages, one line per tool call (its name and what it worked on) and per file (a link
// where the page knows its address), a prompt as one line with its answer; the agent's thinking left out.
//   bun web/workspace/agent-chat/test-transcript.mjs
import { handoffMarkdown, threadMarkdown, turnMarkdown, userMarkdown } from "./transcript.ts";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (c || detail === undefined ? "" : "\n" + String(detail))); if (!c) failures++; };

const turn = {
  kind: "turn", turn_id: "t1", state: "completed", started: 1,
  parts: [
    { kind: "thinking", text: "secret reasoning" },
    { kind: "message", id: "m1", revision: 1, text: "I'll make the notebook.", truncated: false },
    { kind: "tool", call: "c1" },
    { kind: "artifact", id: "/sin x squared.ipynb" },
    { kind: "tool", call: "c2" },
    { kind: "attention", id: "p1" },
    { kind: "message", id: "m2", revision: 1, text: "Done: it plots sin(x^2).", truncated: false },
  ],
  tools: { c1: { call: "c1", tool: "tool", name: "workspace_write_notebook", summary: "/sin x squared.ipynb", status: "ok", output: "" }, c2: { call: "c2", tool: "terminal", name: "Bash", summary: "echo `hi`", status: "error", output: "" } },
  attention: { p1: { id: "p1", kind: "permission", state: "approved", title: "Run   Bash?" } },
};
const thread = {
  id: "x", title: "draw a plot of sin(x^2)", applied_seq: 0,
  artifacts: [{ id: "/sin x squared.ipynb", kind: "notebook", title: "sin x squared.ipynb", body: "", turn_id: "t1", path: "/sin x squared.ipynb" }],
  entries: [{ kind: "user", id: "u1", text: "draw a plot of sin(x^2)\n", mode: "sent", time: 1 }, turn, { kind: "user", id: "u2", text: "for me only", mode: "note", time: 2 }],
};
const link = (p) => (p === "/sin x squared.ipynb" ? "https://sagebrush.space/?nb=abc" : null);

ok(userMarkdown({ ...thread.entries[0], context: "Private task update" }) === "**You:**\n\ndraw a plot of sin(x^2)", "copied user text excludes the task preface");
const md = threadMarkdown(thread, { agent: "Claude", link });
const want = `# draw a plot of sin(x^2)

**You:**

draw a plot of sin(x^2)

**Claude:**

I'll make the notebook.

- \`workspace_write_notebook\` \`/sin x squared.ipynb\`
- file: [/sin x squared.ipynb](<https://sagebrush.space/?nb=abc>)
- \`Bash\` \`\` echo \`hi\` \`\` (error)
- asked: Run Bash? (allowed)

Done: it plots sin(x^2).

**You (a note, not sent to the agent):**

for me only
`;
ok(md === want, "the whole chat: title, each message, a line per tool call, file and prompt, as one list between messages", md);
ok(!md.includes("secret reasoning"), "the agent's thinking is left out");
ok(turnMarkdown(thread, turn, { agent: "Claude" }).includes("- file: `/sin x squared.ipynb`"), "a file whose address the page doesn't know: named by its path");
ok(userMarkdown({ kind: "user", id: "q", text: "later", mode: "queued", time: 3 }) === "**You (queued):**\n\nlater", "a queued message says so");
ok(threadMarkdown({ id: "e", title: "", entries: [], artifacts: [], applied_seq: 0 }, { agent: "Claude" }) === "# Chat\n", "an empty chat: its title only");
ok(turnMarkdown(thread, { ...turn, parts: [], error: { code: "x", message: "the agent\nstopped" } }, { agent: "Codex" }) === "**Codex:**\n\nError: the agent stopped", "an error, on one line, under the agent's name");
ok(turnMarkdown(thread, { ...turn, parts: [], error: { code: "claude_login_expired", message: "Failed to authenticate: … or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN" } }, { agent: "Claude" }) === "**Claude:**\n\nYour Claude sign-in expired. On the computer running your agent, run `claude auth login` in a terminal, then send your message again.", "an expired Claude sign-in: the page's words, never Claude Code's (#1804)");

// a call started again (its row stands where it began): one line, there
{
  const t2 = { ...turn, parts: [{ kind: "tool", call: "c2" }, { kind: "message", id: "m", revision: 1, text: "again", truncated: false }, { kind: "tool", call: "c2" }] };
  for (const got of [turnMarkdown(thread, t2, { agent: "Claude" }), handoffMarkdown({ ...thread, entries: [t2] }, { agent: "Claude" })]) ok(got.split("`Bash`").length === 2 && got.indexOf("`Bash`") < got.indexOf("again"), "a call started again: one line, where its row is", got);
}

// the agent-switch handoff (C7; #16907's narrow): only what the agent saw since the last Clear, without notes, lines
// across the chat or messages still queued; a steer shown inside its turn is said there once, as "You (steering)"
{
  const say = (id, text) => ({ kind: "turn", turn_id: id, state: "completed", started: 1, parts: [{ kind: "message", id: "m" + id, revision: 1, text, truncated: false }], tools: {}, attention: {}, agent: "Claude in browser" });
  const th = { id: "h", title: "handoff", artifacts: [], entries: [
    { kind: "user", id: "u1", text: "before the clear", mode: "sent" }, say("a", "old answer"),
    { kind: "user", id: "c", text: "Context cleared", mode: "sent", marker: "context-cleared" },
    { kind: "user", id: "n", text: "a private note", mode: "note" },
    { kind: "user", id: "u2", text: "after the clear", mode: "sent" }, { ...say("b", "new answer"), parts: [{ kind: "message", id: "mb", revision: 1, text: "before", truncated: false }, { kind: "steer", id: "s" }, { kind: "message", id: "mb", revision: 1, text: " after", truncated: false }] },
    { kind: "user", id: "s", text: "the steer", mode: "steer", receipt: "delivered" },
    { kind: "user", id: "q", text: "still queued", mode: "queued" },
  ] };
  const h = handoffMarkdown(th, { agent: "Claude" });
  ok(!/before the clear|old answer|Context cleared/.test(h), "handoff: nothing from before the last Clear, and not the Clear's own line", h);
  ok(!/a private note/.test(h) && !/still queued/.test(h), "handoff: no notes (never sent) and no message still queued", h);
  ok(/after the clear[\s\S]*\*\*Claude:\*\*\n\nbefore\n\n\*\*You \(steering\):\*\*\n\nthe steer\n\nafter\n?$/.test(h) && (h.match(/the steer/g) ?? []).length === 1, "handoff: the conversation since, the steer once, inside its turn, between the text before and after it", h);
  // (Stop and clear with messages queued: the one answered since the Clear stands above it, its turn below)
  const u = (id, text) => ({ kind: "user", id, text, mode: "sent" }), clear = { kind: "user", id: "c", text: "Context cleared", mode: "note", marker: "context-cleared" };
  const split = [u("u1", "the references"), u("u2", "a title"), { ...say("a", "looking"), answers: "u1" }, clear, { ...say("b", "A Title"), answers: "u2" }];
  const hs = handoffMarkdown({ ...th, entries: split }, { agent: "Claude" });
  ok(/a title\n\n\*\*Claude:\*\*\n\nA Title\n$/.test(hs) && !/the references|looking/.test(hs), "handoff: a message queued before the Clear and answered after it, with its answer", hs);
  // (its copy here from before it went out with a note, under its first id: the turn names it by the marked one)
  const marked = handoffMarkdown({ ...th, entries: split.map((e) => (e.answers === "u2" ? { ...e, answers: "sbp.6.u2" } : e)) }, { agent: "Claude" });
  ok(marked === hs, "...also where that message is still under its first id", marked);
  const part = { ...say("p", "A Ti"), outcome: "interrupted", answers: "sbp.6.u2" }, again = handoffMarkdown({ ...th, entries: [...split.slice(0, -1), part, split.at(-1)] }, { agent: "Claude" });
  ok(/a title[^]*A Ti\n[^]*A Title\n$/.test(again), "...and stopped, then tried again: above both its turns", again);
}

console.log(failures ? `FAIL: ${failures}` : "all passed");
process.exit(failures ? 1 : 0);
