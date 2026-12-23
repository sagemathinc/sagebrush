// ci: web-browser/board-unit.1 order=15 runner=bun
// What a board's items hold (shown.ts): the texts shown as Markdown, the pictures, the code.  Every kind of item and every
// field the board format has (web/board-format.schema.json) is in the list below, each as what it is: one that is new
// fails here until it is put in the list, and in shown.ts if it is shown or run.  With bun:
//   bun web/board/test-shown.mjs
import { readFileSync } from "node:fs";
import { shownIn, typesetAnswer } from "./shown.ts";
import { cleanDoc } from "./doc.ts";

const fails = [];
let checks = 0;
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const schema = JSON.parse(readFileSync(new URL("../board-format.schema.json", import.meta.url), "utf8"));

// each part of the format: `md`, shown as Markdown; `picture`, a picture's name; `code`, run; `parts`, made of other parts;
// `plain`, none of these (shown as plain text, or not at all; a note's `preview` as its code's outputs are)
const PLACE = ["id", "kind", "color", "x", "y", "w", "h"];
const PAGE = { md: ["intro"], parts: ["nodes", "steps", "edges", "background", "slide"], plain: ["title", "layout", "columns", "direction"] };
const PARTS = {
  "": { ...PAGE, parts: [...PAGE.parts, "images", "pages"], plain: [...PAGE.plain, "format", "version", "mode", "engine", "seed", "tools", "refBase"] },
  BoardPage: { ...PAGE, plain: [...PAGE.plain, "id", "template", "uses"] },
  DocNote: { md: ["text", "detail"], picture: ["image"], code: ["code"], plain: [...PLACE, "title", "hideCode", "mode", "preview", "ref", "shape", "fit"] },
  DocGroup: { md: ["text"], parts: ["children"], plain: [...PLACE, "title", "layout", "columns", "direction"] },
  DocInk: { plain: ["id", "kind", "points", "size", "color", "opacity", "x", "y"] },
  DocSticker: { plain: ["id", "kind", "emoji", "icon", "color", "x", "y", "w"] },
  // (options: of a question answered by choosing; answer: of one answered with a text; hints: one it computes is code, run by its check)
  DocAsk: { md: ["text", "detail", "note", "answer"], code: ["check"], parts: ["options", "hints", "decide", "next"], plain: [...PLACE, "title", "input", "required", "min", "max", "step", "low", "high", "lines", "checkMs", "example", "attempts", "wrongAttempts", "result"] },
  AskChoice: { md: ["label"], plain: ["value"] },
  AskHintCode: { plain: ["code"] },
  AskNext: { plain: ["right", "wrong"] },
  AskDecide: { md: ["about"], plain: ["name", "next"] },
  DocStep: { md: ["say"], plain: ["focus"] },
  DocEdge: { plain: ["from", "to", "label", "hidden", "arrow", "line"] },
  PageBackground: { plain: ["color", "image"] },
  SlideRect: { plain: ["x", "y", "w", "h"] },
  ImageInfo: { plain: ["w", "h", "src"] },
};
const props = { "": schema.properties, ...Object.fromEntries(Object.entries(schema.$defs).filter(([, d]) => d.properties).map(([k, d]) => [k, d.properties])) };
check(Object.keys(props).sort().join() === Object.keys(PARTS).sort().join(), "the format's parts are the list's: " + Object.keys(props).filter((k) => !PARTS[k]).join());
for (const [part, fields] of Object.entries(props)) {
  const listed = Object.values(PARTS[part] ?? {}).flat();
  check(new Set(listed).size === listed.length && Object.keys(fields).sort().join() === listed.sort().join(), `${part || "the board"}: every field is in the list, once: ${Object.keys(fields).filter((f) => !listed.includes(f)).join()}`);
}
const KINDS = schema.$defs.DocNode.anyOf.map((r) => r.$ref.split("/").pop());

// a value for each field, its texts marked with their place ("$x$": a reader's own text is shown typeset if it has math)
const SPECIAL = {
  kind: { DocNote: "note", DocGroup: "group", DocInk: "ink", DocSticker: "sticker", DocAsk: "ask" }, input: { DocAsk: "text" }, x: 1, y: 1, w: 10, h: 10, points: [0, 0, 0.5], preview: { outputs: [{ output_type: "stream", name: "stdout", text: "$x$ preview" }], text: "$x$ preview", detail: "$x$ preview" },
};
const mark = (part, f) => `$x$ ${part}.${f}`;
const make = (part, over = {}) => ({ ...Object.fromEntries(Object.keys(props[part]).filter((f) => !PARTS[part].parts?.includes(f)).map((f) => { const s = SPECIAL[f], v = s && typeof s === "object" && !Array.isArray(s) && f !== "preview" ? s[part] : s; return [f, v ?? mark(part, f)]; })), ...over });
const ask = (over = {}) => make("DocAsk", { options: ["$x$ option", make("AskChoice"), { value: "$x$ value" }], hints: ["$x$ hint", make("AskHintCode")], decide: [make("AskDecide"), { name: "named-only" }], next: make("AskNext"), ...over });
const ITEMS = { DocNote: () => make("DocNote"), DocGroup: () => make("DocGroup", { children: [] }), DocInk: () => make("DocInk"), DocSticker: () => make("DocSticker"), DocAsk: () => ask() };
const HINT = "**Hint 1.** $x$ hint";
const EXPECT = {
  DocNote: { texts: ["$x$ DocNote.text", "$x$ DocNote.detail"], pictures: ["$x$ DocNote.image"], code: true }, DocGroup: { texts: ["$x$ DocGroup.text"], pictures: [], code: false }, DocInk: { texts: [], pictures: [], code: false }, DocSticker: { texts: [], pictures: [], code: false },
  DocAsk: { texts: ["$x$ DocAsk.text", "$x$ DocAsk.detail", "$x$ DocAsk.answer", "$x$ DocAsk.note", "$x$ AskDecide.about", "Named only", HINT], pictures: [], code: true },
};
const got = (nodes, more = {}) => { const s = shownIn({ nodes, ...more }); return JSON.stringify({ texts: [...s.texts].sort(), pictures: [...s.pictures].sort(), code: s.code }); };
const want = (...xs) => JSON.stringify({ texts: xs.flatMap((x) => x.texts).sort(), pictures: xs.flatMap((x) => x.pictures).sort(), code: xs.some((x) => x.code) });
for (const k of KINDS) {
  check(ITEMS[k] && EXPECT[k], `a kind of item not in the list: ${k}`);
  if (!ITEMS[k]) continue;
  check(got([ITEMS[k]()]) === want(EXPECT[k]), `${k}: ${got([ITEMS[k]()])}`);
  // (in a group, and on a page)
  check(got([make("DocGroup", { children: [make("DocGroup", { children: [ITEMS[k]()] })] })]) === want(EXPECT.DocGroup, EXPECT.DocGroup, EXPECT[k]), `${k}, in groups`);
  check(got(undefined, { pages: [{ nodes: [] }, make("BoardPage", { nodes: [ITEMS[k]()], steps: [make("DocStep")], edges: [make("DocEdge")], background: make("PageBackground"), slide: make("SlideRect") })] }) === want({ texts: ["$x$ BoardPage.intro", "$x$ DocStep.say"], pictures: [], code: false }, EXPECT[k]), `${k}, on a page`);
}
check(got([], make("", { nodes: [], steps: [make("DocStep")], images: { code: make("ImageInfo") } })) === want({ texts: ["$x$ .intro", "$x$ DocStep.say"], pictures: [], code: false }), "a board's own fields, a picture named code among them, hold no code");

// a question by how it is answered, and with no check
const texts = (a) => shownIn({ nodes: [a] }).texts;
for (const input of schema.$defs.DocAsk.properties.input.enum) {
  const t = texts(ask({ input }));
  check(["$x$ option", "$x$ AskChoice.label", "$x$ value"].every((o) => t.includes(o) === ["check", "radio", "choice"].includes(input)), `${input}: its options are shown if it is answered by choosing`);
  check(t.includes("$x$ DocAsk.answer") === (input === "text") && t.includes("$x$ DocAsk.note"), `${input}: its answer is shown typeset if it is a text; its reader's own words always`);
}
const unchecked = shownIn({ nodes: [ask({ check: undefined })] });
check(!unchecked.code && !unchecked.texts.includes(HINT), "with no check, a question runs nothing and shows no hint");
check(shownIn({ nodes: [{ id: "q", kind: "ask", input: "text", answer: "4", check: "answer == '4'" }] }).code, "a question's check alone is code");
check(!typesetAnswer("no math") && !typesetAnswer("$x$" + "a".repeat(10_000)) && typesetAnswer("$x$"), "a reader's own text is shown typeset if it has math and is within an answer's length");
// (an answer's field of one line has no line breaks: what it shows then)
const lines = "$x$\n\r\n    ![a](https://a.example/p.png)";
check(texts({ id: "q", kind: "ask", input: "text", answer: lines, note: lines }).join("|") === "$x$    ![a](https://a.example/p.png)|" + lines, "an answer of one line is read as its field holds it; the reader's own words as they are");
check(texts({ id: "q", kind: "ask", input: "text", lines: 3, answer: lines }).join() === lines, "...and one of several lines as it is");
// (a board with pages: what is on them, and the document's own intro on the first, if that has none)
const both = (page) => got([ITEMS.DocNote(), ITEMS.DocAsk()], { intro: "own", steps: [make("DocStep")], pages: [page, { intro: "second" }] });
check(both({ nodes: [] }) === want({ texts: ["own", "second"], pictures: [], code: false }), "a board with pages shows none of the document's own items: " + both({ nodes: [] }));
check(both({ intro: "first" }) === want({ texts: ["first", "second"], pictures: [], code: false }), "...nor its intro, if the first page has one");
// (a document as it is read)
const cleaned = shownIn(cleanDoc({ format: "sagebrush-board", version: 1, nodes: [{ id: "a", kind: "code", code: "1" }, { id: "b", image: "code" }], images: { code: { w: 1, h: 1 } } }));
check(cleaned.code && [...cleaned.pictures].join() === "code", "a document as it is read");
console.log(fails.length ? `FAIL (${fails.length} of ${checks})\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
