// The Agents page's first paint (the next UI), before its bundle has arrived: a classic script, put inside index.html by
// web/build.ts (its hash in the page's policy, web/csp.ts). It lays the page out as this browser has it (the side panel's
// width, what's folded, Home, a chat or the board) and draws the page as it was last shown, from the small record
// page/first-paint.ts keeps in localStorage; then that module takes over, and nothing moves. Without a record, or at
// another chat than its own: grey bars, never words that may be wrong.
// The record is data that any script of this site could have written: read with its length, depth and count bounded, it
// becomes text nodes in a few kinds of elements with classes from a list, and sizes that are numbers. Never markup, an
// address, a style or a handler. A chat that's no longer in this browser's list of chats isn't drawn. What's of the
// person's hosts is never in it, only how many rows they had: whose they are isn't known yet (page/host-live.ts).
// What the person does meanwhile is kept for the page: the words typed in the message box, the chat or button clicked.
(() => {
  // (a browser that lets the site keep nothing throws at the very name: the page's modules get one that lasts as long as
  //  the page, and says so: `onlyHere`)
  for (const name of ["localStorage", "sessionStorage"]) {
    try { void window[name].length; } catch {
      const m = new Map(), s = { getItem: (k) => m.get(String(k)) ?? null, setItem: (k, v) => void m.set(String(k), String(v)), removeItem: (k) => void m.delete(String(k)), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, onlyHere: true };
      try { Object.defineProperty(window, name, { value: s, configurable: true }); } catch {}
    }
  }
  const KEY = "sb-first-paint-v1", MAX = 120_000, q = new URLSearchParams(location.search), root = document.body, cl = root.classList;
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const json = (k) => { try { const s = get(k), v = s && s.length <= 4e6 ? JSON.parse(s) : null; return v && typeof v === "object" ? v : null; } catch { return null; } };
  const num = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : null), pos = (k) => { const v = Number(get(k)); return Number.isFinite(v) && v > 0 ? v : null; };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), $ = (s) => document.querySelector(s);
  // (the new page, or the old one: chats-early.js, put into the page before this one, has decided it as page/ui-flag.ts does)
  const raw = get(KEY), next = window.__sbNext === true;
  const F = (window.__sbFirst = { next, list: false, log: false, head: false, hosts: [], asks: null, words: new Map(), from: new Map(), chat: "", asked: null, news: false, send: null, over: false, done: false, draw() {}, rows: () => [] });

  // The new notebook's temporary field, whether made here or in page/early-words.ts. Plain Enter and Tab
  // indent as in a code cell. Don't replace a selection with spaces or let Tab move the next words elsewhere.
  F.notebookKeys = (box) => {
    for (const t of ["compositionstart", "compositionend"]) box.addEventListener(t, () => { box.dataset.composing = t === "compositionstart" ? "1" : ""; });
    box.onkeydown = (e) => {
      if (box.dataset.composing || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || !(e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) return;
      e.preventDefault();
      const v = box.value, p = box.selectionStart;
      if (e.key === "Tab" && (e.shiftKey || p !== box.selectionEnd)) return;
      const line = v.slice(v.lastIndexOf("\n", p - 1) + 1, p);
      let indent = /^[ \t]*/.exec(line)[0];
      if (/:\s*(#.*)?$/.test(line)) indent += "    ";
      else if (/^\s*(return|pass|break|continue|raise)\b/.test(line) && !v.slice(box.selectionEnd).split("\n", 1)[0]) indent = indent.slice(0, -4);
      const insert = e.key === "Tab" ? "    " : "\n" + indent;
      if (!document.execCommand?.("insertText", false, insert)) box.setRangeText(insert, p, box.selectionEnd, "end");
    };
  };

  // ---- a script that didn't come, or broke before it took over: said, with a way on (gone again if the page starts all
  //      the same)
  const ours = (s) => /\/agents(-[0-9a-f]+)?\.js(\?|:|$)/m.test(String(s || "").split("\n").slice(0, 5).join("\n"));
  addEventListener("error", (e) => { const t = e.target; if (!F.done && (t && t.tagName === "SCRIPT" ? ours(t.src) : ours(e.filename) || ours(e.error && e.error.stack))) failed(); }, true);
  // (one that breaks after its first wait is told of this way; so is what it means to go on without: said only if the page
  //  still isn't there a moment later)
  addEventListener("unhandledrejection", (e) => { if (!F.done && ours(e.reason && e.reason.stack)) setTimeout(() => { if (!F.done) failed(); }, 3000); });
  function failed() {
    const n = $("#first-note"), b = document.createElement("button");
    if (!n || n.querySelector("button")) return;
    b.type = "button"; b.textContent = "Reload"; b.onclick = again;
    n.textContent = "This page didn't load. "; n.append(b); n.classList.add("failed"); n.setAttribute("role", "alert");
  }
  // (the script asked for past the browser's cache first: were its absence kept there, a reload alone would find that again)
  function again() {
    const s = document.querySelector('script[src^="/agents/agents"]'), go = () => location.reload();
    setTimeout(go, 8000);
    fetch(s.src, { cache: "reload" }).then(go, go);
  }
  if (!next) { F.draw = () => {}; return; }
  // (light or dark, the site's one setting: ../workspace/theme.ts)
  document.documentElement.classList.add("themed");
  if (/^(light|dark)$/.test(get("sagebrush-theme"))) document.documentElement.dataset.theme = get("sagebrush-theme");

  // ---- the layout, from the same places the page reads it
  const S = (() => { try { const v = raw && raw.length <= MAX ? JSON.parse(raw) : null; return v && typeof v === "object" && v.v === 1 ? v : {}; } catch { return {}; } })();
  const index = json("sagebrush-agents-index-v1"), titles = new Map((Array.isArray(index?.threads) ? index.threads : []).filter((t) => t && typeof t.id === "string").map((t) => [t.id, String(t.title ?? "")]));
  const asked = q.get("chat"), home = q.has("home") || !(q.has("chat") || q.has("new") || q.has("pair"));
  // (the chat the page will show: the one asked for, else the one shown last)
  const chat = home || q.has("new") || q.has("pair") ? "" : asked && titles.has(asked) ? asked : asked ? "" : typeof index?.current === "string" ? index.current : "";
  F.chat = chat || (asked && !home ? asked : "");
  // (`here`: the record is of this chat, a host's too, of which it has only the layout; `same`: and it's this browser's)
  const here = !!F.chat && S.chat === F.chat, same = here && titles.has(F.chat);
  cl.add("ui-next");
  if (home) {
    const h = json("sb-home-tabs-v1"), f = q.get("file"), tabs = Array.isArray(h?.tabs) ? h.tabs.map((t) => t?.id) : [];
    cl.add("file-main", (f && tabs.includes(f)) || (h && h.open !== null && tabs.length && !q.has("tex") && !q.has("code")) ? "has-artifact" : "home-empty");
  } else if (here && S.pane === true && (innerWidth > 900 || q.has("file")) && !Object.hasOwn(json("sb-pane-shut-v1") ?? {}, F.chat)) cl.add("has-artifact");
  if (here && S.full === true && S.pane === true) cl.add("fullscreen");
  if (q.has("board")) cl.add("board-on"); else if (q.has("bookmarks")) cl.add("marks-on");
  /** (the board or the bookmarks lie over the chat) */
  const over = () => cl.contains("board-on") || cl.contains("marks-on");
  if (get("sagebrush-agents-side-hidden") === "1") cl.add("side-hidden");
  function widths() {
    // (as layout.ts's compute)
    const vw = innerWidth, open = cl.contains("has-artifact") && !cl.contains("fullscreen") && !home, collapsed = open && vw >= 901 && vw < 940;
    const side = clamp(pos("sagebrush-files-width") ?? 272, 200, Math.max(200, Math.min(640, vw - 420 - (open ? 320 : 0))));
    const pane = clamp(num(json("sb-agents-layout-v1")?.pane, 0, 4096) ?? Math.min(0.46 * vw, 760), 320, Math.max(320, vw - (collapsed ? 0 : side) - 420));
    root.style.setProperty("--sb-side-w", `${side}px`); root.style.setProperty("--sb-pane-w", `${pane}px`);
    cl.toggle("side-collapsed", collapsed);
  }
  widths();

  // ---- a node of the record: ["p", "classes", {sizes}?, ...children], or its text
  const TAGS = new Set("div span p b strong i em code pre ul ol li blockquote h1 h2 h3 h4 h5 h6 table thead tbody tr th td br hr del s sup sub kbd small button details summary".split(" "));
  const CLASSES = new Set(("thread on trow tgroup thost thost-name tcaret tcount tnew-host thost-upd tnone tpin tend tmore-room thread-more dot conn user sent queued note steer inline-steer bubble copy-msg remember-msg link-msg mark-msg board-text tag answers turn who who-info avatar demo live msg math display code " +
    "tool ok error running unknown other steps thinking meta ti bad told in out diff status done retried retry-row retry turn-error attention approved denied open closed expired att-title att-state artifact-card ai marker speed cost model-prep prep-line prep-text ready stopped failed " +
    "hk hb hs hn hc hp hd hf sb-chip chip-name chip-place chip-dir chip-lines first-link first-bar first-gap").split(" "));
  let left = 8000;
  function node(x, deep = 0) {
    if (typeof x === "string") return document.createTextNode(x);
    if (!Array.isArray(x) || deep > 40 || --left < 0 || !TAGS.has(x[0])) return null;
    const e = document.createElement(x[0]), a = x[2] && typeof x[2] === "object" && !Array.isArray(x[2]) ? x[2] : null;
    const c = String(x[1] ?? "").split(" ").filter((t) => CLASSES.has(t)).join(" ");
    if (c) e.className = c;
    if (e.tagName === "BUTTON") { e.type = "button"; e.tabIndex = -1; }
    if (a) {
      const w = num(a.w, 0, 20_000), h = num(a.h, 0, 1e7);
      if (w !== null) { e.style.boxSizing = "border-box"; e.style.width = `${w}px`; }
      if (h !== null) { e.style.boxSizing = "border-box"; e.style.height = `${h}px`; }
      if (a.o === true && e.tagName === "DETAILS") e.open = true;
      if (e.tagName === "OL" && Number.isInteger(num(a.s, 0, 1e6))) e.start = a.s;
      if (/^T[HD]$/.test(e.tagName)) for (const [k, p] of [["cs", "colSpan"], ["rs", "rowSpan"]]) if (Number.isInteger(num(a[k], 1, 100))) e[p] = a[k];
      if (/^T[HD]$/.test(e.tagName) && ["left", "center", "right"].includes(a.al)) e.align = a.al;
      if (typeof a.i === "string" && a.i.length <= 200) e.dataset.was = a.i;
    }
    for (const k of x.slice(a ? 3 : 2)) { const n = node(k, deep + 1); if (n) e.append(n); }
    return e;
  }
  // ---- the hosts' parts of the chat list, as bars: a section's heading and its rows
  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };
  const bar = (n) => { const b = el("span", "first-bar"); b.style.width = `${[62, 48, 71, 55][n % 4]}%`; return b; };
  F.rows = (n, shut) => {
    const out = [el("div", "tgroup thost first-host", el("span", "tcaret", shut ? "▸" : "▾"), el("span", "thost-name", "\u200b", bar(1)))];
    if (!shut) for (let i = 0; i < Math.min(n, 60); i++) out.push(el("div", "trow first-host", el("span", "thread", "\u200b", bar(i))));
    if (!shut && !n) out.push(el("div", "tnone first-host", "\u200b"));
    return out;
  };
  F.askRows = (n) => (n === null ? [] : [el("div", "asks-h first-host", "\u200b", bar(1)), ...Array.from({ length: Math.min(n, 20) }, (_, i) => el("div", "asks-row first-host", el("span", "", "\u200b", bar(i)), el("small", "", "\u200b", bar(i + 1))))]);
  /** Each host section of the record, whose host this browser still has. */
  const known = new Set((() => { try { const l = JSON.parse(get("sb-hosts-v1") ?? "[]"); return Array.isArray(l) ? l.map((h) => h?.id) : []; } catch { return []; } })());
  const projects = new Set((() => { try { const l = JSON.parse(get("sb-projects-v1") ?? "[]"); return Array.isArray(l) ? l.map((p) => `project:${p?.id}`) : []; } catch { return []; } })());
  const hostOf = (x) => (Array.isArray(x) && x[0] === "host" && typeof x[1] === "string" && (known.has(x[1]) || projects.has(x[1])) && Number.isInteger(num(x[2], 0, 1000)) ? { key: known.has(x[1]) ? `host:${x[1]}` : x[1], n: x[2], shut: x[3] === true } : null);

  // ---- drawn once the page's elements are there (index.html, right after them)
  F.draw = () => {
    const nav = $("nav.side"), list = $("#threads"), log = $("#log");
    for (const id of ["side-agents", "side-files"]) if (get(`sb-side-${id}`) === "0") { $(`#${id}`).classList.remove("open"); $(`#${id} .sec-h`).setAttribute("aria-expanded", "false"); }
    const high = pos("sb-side-agents-h");
    if (high) nav.style.setProperty("--agents-h", `${Math.round(clamp(high, 90, Math.max(120, innerHeight - 200)))}px`);
    $("#new-project").hidden = known.size > 0;
    // (there for everybody, every host's: page/board.ts, page/memory.ts)
    $("#side-board").hidden = $("#side-memory").hidden = $("#side-marks").hidden = false;
    // (Settings' own row, for who isn't signed in here: page/settings.ts)
    $("#side-settings").hidden = !!get("sagebrush-signed-in");
    // (Home as the page will have it: the 3D view's two buttons where the build says this site has it (web/build.ts), but
    //  where the page said it has none, and Add a host where the site has a host's installer, or this browser a host:
    //  page/hosts.ts)
    const space = ($("#home").dataset["3d"] || "").split(" ");
    if ((space.includes("*") || space.includes(location.hostname)) && !S.flat && !window.__SAGEBRUSH_LOCAL__ && window.__SB_DESKTOP_APP__ !== true) for (const b of document.querySelectorAll('#home [data-home="space"], #home [data-home="explore3d"]')) b.hidden = false;
    const add = $("#sb-hosts-home"), at = (add.dataset.at || "").split(" ");
    add.hidden = !(at.includes("*") || at.includes(location.hostname) || known.size || get("sb-hosts-preview") === "1");
    // Home: only this browser's own, named by the index. A host's place, never its words.
    if (home && Array.isArray(S.recent)) {
      const nav = $("#home-recent");
      for (const r of S.recent.slice(0, 3)) {
        if (r === null && known.size) { nav.append(bar(0)); continue; }
        if (!Array.isArray(r) || !titles.has(r[0]) || host(r[0]) || !num(r[1], 1, 864e13)) continue;
        const m = Math.floor((Date.now() - r[1]) / 60000);
        const ago = m < 1 ? "just now" : m < 60 ? m + " min" : m < 2880 ? Math.floor(m / 60) + " h" : Math.floor(m / 1440) + " days";
        const b = el("button", "", el("b", "", titles.get(r[0])), el("small", "", "This browser"), el("span", "ask-ago", ago));
        b.dataset.was = r[0]; nav.append(b);
      }
      nav.hidden = nav.children.length === 1;
    }
    try { chats(list); } catch { list.replaceChildren(); }
    // (none of them is known: as many bars as there are chats, one at a first visit)
    if (!F.list) list.style.setProperty("--first-n", Math.max(1, titles.size));
    // (its files' button in the header: page/home.ts)
    if (here && num(S.arts, 1, 1e5)) { $("#arts-top").textContent = `☰ Artifacts (${Math.round(S.arts)})`; $("#arts-top").hidden = false; }
    if (here && S.w === innerWidth) { const t = num(S.topH, 0, 400); if (t) $("main > .top").style.minHeight = `${t}px`; }
    if (same) { try { head(); talk(log); } catch { clear(log); } }
    box();
  };
  function chats(list) {
    if (!Array.isArray(S.list)) return;
    const out = [];
    for (const x of S.list.slice(0, 400)) {
      const h = hostOf(x);
      if (h) { F.hosts.push(h); out.push(...F.rows(h.n, h.shut)); continue; }
      const n = node(x), b = n && n.querySelector?.(".thread");
      if (!n || n.nodeType !== 1) continue;
      if (b) {
        // (a chat that's gone since isn't shown; one named anew has its name)
        const id = b.dataset.was, name = titles.get(id);
        if (name === undefined) continue;
        const t = [...b.childNodes].find((c) => c.nodeType === 3);
        if (t && name && t.data !== name) t.data = name;
        b.classList.toggle("on", !home && id === chat);
      }
      out.push(n);
    }
    if (Number.isInteger(num(S.asks, 0, 1000)) && F.hosts.length) { F.asks = S.asks; out.unshift(...F.askRows(S.asks)); }
    if (!out.length) return;
    list.replaceChildren(...out);
    list.setAttribute("aria-busy", "true");
    const y = num(S.listTop, 0, 1e6);
    if (y) $("#side-agents .sec-b").scrollTop = y;
    F.list = true;
  }
  function head() {
    // (a narrow header names the chat: index.html, #who[data-chat])
    const name = home ? "" : titles.get(F.chat);
    if (name) { $("#who").dataset.chat = name; $("#who").style.setProperty("--chat-letters", String(name.length)); }
    const h = S.head;
    if (!h || typeof h.name !== "string" || typeof h.where !== "string") return;
    // (whether it's connected isn't known: no green dot)
    const s = document.createElement("small");
    s.textContent = h.where.slice(0, 200);
    $("#who").replaceChildren(el("span", "conn"), el("span", "who-agent", `${h.name.slice(0, 200)} `), s);
    F.head = true;
  }
  const clear = (log) => { for (const n of log.querySelectorAll(":scope > .first-was")) n.remove(); $("#log-tools").hidden = true; F.log = false; };
  function talk(log) {
    const L = S.log;
    if (!L || typeof L !== "object" || !Array.isArray(L.items) || !L.items.length) return;
    const nodes = L.items.slice(0, 400).map((x) => node(x)).filter((n) => n && n.nodeType === 1);
    if (!nodes.length) return;
    const above = el("div", ""), below = el("div", ""), all = [above, ...nodes, below];
    for (const n of all) { n.classList.add("first-was"); n.inert = true; }
    $("#log-tools").hidden = false;
    log.append(...all);
    log.setAttribute("aria-busy", "true");
    F.log = true; cl.remove("first-chat");
    // (as wide as it was: each message where it was, to the pixel. Else they're laid out anew)
    const top = num(L.top, 0, 1e7), sh = num(L.sh, 0, 1e7);
    if (num(L.w, 0, 20_000) === log.clientWidth && top !== null && sh !== null) {
      above.style.height = `${Math.max(0, top - (nodes[0].getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop))}px`;
      // (at the chat's end there's nothing below)
      if (L.at) below.style.height = `${Math.max(0, sh - log.scrollHeight)}px`;
    } else for (const n of nodes) n.style.height = "";
    const at = L.at && nodes.find((n) => n.dataset.was === L.at.i), off = num(L.at?.y, -1e7, 1e7);
    log.scrollTop = log.scrollHeight;
    if (at && off !== null) log.scrollTop += at.getBoundingClientRect().top - log.getBoundingClientRect().top - off;
    else F.end = log.scrollTop; // (at the chat's end; read further up since, if that's another number)
    // (its formulas' script and styles, asked for now, and the fonts most are set in: the page draws the chat once it has
    //  them, so once. #sb-katex: math.ts adds no other)
    if (L.math === true) {
      const ask = (more) => document.head.appendChild(Object.assign(document.createElement("link"), more));
      ask({ rel: "modulepreload", href: "/sagebrush-math.js" });
      F.math = new Promise((r) => ask({ id: "sb-katex", rel: "stylesheet", href: "/katex/katex.min.css", onload: r, onerror: r }))
        .then(() => Promise.all(["1em KaTeX_Main", "italic 1em KaTeX_Math", "1em KaTeX_Size1", "1em KaTeX_Size2"].map((f) => document.fonts.load(f)))).catch(() => {});
    }
  }

  // ---- the message box: a plain one to write in at once, with this chat's draft
  const host = (id) => /^[a-z2-7]{16}$/.test(id) || id.startsWith("host-");
  const draftOf = (id) => { const d = id && !host(id) ? json("sagebrush-agents-drafts-v1")?.[id] : ""; return typeof d === "string" ? d : ""; };
  let ta = null, at = F.chat;
  // (the draft a chat had as its words were begun here: another tab may save a newer one meanwhile, page/drafts.ts)
  const begin = () => { if (!F.from.has(at)) F.from.set(at, draftOf(at)); return F.words.get(at) ?? F.from.get(at); };
  // (under a finger its letters are laid out at 16 pixels and drawn at the page's size, index.html: its room is what's seen)
  const fit = () => { if (ta) { ta.style.height = "0"; const h = ta.scrollHeight, by = ta.offsetWidth ? ta.getBoundingClientRect().width / ta.offsetWidth : 1; ta.style.height = `${h}px`; ta.style.marginBottom = by < .99 ? `${h * (by - 1)}px` : ""; } };
  function box() {
    const ed = $("#editor");
    if (!ed) return;
    ta = F.box = document.createElement("textarea");
    ta.id = "first-box"; ta.rows = 1; ta.spellcheck = true; ta.setAttribute("aria-label", "Message"); ta.value = begin();
    if (same && typeof S.ph === "string") ta.placeholder = S.ph.slice(0, 200);
    ed.append(ta);
    if (here && S.w === innerWidth) for (const [n, h] of [[ed, S.boxH], [$(".composer-wrap"), S.wrapH]]) { const v = num(h, 0, 2000); if (v) n.style.minHeight = `${v}px`; }
    // (another chat's sizes are kept: a host's chat gets the room of its line all the same, page/first-paint.ts letUnder)
    if (F.next && host(at)) document.body.classList.add("line-room");
    fit();
    ed.scrollTop = ed.scrollHeight;
    $(".composer").classList.toggle("has-text", !!ta.value.trim());
    ta.addEventListener("input", () => { F.words.set(at, ta.value); F.send = null; fit(); $(".composer").classList.toggle("has-text", !!ta.value.trim()); unkept(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) { e.preventDefault(); send(); } });
    for (const t of ["compositionstart", "compositionend"]) ta.addEventListener(t, () => { F.composing = t === "compositionstart"; });
    if (!home && !over() && document.activeElement === document.body) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  // (a browser that stores nothing: said at the box as the page does, and asked before it's left; that too where the storage
  //  is full. The page's own from then on: page/drafts.ts)
  const asks = (e) => { if (!F.over && (!keep() || F.notebook?.value)) { e.preventDefault(); e.returnValue = ""; } };
  function unkept() {
    addEventListener("beforeunload", asks);
    let n = $("#draft-unkept");
    if (!localStorage.onlyHere || (!n && !ta.value.trim())) return;
    if (!n) {
      n = Object.assign(document.createElement("div"), { id: "draft-unkept", textContent: "This browser lets this site store nothing, so this text isn't kept. Closing or reloading the page loses it." });
      n.setAttribute("role", "status"); n.style.cssText = "font-size:12px;color:var(--muted);margin-top:4px";
      $("#editor").after(n);
    }
    n.hidden = !ta.value.trim();
  }
  const send = () => { if (ta.value.trim()) F.send = { chat: at, text: ta.value }; };
  // (a click on the chat list or one of the page's own buttons: the last one is done once the page can; what's typed from
  //  then on is that chat's)
  document.addEventListener("click", (e) => {
    if (F.over || !(e.target instanceof Element)) return;
    const row = e.target.closest("#threads [data-was], #home-recent [data-was]"), more = e.target.closest("#threads .thread-more");
    if (more) { const of = more.closest(".trow")?.querySelector("[data-was]"); if (of) F.asked = { more: of.dataset.was }; return; }
    const b = row ? null : e.target.closest("#new, #new-top, #home-new, #brand, #side-board, #side-memory, #side-marks, #side-settings, #sidetoggle, #menu, #home-side, nav.side .sec-h, #send, #home [data-home], #sb-hosts-home, #chat-close");
    if (b?.dataset.home === "notebook") {
      const n = F.notebook ??= Object.assign(document.createElement("textarea"), { className: "vh", inputMode: "none", tabIndex: -1, ariaLabel: "New notebook", autocapitalize: "off", spellcheck: false });
      if (!n.isConnected) { F.notebookKeys(n); root.append(n); }
      n.focus({ preventScroll: true }); addEventListener("beforeunload", asks);
    }
    if (b?.id === "send") return send();
    if (b?.id === "side-settings" && b.onclick) { F.asked = null; return; } // already handled by the page
    if (b?.classList.contains("sec-h")) F.asked = { section: b.closest("section").id };
    else if (b?.dataset.home) F.asked = { home: b.dataset.home };
    else if (b) F.asked = { id: b.id };
    else if (e.target.id === "new-project" && !e.target.onclick) F.asked = { id: e.target.id };
    if (!row && !["new", "new-top", "home-new"].includes(b?.id)) return;
    // (a new chat asked for is made whatever is clicked after it, for the words typed in it)
    if (!row) F.news = true;
    F.asked = row ? { chat: row.dataset.was } : F.asked;
    for (const x of document.querySelectorAll("#threads .thread.on")) x.classList.remove("on");
    row?.classList.add("on");
    const to = row ? row.dataset.was : "";
    // (the chat shown already, or New chat again: on with what's typed)
    // (at Home there's no box in sight: a new chat's words wait in it all the same, out of sight till the page is there)
    const on = () => {
      if (over() || (home && row)) return;
      if (home && ta.parentElement !== root) { root.append(ta); ta.style.cssText = "position: fixed; top: 0; left: 0; width: 50%; opacity: 0; pointer-events: none; z-index: -1"; }
      ta.focus({ preventScroll: true });
    };
    if (to === at) { if (home) on(); setTimeout(on); return; }
    at = to; F.send = null;
    ta.value = begin(); fit();
    if (home) { on(); setTimeout(on); }
    else if (!over()) { clear($("#log")); cl.add("first-chat"); $("#who").replaceChildren(); delete $("#who").dataset.chat; F.head = false; setTimeout(on); on(); }
  }, true);
  // (left before the page was there: the words typed are the chat's draft. Where another tab has saved a newer one since,
  //  they're kept beside it, as page/drafts.ts keeps them, for whoever opens the chat next; so are a host's chat's, till
  //  it's known whose it is, and those for a new chat, under no chat's id)
  const me = Math.random().toString(36).slice(2);
  /** The words typed, stored; false: some are nowhere but here. */
  function keep() {
    const DRAFTS = "sagebrush-agents-drafts-v1", EARLY = "sb-host-early-v1", beside = [];
    try {
      for (const [id, text] of F.words) {
        const its = !!id && !host(id) && (titles.has(id) || id === chat);
        if (its) {
          const d = json(DRAFTS) ?? {}, now = typeof d[id] === "string" ? d[id] : "";
          if (!now.trim() || now === F.from.get(id) || text.startsWith(now)) {
            if (text.trim()) d[id] = text; else delete d[id];
            localStorage.setItem(DRAFTS, JSON.stringify(d));
            continue;
          }
        }
        if (text.trim()) beside.push({ chat: its || host(id) ? id : "", page: me, of: its ? "" : get("sb-hosts-owner") ?? "", at: Date.now(), on: 0, text });
      }
      const l = json(EARLY), was = Array.isArray(l) ? l : [], all = [...was.filter((x) => x?.page !== me), ...beside];
      if (beside.length || all.length < was.length) localStorage.setItem(EARLY, JSON.stringify(all));
      return !localStorage.onlyHere || ![...F.words.values()].some((x) => x.trim());
    } catch { return false; }
  }
  addEventListener("pagehide", () => { if (!F.over) keep(); });
})();
