// a provider with a small context that needs the thoughts of its tool calls back; before: refusals of the reasoning setting, or of thoughts sent back: what a conversation of four turns (a tool used in each) does with them
const H = startHost({ dir: join(home, "state"), name: "test host", work, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, openModels: { openRouterBase: OR }, log: (s) => logs.push(s) });
const has = (x) => x.reasoning !== undefined || x.reasoning_content !== undefined || x.reasoning_details !== undefined;
const lastQ = (ms) => ms.findLastIndex((x) => x.role === "user");

let k = 0; const by = new Map(), all = []; script = (b) => by.get(JSON.stringify(b.messages).match(/case(\d+)x/)?.[1])?.(b) ?? { text: "?" };
const need = { "needs the thoughts of every tool call": (ms) => ms.some((x) => x.role === "assistant" && x.tool_calls && !has(x)), "needs nothing": () => false };
for (const [what, lacks] of Object.entries(need)) for (const room of [6000, 9000, 14000]) for (const said of [200, 1500]) all.push((async () => {
  const id = String(++k), m = H.models.add({ provider: "openrouter", model: `a/m${id}`, name: `M${id}`, key: KEY }).id, c = H.chats.create("open", `c${id}`); H.chats.set(c.id, { model: m, effort: "high" }); const L = H.chats.get(c.id); let n = 0, tries = 0;
  const size = (b) => JSON.stringify(b.messages.filter((x) => x.role !== "system")).length;
  by.set(id, (b) => { tries++; if (lacks(b.messages)) return { status: 400, error: { error: { message: "The `reasoning_content` in the thinking mode must be passed back to the API." } } }; if (size(b) > room) return { status: 400, error: { error: { message: `This model's maximum context length is ${Math.floor(room / 4)} tokens. However, your messages resulted in ${Math.floor(size(b) / 4)} tokens.` } } }; n++; return b.messages.at(-1).role === "tool" ? { think: `t${n}` + "z".repeat(said), text: `said${n} ` + "w".repeat(300) } : { think: `t${n}` + "z".repeat(said), text: `look${n}`, call: { name: "ls", args: {} } }; });
  for (let q = 1; q <= 8; q++) { const at = finished(L).length; H.chats.send(c.id, { id: `c${id}-${q}`, text: `case${id}x question${q}` }); await until(() => finished(L).length > at, 20_000); }
  const out = finished(L).map((e) => e.outcome); ok(out.every((x) => x === "completed"), `a context of ${room} characters, thoughts of ${said}, a provider that ${what}: eight turns are answered`, [out.map((x) => x[0]).join(""), tries, events(L).findLast((e) => e.type === "turn_error")?.message?.slice(0, 150)]);
})());
await Promise.all(all); H.stop(); server.stop(true); await done();
