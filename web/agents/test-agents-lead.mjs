// ci: web-hosts.1 order=72 runner=bun chrome
// The page with the coordinator in front (page/lead.ts, lead/model.ts), on two computers: off it's today's page; on, a project is its
// coordinator's chat, its agents are behind one button, and somebody is chosen where there is nobody; the address, Back, and a phone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-lead.mjs
import { rig, until } from "./projects-kit.mjs";

await rig("agents-lead", async (K) => {
  const { ok, P, H1, H2, seen, origin } = K, js = JSON.stringify;
  const lead = K.chat(H1, "Plans the tables"), a = K.chat(H1, "Reads the gauges"), b = K.chat(H2, "Draws the charts"), loose = K.chat(H1, "A question");
  for (const [H, id] of [[H1, lead], [H1, a], [H2, b], [H1, loose]]) { H.chats.send(id, { id: `m-${id}`, text: "Hello" }); await until(() => H.chats.list().find((x) => x.id === id)?.running !== true); }
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Tide tables");
  for (const [H, id, handle] of [[H1, lead, "planner"], [H1, a, "gauges"], [H2, b, "charts"]]) H.messages.setAgent(id, { handle, tags: [S] });
    const text = (sel) => P.ev(`document.querySelector(${js(sel)})?.innerText ?? ""`), has = (sel, re) => seen(`${re}.test(document.querySelector(${js(sel)})?.innerText ?? "")`);
  const press = (sel, word) => P.ev(`(() => { const b = [...document.querySelectorAll(${js(`${sel} button`)})].find((x) => x.checkVisibility() && x.textContent.trim().startsWith(${js(word)})); b?.click(); return !!b; })()`);
  const open = (q) => P.navigate(`${origin}/agents/?speed=20&n=${Math.random()}${q}`), chatIs = (id) => seen(`new URLSearchParams(location.search).get("chat") === ${js(id)}`);

  await open("");
  ok(await seen(`!!document.querySelector("#threads .thost")`) && await P.ev(`!document.body.classList.contains("lead") && !document.querySelector("#lead-top, #lead-page, #lead-projects")`), "LD-off: without the switch nothing of it is on the page");

  // ---- nobody coordinates it: one is chosen
  await open("&lead=on");
  ok(await has("#lead-page", "/Who coordinates Tide tables\\?/") && await has("#lead-page", "/@planner[\\s\\S]*Choose/"), "LD-choose: a project with nobody: who should", await text("#lead-page"));
  await K.shot("lead-choose");
  await press("#lead-page .lead-set", "@planner");
  ok(await until(() => [H1, H2].every((H) => K.names(H).find((p) => p.id === S)?.coordinator?.chat === lead)), "LD-chosen: both computers have it, signed by this browser", K.names(H1));
  ok(await chatIs(lead) && await has("#lead-top", "/Tide tables[\\s\\S]*2 finished/"), "…and its chat is there, with its two agents behind one button", await text("#lead-top"));
  await K.shot("lead-coordinator");

  // ---- its agents
  await P.ev(`(document.querySelector("#lead-top .lead-agents").click(), true)`);
  ok(await has("#lead-page", "/2 agents[\\s\\S]*gauges[\\s\\S]*charts|2 agents[\\s\\S]*charts[\\s\\S]*gauges/") && !/planner|A question/.test(await text("#lead-page .lead-list")), "LD-agents: its agents on both computers, not the coordinator, nor one of no project", await text("#lead-page"));
  ok(await P.ev(`new URLSearchParams(location.search).get("agents")`) === S, "…at an address of its own", await P.ev("location.search"));
  await press("#lead-page .lead-list", "charts");
  ok(await chatIs(b) && await has("#lead-top", "/‹ Agents[\\s\\S]*charts/"), "LD-agent: one of them: its chat", await text("#lead-top"));
  await P.ev("(history.back(), true)");
  ok(await seen(`document.body.classList.contains("lead-on") && document.querySelector("#lead-page").checkVisibility()`), "LD-back: Back: the list again");
  await P.ev("(history.back(), true)");
  ok(await chatIs(lead) && await seen(`!document.body.classList.contains("lead-on")`), "…and the coordinator again", await P.ev("location.search"));

  // ---- the page opened again, and one in no project
  await open("");
  ok(await chatIs(lead), "LD-start: an address that names nothing opens the coordinator; the switch is remembered", await P.ev("location.search"));
  await press("#lead-projects", "Not in a project");
  ok(await has("#lead-page .lead-list", "/A question/") && !/gauges/.test(await text("#lead-page .lead-list")), "LD-none: the agents in no project", await text("#lead-page"));
  await press("nav.side", "Files");
  ok(await seen(`document.body.classList.contains("file-main") && document.querySelector("#side-files").checkVisibility()`), "LD-files: Files: the files' own page", await P.ev("location.search"));

  // ---- a phone
  for (const w of [390, 320]) {
    await K.size(w, 700, true); await press("#lead-projects", "Tide tables"); await chatIs(lead);
    const out = `[...document.querySelectorAll("#lead-top *, #lead-page *, .composer")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 1).length`;
    ok(await seen(`document.querySelector("#lead-top").checkVisibility() && ${out} === 0`), `LD-phone-${w}: the coordinator, nothing past the edge`); await K.shot(`lead-phone-${w}`);
    await P.ev(`(document.querySelector("#lead-top .lead-agents").click(), true)`);
    ok(await seen(`document.querySelector("#lead-page").checkVisibility() && ${out} === 0`), "…and its agents"); await K.shot(`lead-phone-agents-${w}`);
  }

  // ---- a new agent: it coordinates once its first message is there, also after one that failed and a reload
  await K.size(1280, 800);
  const N = await K.project("Shelf scans"), named = () => K.names(H1).find((p) => p.id === N)?.coordinator?.chat, write = async (t) => { await P.until(`!!document.querySelector("#editor .mb-block, #editor textarea")`); await P.ev(`(() => { const e = document.querySelector("#editor"); (e.querySelector("textarea") ?? (e.querySelector(".mb-block").click(), e.querySelector("textarea"))).focus(); return true; })()`); await P.send("Input.insertText", { text: t }); await P.ev(`(document.querySelector("#send").click(), true)`); };
  await has("#lead-projects", "/Shelf scans/"); await press("#lead-projects", "Shelf scans");
  ok(await has("#lead-page", "/Who coordinates Shelf scans\\?/"), "LD-new: a project nobody is in", await text("#lead-page"));
  await press("#lead-page", "A new agent"); ok(await has("#lead-page .lead-where", "/On big-server[\\s\\S]*On lite/"), "…on which computer is asked, as there are two", await text("#lead-page")); await press("#lead-page .lead-where", "On lite");
  ok(await seen(`!!document.querySelector("#editor")?.checkVisibility() && !document.body.classList.contains("lead-on")`) && !named(), "…its empty chat; it isn't chosen before it has read a word", K.names(H1));
  const real = H1.chats.create.bind(H1.chats); let tries = 0;
  H1.chats.create = () => { tries++; throw new Error("no room"); };
  await write("Read the shelves"); await until(() => tries > 0);
  ok(await seen(`/Read the shelves/.test(document.querySelector("#editor").innerText + [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join())`) && !named(), "LD-new-failed: its first message wasn't sent: the words are back, nobody is chosen");
  H1.chats.create = real;
  const at = await P.ev("location.href"); await P.navigate("about:blank"); await P.navigate(at);
  await seen(`/Read the shelves/.test(document.querySelector("#editor")?.innerText + [...document.querySelectorAll("#editor textarea")].map((t) => t.value).join())`); await P.ev(`(document.querySelector("#send").click(), true)`);
  ok(await until(() => named()), "LD-new-again: sent after a reload: it coordinates the project", [K.names(H1), await P.ev("location.search"), await P.ev(`localStorage.getItem("sb-lead-wanted")`)]);
  const fresh = named(); ok(!!fresh && H1.chats.list().some((c) => c.id === fresh) && await chatIs(fresh) && await has("#lead-top", "/Shelf scans/") && await seen(`localStorage.getItem("sb-lead-wanted") === null`), "…that very agent, and its chat is there", [fresh, await text("#lead-top")]);

  // ---- …and the page reloaded just as its first message is gone
  const M = await K.project("Orchard"); await has("#lead-projects", "/Orchard/"); await press("#lead-projects", "Orchard"); await has("#lead-page", "/Who coordinates Orchard\\?/"); await press("#lead-page", "A new agent"); ok(await has("#lead-page .lead-where", "/On big-server[\\s\\S]*On lite/"), "…on which computer is asked, as there are two", await text("#lead-page")); await press("#lead-page .lead-where", "On lite"); await seen(`!document.body.classList.contains("lead-on")`);
  const had = new Set(H1.chats.list().map((c) => c.id)); await write("Count the trees"); await until(() => H1.chats.list().some((c) => !had.has(c.id) && c.last)); await open("");
  ok(await until(() => K.names(H1).find((p) => p.id === M)?.coordinator), "LD-new-gone: a reload right after its message: still chosen", [K.names(H1), await P.ev(`localStorage.getItem("sb-lead-wanted")`)]);

  // ---- a computer that goes: never said to have finished
  await K.size(1280, 800); await press("#lead-projects", "Tide tables"); await K.stop(H2);
  ok(await has("#lead-top", "/1 not connected/"), "LD-away: one whose computer is gone isn't counted as finished", await text("#lead-top"));
  await open("&lead=off");
  ok(await seen(`!!document.querySelector("#threads .thost") && !document.body.classList.contains("lead")`), "LD-off-again: switched off: today's page");
});
