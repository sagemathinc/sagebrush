// "Where to run a host" (/agents/hosts/), made by the build (web/build.ts): large cards for people, and for agents the
// recipes, plain Markdown files beside this one, served as they are (/agents/hosts/NAME.md).
//
// - A card has a picture, a sentence, at most one caveat, and a button that copies one line for the person's agent, which
//   names the recipe's address. No command is on the page: the agent does the work.
// - "See what your agent will do" (/agents/hosts/NAME/) is made from the same file: its text, character by character, with
//   the code in colour, and nothing in it taken as HTML. So what a person reads is what the agent gets
//   (test-agents-hosts-recipes.mjs compares the two).
// - An agent does what such a file says. So the build refuses one with something in it that a person wouldn't see, or an
//   address that isn't ours (recipeProblem).
// - Only a recipe that was carried out from its own text, by a fresh agent, is on a site (`tried`): without one there's no
//   card, no file, and with none at all no page. SAGEBRUSH_HOSTS_UNTRIED=1 builds all of them, to look at or to try.

/** The recipes' own address: what a copied line names, on whichever site the page is */
export const RECIPES_AT = "https://sagebrush.space/agents/hosts/";
export type Recipe = { file: string; title: string; about: string; caveat: string; /** what the person's agent is asked, after "Read ADDRESS and" */ ask: string; /** when a fresh Claude and a fresh Codex each did it with nothing but the copied line; null: not yet */ tried: string | null; picture: string; after?: true };

// (pictures: 240 by 120, in the page's own colours, no words but a few names)
const svg = (inner: string) => `<svg viewBox="0 0 240 120" aria-hidden="true">${inner}</svg>`;
const browser = (x: number) => `<g transform="translate(${x} 34)"><rect class="box" width="64" height="50" rx="6"/><path class="line" d="M0 13h64"/><circle class="dot" cx="8" cy="6.5" r="2"/><circle class="dot" cx="15" cy="6.5" r="2"/><path class="soft" d="M10 24h30M10 32h42M10 40h22"/></g>`;
const agent = (x: number, y: number) => `<g transform="translate(${x} ${y})"><rect class="agent" width="30" height="24" rx="7"/><circle class="eye" cx="10" cy="11" r="2.4"/><circle class="eye" cx="20" cy="11" r="2.4"/><path class="face" d="M10 17.5h10"/></g>`;
const link = `<path class="way" d="M84 59h30"/>`;

export const RECIPES: Recipe[] = [
  { file: "cocalc", title: "A CoCalc project", about: "Your agents work on the files of your project. The host starts whenever the project does.",
    caveat: "Everybody who can open the project can use the host as you.", ask: "make this CoCalc project a Sagebrush host for me, as it says there.", tried: null,
    picture: svg(browser(16) + link + `<path class="room" d="M120 26a6 6 0 0 1 6-6h26l8 9h58a6 6 0 0 1 6 6v59a6 6 0 0 1-6 6h-92a6 6 0 0 1-6-6z"/>` + agent(133, 48) + `<path class="soft" d="M178 50h30M178 60h22M178 70h27"/>`) },
  { file: "linux-account", title: "Another account on this computer", about: "Your agents get a Linux account of their own, apart from your private files and sign-ins.",
    caveat: "Linux with systemd. Needs administrator rights once.", ask: "make another Linux account on this computer a Sagebrush host for me, as it says there.", tried: null,
    picture: svg(`<rect class="box" x="30" y="16" width="180" height="78" rx="8"/><path class="line" d="M96 106h48M120 94v12"/><path class="wall" d="M120 16v78"/><circle class="you" cx="75" cy="44" r="10"/><path class="you" d="M57 76a18 18 0 0 1 36 0z"/>` + agent(150, 42)) },
  { file: "memory-limit", title: "A limit on memory", about: "One runaway program doesn't stop the whole computer.",
    caveat: "Linux with systemd. Needs administrator rights once.", ask: "set a limit on memory for the account my Sagebrush host runs as, as it says there.", tried: null, after: true,
    picture: svg(`<rect class="box" x="24" y="44" width="192" height="32" rx="8"/><path class="fill" d="M32 44h88v32h-88a8 8 0 0 1-8-8v-16a8 8 0 0 1 8-8z"/><path class="wall" d="M160 30v60"/>`) },
];

/** What's wrong with a recipe's text, or null */
export function recipeProblem(text: string): string | null {
  const odd = /[^\n\x20-\x7e]/.exec(text);
  if (odd) return `a character that may not be seen: U+${odd[0].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
  const tag = /<!--|<\/?[a-z!][^>\n]*>/i.exec(text);
  if (tag) return `a comment or a tag, which a page may hide: ${tag[0].slice(0, 40)}`;
  if (/^ {0,3}\[[^\]\n]+\]:/m.test(text) || /\]\(/.test(text)) return "a link whose words hide its address: write the address itself";
  if (/[^\n]{1200}/.test(text)) return "a line too long to be read";
  for (const [, host] of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/([^\s/`'"<>);]*)/gi)) if (!["sagebrush.space", "get.sagebrush.space"].includes(host.toLowerCase())) return `an address that isn't ours: ${host}`;
  if ((text.match(/^ *```/gm) ?? []).length % 2) return "a block of code that isn't closed";
  if (!/^# \S.*\n\nFor the agent that does the setup\. /.test(text)) return "it doesn't begin with its title and whom it's for";
  return null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** A shell command in colour: comments, strings, variables, options, and the program each command begins with. (The code
 *  page's colours know no shell.) Every character stays */
const SH = /(?<hc>(?<=^|\s)#[^\n]*)|(?<hs>'[^']*'|"(?:\\.|[^"\\])*")|(?<hn>\$\w+|\$\{[^}]*\})|(?<hk>&&|\|\||[|;&(){}]|\$\()|(?<ho>(?<=\s)--?[A-Za-z][\w-]*)|(?<word>[^\s'"$|;&(){}]+)|(?<rest>\s+|.)/gm;
export function shHtml(code: string): string {
  let begins = true, out = "";
  for (const m of code.matchAll(SH)) {
    let [cls] = Object.entries(m.groups!).find(([, v]) => v !== undefined)!;
    if (cls === "word") cls = begins && !/^\w+=/.test(m[0]) ? "hb" : "";
    out += /^h/.test(cls) ? `<span class="${cls}">${esc(m[0])}</span>` : esc(m[0]);
    if (cls === "hk" || /\n/.test(m[0])) begins = !/^[)}]$/.test(m[0]);
    // (after sudo, and what stands before a program's name, the program is still to come)
    else if (/\S/.test(m[0])) begins = begins && /^(sudo|\w+=.*)$/.test(m[0]);
  }
  return out;
}
/** A recipe's text as HTML that shows exactly it: headings heavier, code in colour, each character still there */
export function recipeHtml(text: string): string {
  let out = "", code: string[] | null = null;
  const lines = text.split(/(?<=\n)/);
  for (const line of lines) {
    if (/^ *```/.test(line)) {
      if (code) { out += `<span class="code">${shHtml(code.join(""))}</span>`; code = null; } else code = [];
      out += `<span class="fence">${esc(line)}</span>`;
    } else if (code) code.push(line);
    else out += /^#+ /.test(line) ? `<b>${esc(line)}</b>` : esc(line).replace(/`[^`\n]+`/g, (c) => `<span class="word">${c}</span>`);
  }
  return out;
}

const STYLE = `
  :root { color-scheme: light dark; --ink: light-dark(#24231f, #ecebe4); --muted: light-dark(#64635c, #a9a89f); --line: light-dark(#e3e0d6, #3b3a35); --bg: light-dark(#faf9f5, #1c1b18); --card: light-dark(#fff, #26251f); --accent: light-dark(#b83a08, #f0986a); --green: light-dark(#3f6b35, #4b7c40); --leaf: light-dark(#dfe9da, #36452f); --code: light-dark(#f4f2ec, #201f1b); }
  * { box-sizing: border-box; }
  body { margin: 0; font: 17px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--bg); color: var(--ink); }
  main { max-width: 900px; margin: 0 auto; padding: 28px 20px 64px; }
  .top { font-size: 14px; margin-bottom: 22px; }
  a { color: var(--accent); }
  h1 { font-size: 32px; line-height: 1.2; margin: 0 0 8px; }
  h2 { font-size: 21px; margin: 40px 0 16px; }
  .lede { color: var(--muted); margin: 0 0 28px; max-width: 620px; }
  .lede:has(+ .lede) { margin-bottom: 8px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr)); gap: 20px; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px 24px 22px; display: flex; flex-direction: column; box-shadow: 0 1px 3px rgba(0,0,0,.05); }
  .card svg { width: 100%; height: 150px; margin-bottom: 10px; }
  .card h3 { font-size: 22px; line-height: 1.25; margin: 0 0 6px; }
  .card p { margin: 0 0 10px; }
  .card .caveat { color: var(--muted); font-size: 15px; }
  .card .do { margin-top: auto; padding-top: 8px; }
  button.agent { width: 100%; font: inherit; font-size: 18px; font-weight: 600; border: 0; background: var(--green); color: #fff; border-radius: 12px; padding: 14px 18px; cursor: pointer; }
  button.agent:hover { filter: brightness(1.08); }
  button.agent:focus-visible, a:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .said { min-height: 1.5em; margin: 8px 0 0; font-size: 15px; color: var(--muted); overflow-wrap: anywhere; }
  .see { display: flex; justify-content: space-between; gap: 12px; font-size: 15px; margin-top: 4px; }
  .see span { color: var(--muted); }
  svg * { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  svg .box { fill: var(--bg); stroke: var(--muted); stroke-width: 2; } svg .line { stroke: var(--muted); stroke-width: 2; } svg .soft { stroke: var(--line); stroke-width: 4; }
  svg .dot { fill: var(--muted); } svg .way { stroke: var(--green); stroke-width: 3; stroke-dasharray: 1 7; } svg .room { fill: var(--leaf); stroke: var(--green); stroke-width: 2; }
  svg .agent { fill: var(--green); } svg .eye { fill: #fff; } svg .face { stroke: #fff; stroke-width: 2; } svg .you { fill: var(--muted); }
  svg .wall { stroke: var(--accent); stroke-width: 3; } svg .fill { fill: var(--leaf); }
  pre { font: 14px/1.6 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px 20px; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre .code { background: var(--code); } pre .fence { color: var(--muted); } pre .word { background: var(--code); }
  pre .hk { color: light-dark(#8a3b8f, #d48dd8); } pre .hb { color: light-dark(#2350a8, #85b2ff); font-weight: 600; } pre .hs { color: light-dark(#975200, #d79763); } pre .hn { color: light-dark(#0b7a52, #6db994); } pre .hc { color: light-dark(#5f665f, #a4aba4); } pre .ho { color: light-dark(#7f5800, #c9a56b); }
  .one { max-width: 420px; margin: 0 0 22px; }
`;
const page = (title: string, more: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>${more}
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
<script src="/agents/hosts/copy.js" defer></script>
</body>
</html>
`;
/** The one line for the person's agent */
export const lineFor = (r: Recipe) => `Read ${RECIPES_AT}${r.file}.md and ${r.ask}`;
const button = (r: Recipe) => `<button class="agent" type="button" data-line="${esc(lineFor(r))}">Copy for your agent</button><p class="said" role="status"></p>`;
const triedOf = (r: Recipe) => (r.tried ? `Tried ${esc(r.tried)}` : "Not tried yet");
const card = (r: Recipe) => `<section class="card" id="${r.file}">
${r.picture}
<h3>${esc(r.title)}</h3>
<p>${esc(r.about)}</p>
<p class="caveat">${esc(r.caveat)}</p>
<div class="do">${button(r)}
<div class="see"><a href="/agents/hosts/${r.file}/">See what your agent will do</a><span>${triedOf(r)}</span></div></div>
</section>`;

const cards = (some: Recipe[]) => (some.length ? `<div class="cards">\n${some.map(card).join("\n")}\n</div>` : "");
export const hostsPage = (all: Recipe[]) => page("Where to run a host", "", `<div class="top"><a href="/agents/">← Agents</a></div>
<h1>Where to run a host</h1>
<p class="lede">A host is a computer where Claude Code or Codex works for you. Choose one, press its button, and paste the line to an agent there. The agent does the rest, and tells you when it needs you.</p>
<p class="lede">No agent there yet? Install Claude Code or Codex there first, and sign in to it.</p>
${cards(all.filter((r) => !r.after))}${all.some((r) => r.after) ? "\n<h2>For a host you already have</h2>\n" : ""}${cards(all.filter((r) => r.after))}`);

export const recipePage = (r: Recipe, text: string) => page(`${r.title}: what your agent will do`, `\n<link rel="alternate" type="text/markdown" href="/agents/hosts/${r.file}.md">`, `<div class="top"><a href="/agents/hosts/">← Where to run a host</a></div>
<h1>${esc(r.title)}</h1>
<p class="lede">This is all your agent reads: <a href="/agents/hosts/${r.file}.md">the same text as a file</a>.</p>
<div class="one">${button(r)}</div>
<pre id="recipe">${recipeHtml(text)}</pre>`);

/** Every file of /agents/hosts/, by its path there: the recipes that were tried, or with `untried` all of them;
 *  none at all while no recipe for a new host is among them. `read` gives a file's text. Throws on one that may not be served */
export function hostsFiles(read: (file: string) => string, { untried = false, recipes = RECIPES } = {}): Map<string, string> {
  const out = new Map<string, string>(), here = recipes.filter((r) => untried || r.tried);
  for (const r of recipes) {
    const text = read(`${r.file}.md`), wrong = recipeProblem(text) ?? ((/ Tried: ([^\n]*)\.$/m.exec(text)?.[1] ?? (r.tried ? "" : "not tried yet")) === (r.tried ?? "not tried yet") ? null : "it doesn't say when it was tried as its card does");
    if (wrong) throw new Error(`agents/hosts/${r.file}.md: ${wrong}`);
    if (here.includes(r)) out.set(`${r.file}.md`, text).set(`${r.file}/index.html`, recipePage(r, text));
  }
  if (!here.some((r) => !r.after)) return new Map();
  return out.set("copy.js", read("copy.js")).set("index.html", hostsPage(here));
}
