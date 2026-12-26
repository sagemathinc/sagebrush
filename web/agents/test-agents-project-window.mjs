// ci: web-hosts.1 order=68 runner=bun chrome
// A project's window, from its name in the chat list (page/project-page.ts), in headless Chrome with two hosts: who is in
// it, on which computer, and how each is, drawn in place as that changes; what it gives them and what it doesn't; its notes
// in Memory. The fold is the arrow's alone.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-project-window.mjs
import { rig, until } from "./projects-kit.mjs";

await rig("agents-project-window", async (K) => {
  const { ok, P, H1, H2, seen } = K;
  const relay = K.chat(H1, "Relay tests"), up = K.chat(H2, "Upgrade the kernels"), loose = K.chat(H1, "Try something");
  await K.pair(H1); await K.pair(H2);
  const S = await K.project("Sagebrush"), C = await K.project("CoCalc");
  H1.messages.setAgent(relay, { handle: "relay-tests", tags: [S] }); H2.messages.setAgent(up, { tags: [S] });
  await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]);
  const D = `document.querySelector("dialog.project-page[open]")`, shut = () => seen(`!${D}`), name = (id) => P.ev(`(document.querySelector('${K.sec(id)} .thost-name').click(), true)`);
  /** each agent's line, as it's read out */
  const ROWS = `[...document.querySelectorAll("dialog.project-page[open] .pp-row")].map((b) => b.textContent.replace(/ last active .*/, " last active …"))`, rows = () => P.ev(ROWS), are = (want, ms) => seen(`JSON.stringify([...${ROWS}].sort()) === ${JSON.stringify(JSON.stringify([...want].sort()))}`, ms);

  await name(S);
  ok(await seen(`${D}?.querySelector("h3").textContent === "Sagebrush"`) && await K.has("Sagebrush", ["Relay tests", "Upgrade the kernels"]), "PW-open: a project's name opens its window; its chats stay as they are in the list");
  ok(await are(["Relay tests @relay-tests on lite idle, last active …", "Upgrade the kernels no name yet on big-server idle, last active …"]), "PW-who: its agents: what others call each, its computer, how it is", await rows());
  ok(await P.ev(`(() => { const t = ${D}.innerText; return /can write to each other, also from one computer to another when the two work together/.test(t) && /as its word, never as yours/.test(t) && /on the computer they were written on\\. They aren't copied to the others/.test(t) && /no files, terminals or commands of one computer to agents on another/.test(t); })()`), "PW-says: what it gives them, and what it doesn't", await P.ev(`${D}.innerText`));
  await K.shot("a14-window");
  // (one comes in from elsewhere, one is renamed: in place)
  await P.ev(`(window.__row = ${D}.querySelector(".pp-row"), true)`);
  H1.messages.setAgent(loose, { handle: "tries", tags: [S] }); H1.chats.set(relay, { title: "Relay suites" });
  ok(await are(["Relay suites @relay-tests on lite idle, last active …", "Try something @tries on lite idle, last active …", "Upgrade the kernels no name yet on big-server idle, last active …"]) && await P.ev(`window.__row.isConnected`), "PW-now: it changes while it's open, each line in its place", await rows());
  await P.ev(`(${D}.querySelector(".hp-details").open = true, true)`);
  ok(await seen(`/lite and big-server don't work together now|big-server and lite don't work together now/.test(${D}.innerText)`), "PW-apart: Details: which of its computers don't work together", await P.ev(`${D}.querySelector(".hp-details").innerText`));
  await K.shot("a14-details");

  // ---- to its notes, and a new chat
  await P.ev(`(async () => { ${D}.close(); return true; })()`);
  H1.memory.write({ kind: "fact", description: "The relay's port", body: "It is 8765.", scope: `group:${S}` }, { by: "agent", conversation: relay }); H1.memory.write({ kind: "fact", description: "Of lite alone", body: "Another.", scope: "host" }, { by: "agent", conversation: relay });
  await name(S); await P.until(`!!${D}`);
  await P.ev(`([...${D}.querySelectorAll("button")].find((b) => b.textContent === "Notes").click(), true)`);
  ok(await seen(`/Only what is for project Sagebrush/.test(document.body.innerText) && /The relay's port/.test(document.body.innerText) && !/Of lite alone/.test(document.body.innerText)`), "PW-notes: Notes: Memory, with only this project's", await P.ev(`document.body.innerText.slice(0, 1500)`));
  await K.shot("a14-notes");
  await P.ev(`([...document.querySelectorAll("button")].find((b) => b.textContent === "Show all notes").click(), true)`);
  ok(await seen(`/Of lite alone/.test(document.body.innerText)`), "…and all of them again, with a press");
  await P.ev(`(document.querySelector('[aria-label="Close"]')?.click(), true)`);

  // ---- empty; folded by its arrow; opened from the ⋯ too
  await K.press(`${K.sec(C)} .thread-more`); await K.item("About");
  ok(await seen(`/^No agents yet/.test(${D}?.querySelector(".muted").innerText ?? "")`), "PW-empty: one with nobody in it says how they come there, and its ⋯ opens the window too");
  await P.ev(`(${D}.querySelector('[aria-label="Close"]').click(), true)`); await shut();
  await K.press(`${K.sec(S)} .tcaret`);
  ok(await K.has("Sagebrush", []) && !(await P.ev(`!!${D}`)), "PW-fold: the arrow folds it, and opens nothing");

  // ---- an agent's line is the way to its chat; one that isn't connected says so
  await name(S); await are(["x"], 300);
  await P.ev(`(${D}.querySelector('.pp-row[data-agent="${relay}"]').click(), true)`);
  ok(await shut() && await seen(`document.querySelector('${K.row(relay)}')?.classList.contains("on") || document.title.startsWith("Relay suites")`), "PW-go: a press on an agent shows its chat", await P.ev(`document.title`));
  await K.stop(H2);
  await name(S);
  ok(await seen(`${ROWS}.some((t) => t.startsWith("Upgrade the kernels") && / not connected, last active …$/.test(t))`, 30_000), "PW-away: its computer isn't connected: that is said, and when it was last active", await rows());
  await K.size(390, 800, true); await K.shot("a14-narrow");
  ok(await P.ev(`${D}.scrollWidth <= ${D}.clientWidth + 1`), "PW-narrow: on a phone nothing in it is wider than it");
});
