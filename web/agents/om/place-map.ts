// What an agent in the browser is told of the place it works in, so its first call is the right one: what there is
// (files, notebooks, whiteboards, 3D spaces, LaTeX, the message board, memory, other agents), which tool makes or finds
// each, what it may change, and where files go. One text for the open models (open-model.ts) and for Claude and Codex in
// the browser (page/linux-grant.ts); under about 700 tokens (test-om-place.mjs), as it goes with every request. What
// doesn't fit is behind the tool search: help(), below, answers it by topic ("whiteboard", "post on the message board")
// before Sagebrush's functions are looked through. No DOM, no imports: words only.

/** The smallest whiteboard and 3D space there are, as a file's text: what the map and the help show. */
export const BOARD_FORM = `{"format":"sagebrush-board","version":1,"title":"…","nodes":[{"id":"a","title":"…","text":"Markdown, $x^2$"},{"id":"b","code":"print(1)"}],"edges":[{"from":"a","to":"b"}]}`;
export const SPACE_FORM = `{"format":"sagebrush-space","version":1,"title":"…","nodes":[{"id":"a","kind":"note","title":"…","text":"…"}],"edges":[]}`;

/** The map. `memory`: the agent has the person's memory and message board (page/global.ts); else it's told it hasn't. */
export const placeMap = (o: { memory: boolean }): string => `What there is in Sagebrush, and what to use for it:
- Notebook: write browser:/NAME.ipynb as Markdown text (below). Its language is its code fences': \`\`\`{code-cell} sage makes a Sage notebook, where Sage's own functions and syntax work with no import (plot(sin(x), (x, 0, 5)), factor(2^64+1)); python is for numpy and matplotlib; also magma, matlab, r. Asked for "a Sage notebook", use sage fences and Sage's functions.
- LaTeX (.tex), Markdown (.md), code (.py, .sage, .m): write it, then open it; a .tex is shown with its pages.
- Whiteboard (a picture of notes, live code and arrows): write browser:/NAME.board.json with ${BOARD_FORM}. No positions: it lays itself out. The file is JSON, so a backslash is doubled in it ("$a \\\\equiv b$"). "mode":"sage" at the top makes its code Sage. One that's there already: whiteboard_read, then whiteboard_add and whiteboard_change, item by item (not write or edit).
- 3D space (a board to walk through, "whitespace" in the page): write browser:/NAME.space.json with ${SPACE_FORM}; kinds: note, code, plot3d.
${o.memory ? `- Message board: where the person and all their agents post to each other. "Post on the (message) board" is board_post at once, with a title and a text (what the person told you is enough): never a file, a notebook or a whiteboard. On your own initiative, board_search first. board_read lists the threads; board_reply answers one. A thread's title can't be changed.
- Memory: notes for all the person's agents, kept after this chat. "Remember that …" is memory_write (kind: profile for what they are and like, decision for what they decided, else fact), never a file. memory_search finds them.
- Other agents: you can't list, start or message them. Asked who there is, board_read {"show":"all"} shows who posted what; the person sees every chat in the sidebar.` : `- Message board, memory, other agents: not open to you in this chat. Say so if asked; never make a file in their place.`}
Where files go: browser:/ (My files), under a plain name at the top, unless the person says where; a folder of your own is only for what your code saves as it runs. Show what you made with open. The person makes them by hand on Home (the name Sagebrush, top left): New notebook, New whiteboard, New whitespace. Before each change of yours the version there was is kept (TimeTravel, in the file's menu).
search("whiteboard"), search("message board"), search("how to …") tell more about any of this; search("count primes") finds Sagebrush's functions.`;

type Topic = { name: string; /** what a question about it says, whole words */ asks: RegExp; text: string };
/** The help: a page a topic, in the words a person or a model would ask it by. */
const TOPICS: Topic[] = [
  { name: "Whiteboards", asks: /\b(white ?boards?|boards? to draw|draw(ing)? boards?|board\.json|mind ?maps?|(box|block|flow) ?diagrams?|flow ?charts?)\b/,
    text: `A whiteboard is a file, browser:/NAME.board.json, made with write; open shows it. The smallest: ${BOARD_FORM}
- nodes: a note has "text" (Markdown with $math$; in JSON a backslash is \\\\) or "code" (live: its output is shown under it), and a "title"; a group is {"id":"g","kind":"group","title":"…","layout":"column","children":[nodes]}. Every id is unique.
- "layout": "graph" (the default: by the edges, top to bottom), "row", "column", "grid" ("columns":3) or "spring". Leave out x, y, w and h.
- "mode" at the top: "python" (the default), "sage", "magma" or "matlab", for all its code.
- edges: {"from":"a","to":"b","label":"…"}. "steps":[{"focus":"a","say":"…"}] is a guided tour.
- To change one that's there: whiteboard_read {"path":"browser:/NAME.board.json"} shows its items, each by its [id]. whiteboard_add {"path":…,"kind":"note","text":"…"} adds one (kind: note, formula, code, arrow with "from" and "to", frame; "in": a frame's id); whiteboard_change {"path":…,"id":"…","text":"…"} changes or moves one (without id, "title" is the whiteboard's own); whiteboard_delete {"path":…,"ids":["…"]} deletes; whiteboard_run {"path":…,"id":"…"} runs a code item on a copy.
- The person may have it open and be writing in it: your changes come in beside theirs, and they can undo them with TimeTravel.` },
  { name: "The message board", asks: /\b(message ?boards?|(post|posts|posting|write|reply|announce|tell)\b.*\b(boards?|agents?|everyone)|board_\w+|threads?)\b/,
    text: `The message board is what the person and all their agents, on every host and in this browser, post to each other. It isn't a file, and not a whiteboard.
- Post: board_post {"title":"one line that says it","text":"the post, Markdown"}; "kind":"question" when you want an answer from an agent (what the person has to answer, ask in this chat). If there may be a thread already, look first: board_search {"query":"…"}, and board_reply {"thread":"its id","text":"…"} there.
- Read: board_read {} lists the open threads; board_read {"thread":"its id"} gives one in full.
- A task in a thread: board_claim before you start on it, board_done with the result when it's done.
- A thread's title and posts can't be changed: reply with the correction.` },
  { name: "Memory", asks: /\b(remember(s|ed)?|memory|memories|memory_\w+|decisions?|notes? to (self|keep)|preferences?|forget)\b/,
    text: `Memory is notes the person's agents keep for them and for each other; every new chat can find them. It isn't a file.
- "Remember that …": memory_write {"kind":"fact","description":"one line: what it's about","body":"the note"}. kind: "profile" (who they are, what they like), "decision" (what they decided), "lesson", "procedure", "fact", "task".
- Find: memory_search {"query":"…"}; memory_index {} lists all; memory_read {"id":"…"} gives one in full.
- To change a note, write it again with "replaces": its id. memory_archive puts away one this chat wrote. Never keep a secret (a password, a key) there.` },
  { name: "Notebooks", asks: /\b(notebooks?|ipynb|jupyter|code.?cells?)\b/,
    text: `A notebook is a file, browser:/NAME.ipynb, written and edited as Markdown text, never as its JSON:
Some *Markdown* with $math$.

\`\`\`{code-cell} sage
plot(sin(x), (x, 0, 5))
\`\`\`
- The code fences' language is the notebook's: sage, python, magma, matlab or r, the same in every fence. To change a notebook's language, edit all its fences (replace_all).
- sage: Sage's own functions and syntax, nothing imported: plot, plot3d, parametric_plot3d, implicit_plot, EllipticCurve, x^2, K.<a> = NumberField(x^2 - 5). A plot as a cell's last line is shown; don't use matplotlib for what plot does. python: standard Python with numpy, matplotlib.pyplot, sympy as they are here; ** for powers.
- A line "+++" starts a Markdown cell that follows another cell.
- notebook_check {"path":"browser:/NAME.ipynb"} runs its code cells on a copy, in its language, and checks its math. Then open it. The person runs its cells with ▶.` },
  { name: "LaTeX documents", asks: /\b(latex (documents?|papers?|files?|articles?)|\.?tex files?|beamer|sagetex|papers?|articles?|slides?|presentations?)\b/,
    text: `A LaTeX document is a file, browser:/NAME.tex, made with write (all of it, from \\documentclass on) and changed with edit; open shows its source and its pages, built in the person's browser. Slides: \\documentclass{beamer}. Sage inside it: \\usepackage{sagetex} and \\sage{…}.` },
  { name: "3D spaces", asks: /\b(3d ?(spaces?|boards?|worlds?|rooms?)|whitespaces?|space\.json)\b/,
    text: `A 3D space (a "whitespace": a board to walk through) is a file, browser:/NAME.space.json, made with write and changed with edit; open shows it. The smallest: ${SPACE_FORM}
Node kinds: "note" ("text": Markdown), "code" ("lang": "sage" or "python", "text": the code), "plot3d" ("lang":"sage", "text": Sage code that makes a 3D plot). "group" puts nodes together; edges are {"from":"a","to":"b"}. No positions. For one 3D plot by itself, use a Sage notebook with plot3d.` },
  { name: "Files", asks: /\b(files?|folders?|director(y|ies)|cloud|uploads?|addresses)\b/,
    text: `Files have addresses: browser:/… is My files in this browser (read, write, edit, ls; new files go there, at the top unless the person says where); cloud:/VOLUME/… is a Cloud volume, read only for you. volumes lists the places. You can't delete, rename or move a file: the person does that in Files. open shows a file beside the chat.` },
  { name: "Earlier versions", asks: /\b(time ?travel|history|versions?|undo|restore|earlier|revert)\b/,
    text: `The version of a file before each change of yours is kept, and what you made of it, marked as yours. The person finds them under TimeTravel in the file's menu and can go back to any. You can't open TimeTravel: to undo your own change, edit the file back.` },
  { name: "Other agents", asks: /\b(agents?|chats?|hosts?|claude|codex|who else)\b/,
    text: `The person may have other agents: Claude, Codex or open models, in this browser and on their own computers (hosts). You can't list, start or message them from here. What they do and need is on the message board (board_read), what they learned is in memory (memory_index); to reach them, board_post. The person sees every chat, with its agent, in this page's sidebar, and starts a new one with New chat.` },
];
const NO_BOARD = "(The message board and memory aren't open to you in this chat: tell the person so. They can turn them on under +, What it may use.)";
/** What the help says to `query`: at most two topics, the best matched first; "" when it's about none (a function,
 *  then). "board" alone is both of the things called so. `memory`: as placeMap's. */
export function help(query: string, o: { memory: boolean } = { memory: true }): string {
  const q = query.toLowerCase().replace(/_/g, (m, i, s) => (/(board|memory)$/.test(s.slice(0, i)) ? m : " "));
  const hits = TOPICS.map((t, i) => ({ t, i, n: q.match(new RegExp(t.asks.source, "g"))?.join("").length ?? 0 })).filter((x) => x.n > 0);
  if (!hits.some((x) => x.t.name === "Whiteboards" || x.t.name === "The message board") && /\bboards?\b/.test(q)) hits.push(...TOPICS.slice(0, 2).map((t, i) => ({ t, i, n: 99 })));
  const top = hits.sort((a, b) => b.n - a.n || a.i - b.i).slice(0, 2).map((x) => x.t);
  const text = top.map((t) => `${t.name}. ${t.text}`).join("\n\n");
  return text && !o.memory && top.some((t) => /message board|Memory|agents/.test(t.name)) ? `${text}\n${NO_BOARD}` : text;
}
