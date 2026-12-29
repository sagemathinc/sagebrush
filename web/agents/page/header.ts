// The Agents page (web/agents/page.ts): the header's agent status, and its popover.
import { stopLabel, stopTitle } from "../../workspace/agent-chat/composer";
import { ATTACH_COPY } from "../attach";
import { linuxAsked } from "./linux-may";
import { linuxInvitation, linuxWords } from "./by-invitation";
import { connBar, goneHere, inert, otherTabLive } from "./connection";
import { $, esc } from "./dom";
import { firstPlaceholder, headerWaits } from "./first-paint";
import { hooks } from "./hooks";
import { hostsOffered } from "./hosts";
import { chooseLinuxAgent } from "./linux";
import { noAgent } from "./no-agent";
import { sayPlace } from "./say";
import { agentName, current, live } from "./session";
import { LINUX_PROTO, linuxMoves, hostAgents, linuxClaude, linuxFor, linuxOf, pageAgent, pairing, placeholderTo, workspace } from "./state";
import { uiNext } from "./ui-flag";

/** The header's agent line from text only (an agent's and a computer's names are text, never markup). `rest`: words still
 *  to come after the name, whose room is kept, so nothing moves as they do (`late`: hardly to come now, so no gap for
 *  them: holdWidth keeps their room behind it all). */
function whoText(who: HTMLElement, dot: string, name: string, small: string, rest = "", late = false, warning = !dot || dot === "wait") {
  const d = document.createElement("span");
  d.className = `conn ${dot}`;
  const s = document.createElement("small");
  s.textContent = small;
  // (the same words stay as they are: a press under way on them is a click still)
  const to = (...parts: (Node | string)[]) => { const now = document.createElement("span"); now.append(...parts); if (now.innerHTML !== who.innerHTML) who.replaceChildren(...now.childNodes); };
  const choose = name === "Choose an agent"; // (it stands beside the chat's name: index.html)
  who.toggleAttribute("data-choose", choose);
  if (!uiNext() && !choose && (!rest || late)) { to(d, name + " ", s); return; }
  if (small && warning) s.className = "who-status";
  const label = document.createElement("span");
  label.className = choose ? "who-choose" : "who-agent";
  label.textContent = name;
  if (rest && !late) label.append(Object.assign(document.createElement("span"), { className: "who-rest", textContent: rest }));
  if (!choose) label.append(" ");
  to(d, label, s);
}
/** The header's line is as wide once its host has said the thinking level as while it hadn't, whichever it is, so the
 *  buttons beside it stay: as wide as with the longest. `whose`: the host and agent; `rest`: as above. */
const LONGEST = "medium";
let held: { whose: string; model: string; width: number } | null = null, heldFor = "";
function holdWidth(who: HTMLElement, whose: string, model: string, rest: string) {
  const now = JSON.stringify([whose, rest, who.textContent, innerWidth]);
  if (now === heldFor) return;
  if (held && (held.whose !== whose || (held.model && model && held.model !== model))) held = null;
  who.style.width = "";
  if (!held && !rest) { heldFor = now; return; }
  if (rest) {
    const room = who.querySelector(".who-rest") ?? who.appendChild(Object.assign(document.createElement("span"), { className: "who-rest" })), was = room.textContent;
    room.textContent = rest.replace(/[^ ]*$/, LONGEST);
    const width = Math.max(who.getBoundingClientRect().width, held?.width ?? 0);
    if (was) room.textContent = was; else room.remove();
    if (!width) return; // (not shown yet)
    held = { whose, model: model || held?.model || "", width };
  }
  if (held && who.scrollWidth < held.width) who.style.width = `${held.width}px`;
  heldFor = now;
}

/** Where the chats are kept, for the status's popover. */
function keptWhere() {
  return "Chats are kept in this browser only.";
}

/** Whether chat `id` goes to Claude or Codex in this tab: not one on a host, an open model's, or a connected agent's. */
const inTab = (id: string) => linuxFor(id) && !hostAgents?.has(id) && !hostAgents?.opening(id) && !pageAgent?.has(id) && !live();

/** The chat's end can be scrolled clear of the line that lies over it: as much room under it as the line is high. */
let offHigh = 0, offSeen: ResizeObserver | null = null;
function roomOff() {
  const p = $("#host-off"), h = p.offsetHeight;
  if (h !== offHigh) p.closest("main")!.style.setProperty("--off", `${offHigh = h}px`);
  // (its words wrap otherwise as the chat gets wider or narrower)
  if (!offSeen && typeof ResizeObserver !== "undefined") (offSeen = new ResizeObserver(() => requestAnimationFrame(roomOff))).observe(p);
}

export function renderHeader() {
  const who = $("#who");
  // (the prototype: the header's status is where this chat's agent is chosen; the other ways to connect are in its
  //  chooser, so the page's own Connect, "Use your own Claude" and the composer's not-connected row aren't shown (B4),
  //  but as it says that the agent can't be used now (after a sign-out that failed, say))
  if (LINUX_PROTO) {
    $("#howto").hidden = true; $("#connect").hidden = true;
    if (!goneHere(current())) $("#send-hint").hidden = true;
    linuxClaude?.showChat(inTab(current().id) ? current().id : null);
  }
  // (the next UI: no classic "Use your own Claude" or "Connect Claude" in the header (the prototype's B4); Connect is the
  //  status's popover's, below, or the chooser's "on your computer")
  if (uiNext()) { $("#howto").hidden = true; $("#help").hidden = true; $("#connect").hidden = true; }
  // (a chat on one of the person's hosts: its agent there, and how the host is reached)
  const on = hostAgents?.label(current().id);
  sayPlace(on ? current().id : "", on?.state ?? "", on?.host ?? "");
  // (its host is offline: said above the message box as long as it is, not only as something is sent)
  { const p = $("#host-off"), words = on?.away ? `Not connected: ${on.away}.` : ""; if (p.textContent !== words) { p.textContent = words; p.hidden = !words; roomOff(); } }
  if (on) who.title = `${on.agent}${on.lacks ? ` · ${on.lacks}` : on.model ? ` · ${on.model}` : ""} on ${on.host}${on.state === "on" ? "" : on.state === "wait" ? ": connecting…" : ": not connected"}`;
  // (as the page starts: nothing said of an agent until it's known, page/first-paint.ts)
  const waits = headerWaits(!!on || !!live() || otherTabLive || !!linuxOf(current().id) || !!pageAgent?.label(current().id), connBar?.kind === "restoring");
  if (!waits && !on) { who.title = ""; who.style.width = ""; held = null; heldFor = ""; }
  if (waits) {
    // (as it is)
  } else if (on) {
    // (connecting: its dot says so, and its tooltip; the words that would go again in a moment push nothing aside)
    // (one that can't answer yet has no green dot, though its host is there)
    const warning = on.state !== "on" && on.words !== "connecting…";
    whoText(who, on.lacks && on.state === "on" ? "" : on.state, (on.lacks ? [on.agent, on.lacks] : [on.agent, on.model, on.effort]).filter(Boolean).join(" · "), warning ? `on ${on.host}: ${on.words}` : `on ${on.host}`, on.lacks ? "" : on.rest, on.late, warning);
    if (!uiNext()) holdWidth(who, `${on.host}\n${on.agent}`, on.lacks || on.model, on.lacks ? "" : on.rest);
  } else if (live()) {
    whoText(who, "on", agentName(), "on your computer");
  } else if (pairing && pairing.state === "paired") {
    whoText(who, "wait", agentName(), "waiting: allow it in the dialog");
  } else if (otherTabLive) {
    whoText(who, "", "Claude", "in another tab");
  } else if (goneHere(current())) {
    whoText(who, linuxAsked() && !linuxMoves() ? "wait" : "", goneHere(current())!, linuxMoves() ? "in another tab" : linuxAsked() ? "in your browser" : "can't be used here now");
  } else if (noAgent(current())) {
    whoText(who, "", "Choose an agent", "");
  } else if (inert(current())) {
    whoText(who, "", "Claude", "not connected");
  } else if (linuxOf(current().id)) {
    whoText(who, "on", linuxOf(current().id)!.short === "Codex" ? "Codex" : "Claude", "in your browser");
  } else if (linuxFor(current().id)) {
    whoText(who, "", "Choose an agent", "");
  } else {
    whoText(who, "demo", "Claude", "scripted demo");
  }
  // (a chat on a host: which one, also where the header has no room for it, as beside an open file)
  const words = waits ? firstPlaceholder() : noAgent(current()) ? "Write a message…" : `Message ${agentName()}${on ? ` on ${on.host}${on.state === "on" ? "" : on.state === "wait" ? " (connecting)" : " (not connected)"}` : ""}…`;
  for (const el of document.querySelectorAll<HTMLElement>("#editor [data-placeholder]")) el.dataset.placeholder = words;
  placeholderTo?.(words);
  $("#attach-hint").textContent = ATTACH_COPY.help + (live() && pairing?.hello?.features?.includes("workspace.image") ? " " + ATTACH_COPY.sees(agentName()) : "");
  $("#attach-add").title = uiNext() ? "Attach files, and what the agent may use" : $("#attach-hint").textContent!;
  $("#connect").textContent = live() ? "Connected" : "Connect Claude";
  // (the next UI: "Stop", the agent in its tooltip; the classic page: "Stop <agent>")
  if (uiNext()) { $("#stop").textContent = "Stop"; $("#stop").title = stopTitle(agentName()); }
  else $("#stop").textContent = stopLabel(agentName());
  $("#connect").toggleAttribute("disabled", live());
  $("#who-info").innerHTML = waits
    ? keptWhere()
    : live()
    ? `Connected to ${esc(agentName())} on your computer (your own login). Its files are in this browser's workspace; chats are kept in this browser.`
    : connBar?.kind === "restoring"
    ? "Reconnecting to Claude on your computer…"
    : pairing && pairing.state === "paired"
    ? `${esc(agentName())} is waiting for you to allow it in the dialog. ${keptWhere()}`
    : goneHere(current())
    ? `${esc(goneHere(current())!)} in your browser ${linuxMoves() ? "runs in Linux, which is open in another tab of this browser" : "can't be used here now"}, so nothing is sent. ${keptWhere()}`
    : noAgent(current())
    ? `Nobody answers in this chat yet. ${keptWhere()}`
    : inert(current())
    ? `Claude isn't connected to this page. ${keptWhere()}`
    : uiNext() && hostsOffered()
    ? `This chat is a <b>scripted</b> demo. ${hostAgents?.ours().length ? "Start a chat on your host to use your own Claude Code or Codex." : "Connect a computer to use your own Claude Code or Codex."} ${keptWhere()}`
    : `Preview: the chat is driven by a <b>scripted</b> stand-in for Claude until you connect your own ("Use your own Claude"). ${keptWhere()}`;
  // (an empty chat has these words itself, page/no-agent.ts)
  if (!waits && (goneHere(current()) || (noAgent(current()) && current().entries.length)) && linuxInvitation()) $("#who-info").append(linuxWords("p"));
  // (the next UI: the header's Connect, in the popover; the page's own Connect dialog, as the button opened it)
  //  (a way to a host, where the page offers one, is hosts.ts's, put first)
  if (uiNext() && !live()) {
    const p = Object.assign(document.createElement("p"), { className: "who-connect" });
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Connect sagebrush-agent…", title: "For an agent you run in a terminal on this device" });
    b.onclick = () => { $("#who-info").hidden = true; $("#who").setAttribute("aria-expanded", "false"); $("#who").focus(); $("#connect").click(); };
    if (workspace) p.append(b);
    $("#who-info").append(p);
  }
  for (const f of hooks.headerRender) f(current());
}

// (the status's popover, in place of the banner the page had (#1808: a banner in this mode only pushed everything down
//  on switching from Files): the status opens it, and a click elsewhere, Escape or the status again closes it)
export function mountWhoPopover() {
  const who = $("#who"), info = $("#who-info");
  // (what it's called: the chat's name whole, however little of it the header has room for, and what it runs on)
  const call = () => {
    const words = who.cloneNode(true) as HTMLElement, chat = who.dataset.chat;
    for (const x of words.querySelectorAll(".who-rest")) x.remove();
    const on = words.textContent!.replace(/\s+/g, " ").trim();
    if (chat) who.setAttribute("aria-label", on ? `${chat}, ${on}` : chat); else who.removeAttribute("aria-label");
  };
  new MutationObserver(call).observe(who, { childList: true, characterData: true, subtree: true, attributeFilter: ["data-chat"] });
  call();
  // (under the status, as far left as it fits: kept inside the top bar, so a phone's narrow window never scrolls sideways;
  //  placed again on a resize while it is open)
  const place = () => {
    const room = who.parentElement!.clientWidth;
    info.style.left = `${Math.max(8, Math.min(who.offsetLeft, room - info.offsetWidth - 8))}px`;
  };
  const show = (on: boolean) => {
    info.hidden = !on;
    who.setAttribute("aria-expanded", String(on));
    if (on) place();
  };
  // (the prototype: the status is the chat's agent chooser, the one place an agent is chosen or connected (B4); where
  //  the chooser can't be had (its agents' code didn't load), this popover, so the status always opens something)
  who.addEventListener("click", () => {
    if (hostAgents?.label(current().id)) { show(false); hostAgents.settings(current().id); return; }
    if (LINUX_PROTO) { const was = info.hidden; show(false); void chooseLinuxAgent().then((chose) => { if (!chose && was) show(true); }); return; }
    show(info.hidden);
  });
  addEventListener("resize", () => { if (!info.hidden) place(); });
  addEventListener("pointerdown", (e) => { if (!info.hidden && !who.contains(e.target as Node) && !info.contains(e.target as Node)) show(false); }, true);
  // (first, and taken: Escape that closes it doesn't also stop a running turn or leave full screen)
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !info.hidden) { e.preventDefault(); show(false); who.focus(); } }, true);
}
