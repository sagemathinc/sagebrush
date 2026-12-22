// The page for test-heading-links.mjs: a notebook of headings far apart and links to them, each clicked in turn; what
// the click showed, whether the heading is in view, and the page's address after it.
import { W, N, H, createNotebook } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "heading-links", mainName: "heading-links-main" });
  await w.activateJournal();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  // (each link, and the text of the heading it goes to with its cell; null: none, left to the browser)
  const links = {
    "#Title": ["Title", "h1"], "#Two-words": ["Two words", "h1"], "#A-b--c": ["A b  c", "h1"], "#Em-code-x": ["Em code x", "h1"], "#%C3%9Cn%C3%AF-&-b": ["Ünï & b", "h2"],
    "#Ünï-&-b": ["Ünï & b", "h2"], "#$x%5E2$-q": ["$x^2$ q", "h2"], "#50%25-off": ["50% off", "h2"], "#50%-off": ["50% off", "h2"], "#kernel": ["kernel", "h2"],
    "#title": null, "#Not-here": null, "#Raw-heading": null,
  };
  const pad = (id) => ({ id, type: "markdown", code: Array(60).fill("text").join("\n\n") });
  const cells = [
    { id: "links", type: "markdown", code: Object.keys(links).map((l) => `[go](<${l}>)`).join(" ") },
    pad("p1"),
    { id: "h1", type: "markdown", code: "# Title\n\n## Two words\n\n### A b  c\n\nSet *in* two\n\n# *Em* `code` x" },
    pad("p2"),
    { id: "h2", type: "markdown", code: "# Title\n\n# Ünï & <b>b</b>\n\n# $x^2$ q\n\n# 50% off\n\n# kernel" },
    { id: "raw", type: "raw", code: "# Raw heading" },
    pad("p3"),
  ];
  const st = new Kit.JournalStore(w.main, await W.openHistoryDb(), crypto.randomUUID(), { name: "headings", mode: "python", cells }, H);
  document.body.insertAdjacentHTML("afterbegin", '<div id="kernel">the page\'s own</div>');
  const root = document.body.appendChild(document.createElement("div"));
  const nb = createNotebook(root, { reactive: false });
  await nb.attach(st);
  for (let i = 0; i < 100 && root.querySelectorAll(".mdout a").length < 13; i++) await sleep(50);
  let typeset = false;
  for (let i = 0; i < 100 && !typeset; i++) { typeset = !!root.querySelector("h1 .math .katex"); if (!typeset) await sleep(50); }
  // (the heading shown: scrollIntoView's element, and really in the window)
  let to = null;
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (o) { to = this; return scroll.call(this, o); };
  const click = async (a, more = {}) => {
    history.replaceState(null, "", location.pathname);
    scrollTo(0, 0);
    to = null;
    // (one the notebook leaves to the browser: stopped here, so only its being left is seen)
    let left = false;
    const last = (e) => { left = !e.defaultPrevented; e.preventDefault(); };
    addEventListener("click", last, { once: true });
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...more }));
    await sleep(30);
    if (left || !to) return { left };
    const r = to.getBoundingClientRect();
    return { left, tag: to.tagName, cell: to.closest(".cell")?.cell?.id, seen: r.top >= 0 && r.bottom <= innerHeight, hash: location.hash };
  };
  const want = {}, got = {}, byHref = (l) => [...root.querySelectorAll(".mdout a")].find((a) => decodeURI(a.getAttribute("href").replace(/%(?![0-9A-F]{2})/gi, "%25")) === decodeURI(l.replace(/%(?![0-9A-F]{2})/gi, "%25")));
  const tags = { "#A-b--c": "H3", "#Two-words": "H2" };
  for (const [l, at] of Object.entries(links)) {
    const a = byHref(l);
    want[l] = at ? { left: false, tag: tags[l] ?? "H1", cell: at[1], seen: true, hash: "" } : { left: true };
    got[l] = a ? await click(a) : "no such link";
  }
  want["ctrl+click"] = { left: true };
  got["ctrl+click"] = await click(byHref("#Title"), { ctrlKey: true });
  Element.prototype.scrollIntoView = scroll;
  nb.destroy();
  await st.release();
  return { want, got, typeset };
};
window.ready = true;
