// refusals of the reasoning setting, or of thoughts sent back: what a conversation of four turns (a tool used in each) does with them
const H = startHost({ dir: join(home, "state"), name: "test host", work, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: (s) => logs.push(s) });
const has = (x) => x.reasoning !== undefined || x.reasoning_content !== undefined || x.reasoning_details !== undefined;
const lastQ = (ms) => ms.findLastIndex((x) => x.role === "user");
const FORMS = {
  "400 message": (f) => [400, { error: { code: 400, message: `Unsupported parameter: ${f}` } }],
  "400 string": (f) => [400, { error: `unknown field ${f}` }],
  "400 raw": (f) => [400, { error: { code: 400, message: "Provider returned error", metadata: { provider_name: "P", raw: `{"message":"Extra inputs are not permitted: ${f}"}` } } }],
  "422 loc": (f, i) => [422, { detail: [{ type: "extra_forbidden", loc: f.includes("effort") || f === "reasoning" ? ["body", f] : ["body", "messages", i, f], msg: "Extra inputs are not permitted" }] }],
  "404 message": (f) => [404, { error: { message: `No endpoints found that support ${f}` } }],
  "400 thinking": (f, i) => [400, { error: { message: `messages.${i}.content.0: ${f === "reasoning" ? "thinking is not supported by this model" : "Invalid `signature` in `thinking` block"}` } }],
};
const KINDS = {
  "earlier thoughts": { no: (b) => { const i = b.messages.slice(0, lastQ(b.messages)).findIndex(has); return i >= 0 && ["reasoning_details", i]; } },
  "all thoughts": { no: (b) => { const i = b.messages.findIndex(has); return i >= 0 && ["reasoning_details", i]; } },
  "the setting": { no: (b) => b.reasoning !== undefined && ["reasoning", 0], keeps: true },
  "the setting, and calls need their thoughts": { no: (b) => b.reasoning !== undefined ? ["reasoning", 0] : b.messages.some((x) => x.role === "assistant" && x.tool_calls && !has(x)) && ["missing", 0], keeps: true },
  "both": { no: (b) => { if (b.reasoning !== undefined) return ["reasoning", 0]; const i = b.messages.findIndex(has); return i >= 0 && ["reasoning_details", i]; } },
};
const by = new Map(); script = (b) => { const t = JSON.stringify(b.messages).match(/case(\d+)x/)?.[1]; return by.get(t)?.(b) ?? { text: "?" }; };
let k = 0; const all = [];
for (const [kind, { no, keeps }] of Object.entries(KINDS)) for (const [form, say] of Object.entries(FORMS)) for (const restart of [false]) all.push((async () => {
  const id = String(++k), m = H.models.add({ provider: "openrouter", model: `a/m${id}`, name: `M${id}`, key: KEY }).id, c = H.chats.create("open", `c${id}`); H.chats.set(c.id, { model: m, effort: "high" }); const L = H.chats.get(c.id), per = []; let n = 0, hit = 0, last;
  by.set(id, (b) => { const x = no(b); if (x) { hit++; if (x[0] === "missing") return { status: 400, error: { error: { message: "an earlier tool call has lost what its provider needs of it" } } }; const [status, error] = say(...x); return { status, error }; } last = b; n++; return b.messages.at(-1).role === "tool" ? { think: `t${n}`, text: `said${n}` } : { think: `t${n}`, text: `look${n}`, call: { name: "ls", args: {} } }; });
  for (let q = 1; q <= 4; q++) { const at = finished(L).length; hit = 0; H.chats.send(c.id, { id: `c${id}-${q}`, text: `case${id}x question${q}` }); await until(() => finished(L).length > at, 20_000); per.push(hit); }
  const done4 = finished(L).every((e) => e.outcome === "completed"), t = JSON.stringify(last?.messages ?? []);
  ok(done4 && [1, 2, 3, 4].every((q) => t.includes(`question${q}`)), `${kind} refused (${form}): four turns are answered, with all that was asked`, [finished(L).map((e) => e.outcome), events(L).findLast((e) => e.type === "turn_error")?.message?.slice(0, 160)]);
  ok(kind.startsWith("the setting") || per.slice(2).every((x) => x <= (kind === 'both' ? 1 : 0)), `${kind} refused (${form}): the thoughts' refusal is learned once, no later turn pays for it (the setting's may be asked again each turn)`, per);
  if (keeps) ok(/"t1"/.test(t) && !has({}) , `${kind} refused (${form}): the thoughts are still sent back`, t.slice(-300));
})());
await Promise.all(all); H.stop(); server.stop(true); await done();
