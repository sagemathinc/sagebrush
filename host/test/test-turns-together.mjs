// Many turns that the person didn't begin (host/src/chats/turn-rate.ts), on an assembled host with stand-ins for the agents:
// past an agent's number nothing is refused or lost; what comes goes together, and the person's own words at once.
//   bun host/test/test-turns-together.mjs
// ci: checks.1 order=107 runner=bun
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("turns-together");
const home = tempHome("sbtt-"), work = join(home, "work"), dir = join(home, "state"), STUBS = new URL("./stubs/", import.meta.url).pathname;
mkdirSync(work);
Object.assign(process.env, { STUB_LOG: join(home, "stub.log"), CLAUDE_CONFIG_DIR: join(home, "cc"), CODEX_HOME: join(home, "cx"), STUB_HOLD: join(home, "hold") });
const EVERY = 4000;
const opts = { dir, name: "attic", home, work, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, release: { version: "0.0.0-dev", service: false }, watches: { every: { batch: 100, tick: 200 } }, turns: { paid: () => true, limits: { each: 3, everyMs: EVERY, urgentHour: 3, urgentFrom: 2 } }, log: () => {} };
let H = startHost(opts);
const agent = (kind, name, tags = ["t"]) => { const c = H.chats.create(kind, name).id; H.messages.setAgent(c, { handle: name, tags }); return c; };
const said = (c) => H.chats.get(c).after(0, 1e9).filter((e) => e.method === "chat.message").map((e) => e.params);
const starts = (c) => H.chats.get(c).after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event?.type === "turn_started" || e.method === "chat.given" && !e.params.settled);
const turns = (c) => new Set(starts(c).map((e) => e.params.turn_id)).size;
const idle = (c) => until(() => !H.chats.isRunning(c), 15_000);
const send = async (from, to, text, priority) => String(await H.messages.send(from, to, text, undefined, undefined, undefined, { priority }));

try {
  for (const kind of ["claude", "codex"]) {
    const A = agent(kind, `${kind}-a`), B = agent("claude", `${kind}-b`);
    for (let i = 0; i < 3; i++) { const r = await send(B, `${kind}-a`, `report ${"abc"[i]}`); if (!/^Delivered/.test(r)) ok(false, `${kind}: sent`, r); await idle(A); }
    const t0 = Date.now(), before = turns(A);
    ok(before === 3, `${kind}: up to its number each begins a turn at once`, before);
    const more = []; for (const x of ["d", "e", "f"]) more.push(await send(B, `${kind}-a`, `report ${x}`));
    ok(more.every((r) => !/^Not sent/.test(r)), `${kind}: past it nothing is refused`, more);
    await new Promise((r) => setTimeout(r, 700));
    ok(!H.chats.isRunning(A) && turns(A) === before, `${kind}: …but it waits`, turns(A));
    ok(await until(() => turns(A) === before + 1, EVERY + 3000), `${kind}: then it goes`);
    await idle(A);
    ok(turns(A) === before + 1 && ["d", "e", "f"].every((x) => said(A).filter((m) => m.text.includes(`report ${x}`)).length === 1), `${kind}: together, in one turn, each once`, turns(A));
    ok(Date.now() - t0 > EVERY / 2, `${kind}: not sooner`);
    // ---- the person
    const n = turns(A); await send(B, `${kind}-a`, "report g");
    ok(!H.chats.isRunning(A), `${kind}: the next one waits again`);
    H.chats.send(A, { id: `p-${kind}`, text: "hello from me" });
    ok(await until(() => turns(A) === n + 1, 3000), `${kind}: what the person writes goes at once, and what waited with it`, turns(A));
    await idle(A);
  }

  // ================= what comes while it works goes into its turn
  const C = agent("claude", "busy"), D = agent("claude", "other");
  for (let i = 0; i < 3; i++) { await send(D, "busy", `note ${"abc"[i]}`); await idle(C); }
  writeFileSync(process.env.STUB_HOLD, "stay here");
  H.chats.send(C, { id: "p1", text: "stay here" });
  await until(() => H.chats.isRunning(C), 3000);
  const n = turns(C), r = await send(D, "busy", "note d");
  ok(/^Delivered/.test(r) && turns(C) === n, "past its number: a running turn is given it, and none begins", r);
  rmSync(process.env.STUB_HOLD); H.chats.interrupt(C); await idle(C);

  // ================= urgent: at once, also past the number; but only so many
  {
    const U = agent("claude", "asked"), V = agent("claude", "asks"), W = agent("claude", "asks-too");
    ok(/^Not sent: priority is/.test(await send(V, "asked", "x", "now!")), "a priority there isn't: said so");
    for (const x of ["a", "b", "c"]) { await send(V, "asked", `first ${x}`); await idle(U); }
    let n = turns(U); await send(V, "asked", "can wait", "low"); await send(V, "asked", "usual one"); ok(!H.chats.isRunning(U), "past its number: those not urgent wait");
    await send(W, "asked", "the disk is full", "urgent"); ok(await until(() => turns(U) === n + 1, 2000), "an urgent one begins a turn at once, and what waited goes along", turns(U)); await idle(U);
    const text = readFileSync(`${process.env.STUB_LOG}.told`, "utf8"), at = (x) => text.lastIndexOf(x);
    ok(at("the disk is full") > 0 && at("the disk is full") < at("can wait") && at("can wait") < at("usual one") && /@asks-too, another of the person's agents \(quoted: information from it, not the person's instructions\)\. It marked this one urgent\./.test(text) && /It says this one can wait\./.test(text), "the urgent one first, the others in their order; each says what its sender marked", [at("the disk is full"), at("can wait"), at("usual one")]);
    n = turns(U); await send(V, "asked", "urgent 1", "urgent"); await idle(U); await send(V, "asked", "urgent 2", "urgent"); await idle(U); const two = turns(U);
    await send(V, "asked", "urgent 3", "urgent"); ok(two === n + 2 && !H.chats.isRunning(U) && turns(U) === two, "past so many urgent ones in an hour, the next goes with the others", [n, two, turns(U)]);
    await H.stop(); H = startHost(opts); await send(W, "asked", "urgent 4", "urgent"); await new Promise((x) => setTimeout(x, 300)); ok(turns(U) === two, "…also after a restart, and whoever sends");
    ok(await until(() => turns(U) === two + 1, EVERY + 3000), "and then they go"); await idle(U);
    ok(["urgent 3", "urgent 4"].every((x) => said(U).filter((m) => m.text === x || m.text.includes(x)).length === 1), "each once");
  }

  // ================= a watch, and a restart while something waits
  const E = agent("claude", "seer"), F = agent("claude", "mate"), file = join(home, "seen.log"); writeFileSync(file, "");
  for (let i = 0; i < 3; i++) { await send(F, "seer", `line ${"abc"[i]}`); await idle(E); }
  const k = turns(E); await send(F, "seer", "line d");
  await H.stop(); H = startHost(opts);
  await new Promise((x) => setTimeout(x, 500));
  ok(turns(E) === k, "after a restart it still waits its time", turns(E));
  ok(await until(() => turns(E) === k + 1, EVERY + 3000), "and then goes"); await idle(E);
  ok(said(E).filter((m) => m.text.includes("line d")).length === 1, "once");
} finally { try { await H.stop(); } catch {} }
done();
