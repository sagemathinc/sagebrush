// ci: web-runner order=611 runner=bun
// A request fitted to a small context (fit.ts): what goes first and what never, what a refusal says of sizes, and one turn's
// requests from the first to a refusal that nothing helps.
//   bun web/agents/om/test-om-fit.mjs
const { fitMessages, fitter, forgetLearned, headOf, LEAST, sizesIn, tailOf, tooLong } = await import("./fit.ts");
const { EMPTY_NUDGE } = await import("./pi-harness.ts");
let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 700) : "")); if (!c) failures++; };
const u = (content) => ({ role: "user", content }), a = (content) => ({ role: "assistant", content });
const step = (i, n = 3000) => [{ role: "assistant", content: null, tool_calls: [{ id: "c" + i, type: "function", function: { name: "read", arguments: "{}" } }] }, { role: "tool", tool_call_id: "c" + i, content: `R${i} ${"r".repeat(n)} E${i}` }];
const len = (x) => JSON.stringify(x).length, has = (m, ...w) => w.map((x) => (JSON.stringify(m).includes(x) ? x : "-")).join(" ");
const S = { role: "system", content: "SYS" };

{ // what goes, in order
  const talk = [S, u("Q1 " + "x".repeat(3000)), a("A1"), u("Q2 " + "x".repeat(3000)), a("A2"), u("NOW"), ...step(1), ...step(2), u("The person adds, while you work: ALSO"), ...step(3)];
  const at = (n) => { const r = fitMessages(talk, n); return `${has(r.messages, "SYS", "Q1", "Q2", "NOW", "R1", "R2", "ALSO", "R3", "E3")}|${r.left}|${len(r.messages) <= n}`; };
  ok(at(1e6) === "SYS Q1 Q2 NOW R1 R2 ALSO R3 E3|false|true" && fitMessages(talk, 1e6).messages.length === talk.length, "what fits goes whole", at(1e6));
  ok(at(len(talk) - 10) === "SYS - Q2 NOW R1 R2 ALSO R3 E3|true|true", "the oldest exchange first", at(len(talk) - 10));
  ok(at(8000) === "SYS - - NOW - R2 ALSO R3 E3|true|true", "then this turn's steps, the oldest first, each call with its result; what the person added stays", at(8000));
  ok(at(2500) === "SYS - - NOW - - ALSO R3 E3|true|true" && has(fitMessages(talk, 2500).messages, "its middle left out") !== "-", "then the middle of the last step's result", at(2500));
  const calls = fitMessages(talk, 4500).messages; ok(calls.filter((m) => m.tool_calls).length === calls.filter((m) => m.role === "tool").length, "never a call without its result");
  const was = [S, u("Q1"), { ...step(1)[0], reasoning: "THOUGHT " + "t".repeat(900) }, step(1)[1], u("Q2"), ...step(2), { ...a("A2"), reasoning_details: [{ text: "THOUGHT" }] }, u("NOW"), { ...step(3)[0], reasoning: "PLAN" }, step(3)[1]];
  const first = (n) => { const r = fitMessages(was, n); return `${has(r.messages, "THOUGHT", "Q1", "R1 " + "r".repeat(2900), "R2 " + "r".repeat(2900), "Q2", "NOW", "PLAN", "R3 " + "r".repeat(2900)).replace(/r{9,}/g, "whole")}|${r.left}`; };
  const all = len(was); ok([first(all), first(all - 100), first(all - 2500)].join("\n") === ["THOUGHT Q1 R1 whole R2 whole Q2 NOW PLAN R3 whole|false", "- Q1 R1 whole R2 whole Q2 NOW PLAN R3 whole|false", "- - - R2 whole Q2 NOW PLAN R3 whole|true"].join("\n"), "before an exchange goes: what the model thought in earlier ones, all of it at once", [first(all), first(all - 100), first(all - 2500)]);
  // (in a turn's request: nothing else goes if it fits without the thoughts and the least reply)
  { const said = [], b = { max_tokens: 4096, messages: [S, u("Q1 " + "x".repeat(18_000)), { ...a("A1"), reasoning: "t".repeat(4000) }, u("Q2")] }, sent = JSON.parse(fitter({ name: "thoughts", window: 8192, opening: () => null, fitted: (left) => said.push(left) })().first(JSON.stringify(b)));
    ok(has(sent.messages, "SYS", "Q1", "A1", "Q2", "ttt") === "SYS Q1 A1 Q2 -" && sent.max_tokens >= 1000 && !said.length, "a request that fits without what was thought before: that goes, and no exchange", [has(sent.messages, "SYS", "Q1", "A1", "Q2", "ttt"), sent.max_tokens, said]); }
  const long = [S, u("Q " + "y".repeat(9000))]; ok(fitMessages(long, 100).messages[1].content === long[1].content, "the person's message is never cut");
  const nudged = [S, u("Q1 " + "x".repeat(3000)), a("A1"), u("NOW"), u(EMPTY_NUDGE), { role: "user", content: [{ type: "text", text: "Attached image(s) from tool result:" }] }];
  ok(has(fitMessages(nudged, 600).messages, "Q1", "NOW") === "- NOW", "a note of ours, or a step's pictures, isn't taken for the question");
}
{ // a picture counts by what it's paid as; an emoji isn't halved
  const pic = [S, u("Q1 " + "x".repeat(900)), a("A1"), { role: "user", content: [{ type: "text", text: "NOW" }, { type: "image_url", image_url: { url: "data:image/png;base64," + "A".repeat(500_000) } }] }];
  ok(has(fitMessages(pic, 8000).messages, "Q1", "NOW") === "Q1 NOW", "a picture of half a megabyte pushes out no words");
  ok(headOf("ab😀cd", 3) === "ab" && tailOf("ab😀cd", 3) === "cd" && headOf("ab😀cd", 4) === "ab😀" && tailOf("ab", 0) === "", "an emoji goes whole or not at all");
}
{ // the talk before a model took over: down to its newest part, before this turn's steps are all gone
  const opening = { whole: "OLD " + "o".repeat(9000) + " END", now: "", of: (n) => (n < 20 ? "" : "OLD " + "o".repeat(n - 10) + " END") }; opening.now = opening.whole;
  const m = [S, u(opening.whole + "NOW")], r = fitMessages(m, 3000, opening);
  ok(len(r.messages) <= 3000 && len(r.messages) > 2700 && r.messages[1].content.endsWith(" ENDNOW") && r.messages[1].content.startsWith(opening.now), "as much of it as there's room for", len(r.messages));
  const again = fitMessages(r.messages, 1000, opening); ok(len(again.messages) <= 1000 && again.messages[1].content.endsWith("NOW"), "…and less again, from what was sent");
  ok(fitMessages(again.messages, 60, opening).messages[1].content === "NOW", "…to nothing: the person's words stay");
}
{ // sizes, as providers say them
  const t = (s, r = 0) => { const x = sizesIn(s, r); return `${x.window}/${x.input}`; };
  const got = [
    t("This endpoint's maximum context length is 32768 tokens. However, you requested about 42000 tokens (10000 of text input, 32000 in the output)."),
    t("This model's maximum context length is 8,192 tokens. However, your messages resulted in 9,000 tokens."),
    t("This model's maximum context length is 8192 tokens. However, you requested 12000 tokens (9000 in the messages, 3000 in the completion)."),
    t("prompt is too long: 208310 tokens > 200000 maximum"),
    t("input length and `max_tokens` exceed context limit: 188240 + 21333 > 200000"),
    t("This endpoint's maximum context length is 8192 tokens. However, you requested about 9500 tokens.", 2000),
    t("maximum context length exceeded"), t("max_tokens is too large: this model's maximum output is 16384", 32000),
  ].join(" ");
  ok(got === "32768/10000 8192/9000 8192/9000 200000/208310 200000/188240 8192/7500 undefined/undefined undefined/undefined", "the context and what was sent, in the words of several providers", got);
  ok(tooLong(400, "maximum context length exceeded") && tooLong(413, "") && tooLong(400, "prompt is too long") && !tooLong(400, "max_tokens must be at most 8192"), "of the conversation, or of the reply alone");
}
{ // one turn's requests
  const left = []; forgetLearned();
  const F = (window, name = "n") => fitter({ name, window, opening: () => null, fitted: (x) => x && left.push(1) });
  const body = (q, max = 32000) => JSON.stringify({ messages: [S, u("Q1 " + "x".repeat(q)), a("A1"), u("NOW")], max_tokens: max });
  const go = (f, b) => { const r = f()(); return [r, JSON.parse(r.first(b))]; };
  let [, b] = go(() => F(undefined), body(50_000)); ok(b.max_tokens === 32000 && has(b, "Q1") === "Q1", "a context nobody knows: as it is");
  [, b] = go(() => F(8192), body(3000)); ok(b.max_tokens > 6000 && b.max_tokens < 8192 && has(b, "Q1") === "Q1", "room for all: the reply gets what's left", b.max_tokens);
  [, b] = go(() => F(8192), body(50_000)); ok(b.max_tokens >= LEAST && has(b, "Q1", "NOW") === "- NOW" && left.length === 1, "no room: the oldest left out, and said", [b.max_tokens, left.length]);
  [, b] = go(() => F(8192), body(10, 300)); ok(b.max_tokens === 300, "a shorter reply that was asked for stays so");
  // (smaller than the catalogue says; and the next turn knows)
  const f = F(32768, "small"), r = f(), one = r.first(body(20_000)), two = JSON.parse(r.refused(one, "maximum context length is 4096 tokens. However, your messages resulted in 6700 tokens."));
  ok(has(two, "Q1", "NOW") === "- NOW" && two.max_tokens >= LEAST && two.max_tokens < 4096, "a context smaller than the catalogue says: fitted to what the provider says", two.max_tokens);
  ok(has(JSON.parse(F(32768, "small")().first(body(20_000))), "Q1") === "-" && has(JSON.parse(F(32768, "other")().first(body(20_000))), "Q1") === "Q1", "…from the first request on in the next turn, and in this chat only");
  // (nothing helps)
  const g = F(8192, "none")(); let x = g.first(JSON.stringify({ messages: [S, u("y".repeat(40_000))], tools: [{}], max_tokens: 32000 })), n = 0;
  while (x && n < 10) { n++; const y = g.refused(x, "maximum context length is 8192 tokens, your messages resulted in 11000 tokens"); if (y === null || y === "") break; x = y; }
  ok(n <= 4 && g.small(x, "maximum context length is 8192 tokens") === "This model's context (8,192 tokens) is too small for this chat with its tools.", "the message alone doesn't fit: said after a few tries", [n, g.small(x, "maximum context length is 8192 tokens")]);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
