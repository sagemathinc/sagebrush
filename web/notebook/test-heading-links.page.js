// The page for test-heading-links.mjs: notebooks of headings far apart and links to them, each clicked in turn; what
// the click showed, whether the heading is in view, and the page's address after it.
import { W, N, H, createNotebook } from "./all.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

window.run = async () => {
  W.registerJournalWriter("notebooks");
  W.registerJournalWriter("boards");
  const w = await W.Workspace.open({ name: "heading-links", mainName: "heading-links-main" });
  await w.activateJournal();
  const Kit = N.journalClasses({ IdbStore: W.IdbStore, IdbPatchStore: W.IdbPatchStore });
  document.body.insertAdjacentHTML("afterbegin", '<div id="kernel">the page\'s own</div>');
  const pad = (id) => ({ id, type: "markdown", code: Array(60).fill("text").join("\n\n") });
  const md = (id, code) => ({ id, type: "markdown", code });
  const want = {}, got = {};
  let typeset = false;
  // One notebook: `links`, each [address, the heading it goes to as "cell TAG index"]; null: none, left to the
  // browser.  A cell's name alone: the cell itself (being edited).
  async function notebook(name, links, cells, before = async () => {}, after = async () => {}) {
    const st = new Kit.JournalStore(w.main, await W.openHistoryDb(), crypto.randomUUID(), { name, mode: "python", cells: [md("links", links.map(([l]) => `[go](<${l}>)`).join(" ")), pad("p0"), ...cells] }, H);
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { reactive: false });
    await nb.attach(st);
    const anchors = () => root.querySelector(".cell").querySelectorAll(".mdout a");
    for (let i = 0; i < 100 && anchors().length < links.length; i++) await sleep(50);
    if (cells.some((c) => c.code.includes("$"))) for (let i = 0; i < 100 && !(typeset = !!root.querySelector("h1 .math .katex")); i++) await sleep(50);
    // (what is shown: scrollIntoView's element, and really in the window)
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
      const r = to.getBoundingClientRect(), id = to.closest(".cell")?.cell?.id;
      const n = [...to.closest(".cell").querySelectorAll("h1, h2, h3, h4, h5, h6")].indexOf(to);
      return { at: to.classList.contains("cell") ? id : `${id} ${to.tagName} ${n}`, seen: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight, hash: location.hash };
    };
    const cellOf = (id) => [...root.querySelectorAll(".cell")].find((el) => el.cell.id === id);
    await before(cellOf);
    for (const [i, [l, at]] of links.entries()) {
      const key = `${name} ${l}`;
      want[key] = at ? { at, seen: true, hash: "" } : { left: true };
      got[key] = anchors()[i] ? await click(anchors()[i]) : "no such link";
    }
    await after({ click, anchors, cellOf });
    Element.prototype.scrollIntoView = scroll;
    nb.destroy();
    await st.release();
    root.remove();
  }

  await notebook("text", [
    ["#Title", "h1 H1 0"], ["#Two-words", "h1 H2 1"], ["#A-b--c", "h1 H3 2"], ["#Em-code-x", "h1 H1 3"],
    ["#%C3%9Cn%C3%AF-&-b", "h2 H1 1"], ["#Ünï-&-b", "h2 H1 1"], ["#$x%5E2$-q", "h2 H1 2"], ["#50%25-off", "h2 H1 3"], ["#50%-off", "h2 H1 3"], ["#kernel", "h2 H1 4"],
    ["#H~2~O", "h2 H1 5"], ["#a-b-c", "h2 H1 6"], ["#title", null], ["#Not-here", null], ["#Raw-heading", null],
  ], [
    md("h1", "# Title\n\n## Two words\n\n### A b  c\n\nSet *in* two\n\n# *Em* `code` x"),
    pad("p2"),
    md("h2", "# Title\n\n# Ünï & <b>b</b>\n\n# $x^2$ q\n\n# 50% off\n\n# kernel\n\n# H~2~O\n\n# a ~~b~~ c"),
    { id: "raw", type: "raw", code: "# Raw heading" },
    pad("p3"),
  ], undefined, async ({ click, anchors }) => {
    want["ctrl+click"] = { left: true };
    got["ctrl+click"] = await click(anchors()[0], { ctrlKey: true });
  });
  // (nbconvert 7.17.1's ids: \[x^2\] is escaped brackets, its $$ formulas keep their spaces, \\(y\\) is $y$ and \\[y\\] $$y$$)
  await notebook("math", [["#$$x%5E2$$-q", "m H1 1"], ["#%5Bx%5E2%5D-q", "m H1 0"], ["#$$-x-$$", "m H1 2"], ["#(y)-r", "m H1 3"], ["#$y_1$-s", "m H1 4"], ["#$$z$$-t", "m H1 5"]], [
    md("m", "# \\[x^2\\] q\n\n# $$x^2$$ q\n\n# $$ x $$\n\n# \\(y\\) r\n\n# \\\\(y_1\\\\) s\n\n# \\\\[z\\\\] t"), pad("p1"),
  ]);
  // (a no-break space around a heading's text is in its id)
  await notebook("no-break spaces", [["#%C2%A0spaced%C2%A0", "n H1 0"], ["#%C2%A0under", "n H1 1"], ["#spaced", null], ["#closed", "n H1 2"], ["#after", "n H1 3"]], [md("n", "# \u00a0spaced\u00a0\n\n\u00a0under\n===\n\n# closed\u00a0 ##\n\n# after ##\u00a0"), pad("p1"), md("n2", "# closed"), pad("p2")]);
  await notebook("several lines", [["#%C2%A0last%C2%A0", "n H1 0"], ["#a%0Ab", "n H2 1"], ["#A%0AB", "n H1 2"], ["#AB", null], ["#tab", "n H1 3"], ["#line%E2%80%A8", "n H1 4"], ["#c%0A", "n H1 5"], ["#x%0Ay", "n H1 6"], ["#s%0At", "n H2 7"], ["#d---e", "n H1 8"]], [md("n", "- # \u00a0last\u00a0\n\na\n  b\n---\n\nA  \nB\n===\n\ntab\n===\t\n\n# line\u2028\n\nc\n\u00a0\n===\n\nx  \n\u00a0y\n===\n\ns \n  t\n---\n\n`d\n  e`\n==="), pad("p1")]);
  // (an address as it is goes before the same one decoded, over the whole notebook)
  await notebook("percent", [["#%CF%80", "b H1 0"], ["#%25CF%2580", "a H1 0"], ["#π", "b H1 0"]], [md("a", "# %CF%80"), pad("p1"), md("b", "# π"), pad("p2")]);
  await notebook("picture", [["#-Result", "a H1 0"], ["#Two--more", "a H1 1"]], [md("a", "# ![alt](test.png) Result\n\n# Two ![alt](data:image/png;base64,AAAA) more"), pad("p1")]);
  await notebook("details", [["#In", "a H1 0"], ["#Deeper", "a H2 1"]], [md("a", "<details><summary>One</summary>\n\n# In\n\n<details><summary>Two</summary>\n\n## Deeper\n\n</details>\n\n</details>"), pad("p1")]);
  // (a cell being written: its text as it is now, not as it was last shown)
  await notebook("editing", [["#Old", "b H1 0"], ["#New", "a"]], [md("a", "# Old"), pad("p1"), md("b", "# Old"), pad("p2")], async (cellOf) => {
    const el = cellOf("a");
    el.querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    await sleep(50);
    const t = document.activeElement;
    if (t?.tagName === "TEXTAREA" && el.contains(t)) { t.value = "# New"; t.dispatchEvent(new InputEvent("input", { bubbles: true })); }
    await sleep(50);
    want["the cell is being written"] = ["# New", false];
    got["the cell is being written"] = [el.cell.ta.value, el.classList.contains("rendered")];
  });
  return { want, got, typeset };
};
window.ready = true;
