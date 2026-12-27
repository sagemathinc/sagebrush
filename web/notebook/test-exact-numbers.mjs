// ci: web-runner order=611 runner=bun
// A notebook file's numbers that JSON doesn't keep (src/exact-json.ts, #2891 finding 3): read, noted beside their values,
// and written back as they were by every writer; a note whose value changed dropped; never a note in a written file.
//   bun web/notebook/test-exact-numbers.mjs
import { fromFile, toIpynb } from "./ipynb.js";
import { fromNbformat } from "./nbformat.js";
import { NOTES_MAX, attachmentNotes, exactAttachments, exactNotebook, parseExact, parseNotebook, stringifyExact, unmark, withAttachmentNotes, withAttachments, withMark } from "../../src/exact-json.ts";
import { Counter, notebookBytes, notebookSlices, sizes } from "../workspace/export/stream";
import { published } from "../share-client/versions";
import { docOfRecords, exactRecords3, fromRecords, notebookCodec, recordsOf, toRecords } from "./history.js";
import { ipynbObject } from "../workspace/file-bytes";

let checks = 0;
const fails = [], J = JSON.stringify;
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(`${what} ${(J(detail) ?? "").slice(0, 400)}`); };
const same = (got, want, what) => check(J(got) === J(want), what, { got, want });

const file = (n, more = "") => `{
 "cells": [
  {
   "cell_type": "code",
   "id": "a",
   "metadata": {
    "k": ${n}
   },
   "source": [
    "x"
   ],
   "execution_count": 1,
   "outputs": [
    {
     "output_type": "display_data",
     "metadata": {
      "m": ${n}
     },
     "data": {
      "application/json": {
       "a/b~c": [
        1,
        ${n},
        "${n}"
       ]
      }
     }
    }
   ]
  }
 ],
 "metadata": {
  "w": ${n},
  "kernelspec": {
   "name": "python3",
   "display_name": "Python 3",
   "language": "python"
  },
  "language_info": {
   "name": "python"
  }
 },
 "nbformat": 4,
 "nbformat_minor": 5
}`;
const open = (t) => fromFile("a.ipynb", t), clone = (d) => JSON.parse(J(d));
const pace = () => ({ signal: new AbortController().signal, breathe: async () => {}, stopped: () => { throw new Error("cancelled"); } });
async function exported(doc) {
  let s = "";
  const dec = new TextDecoder();
  for await (const b of notebookSlices(doc, ipynbObject, pace())) s += dec.decode(b, { stream: true });
  const n = await notebookBytes(doc, ipynbObject, pace(), new Counter(1e9, () => { throw new Error("over"); }));
  return { s: s + dec.decode(), n };
}

const NUMBERS = { NaN: null, Infinity: null, "-Infinity": null, "1e400": null, "-1.5E+999": null, "9007199254740993": 9007199254740992, "-9007199254740995": -9007199254740996,
  "123456789012345678901234567890": 1.2345678901234568e29, "1e+16": 1e16, "12345678901234567890.5": 12345678901234567890.5, "123456789012345.67E3": 123456789012345670, "1.5E300": 1.5e300 };
for (const [n, value] of Object.entries(NUMBERS)) {
  const t = file(n), doc = open(t), c = doc.cells[0];
  same([doc.metadata.w, c.metadata.k, c.outputs[0].metadata.m, c.outputs[0].data["application/json"]["a/b~c"]], [value, value, value, [1, value, n]], `${n}: read as ${value}`);
  same(c.outputs[0].metadata.sagebrush.numbers, { '["metadata","m"]': n, '["data","application/json","a/b~c","1"]': n }, `${n}: noted in its output`);
  same([c.metadata.sagebrush.numbers, doc.metadata.sagebrush.numbers], [{ '["metadata","k"]': n }, { '["metadata","w"]': n }], `${n}: ...its cell and the notebook`);
  check(toIpynb(doc) === t, `${n}: written back as it was, no note in the file`, toIpynb(doc));
  // (a document kept in a store or synced is a copy, through JSON or a structured clone)
  check(toIpynb(clone(doc)) === t && toIpynb(structuredClone(doc)) === t, `${n}: ...from a stored copy`);
  for (const [chunk, piece] of [[256 * 1024, 64 * 1024], [7, 3]]) {
    sizes(chunk, piece);
    const { s, n: bytes } = await exported(clone(doc));
    check(s === t && bytes === new TextEncoder().encode(t).length, `${n}: the workspace's export writes the same, and measures it (${chunk})`, s);
  }
  sizes(256 * 1024, 64 * 1024);
  same(open(toIpynb(doc)), doc, `${n}: read again, the same document`);
  check(toIpynb({ mode: "python", ...fromNbformat(parseNotebook(t)) }) === t, `${n}: through the workspace's writes`);
  check(stringifyExact(parseExact(t), 1) === t, `${n}: read and written in one place`);
}

// changed since: the value written, the others' notes kept
{
  const doc = open(file("NaN")), c = doc.cells[0];
  c.outputs[0].data["application/json"]["a/b~c"] = [1, 7, null];
  c.metadata.k = "x";
  delete c.outputs[0].metadata.m;
  const j = parseExact(toIpynb(doc));
  same([j.cells[0].metadata, j.cells[0].outputs[0].metadata, j.cells[0].outputs[0].data["application/json"]], [{ k: "x" }, {}, { "a/b~c": [1, 7, null] }], "a changed value: written as it is now");
  check(/"w": NaN/.test(toIpynb(doc)), "...another's note kept");
  c.outputs = [{ output_type: "display_data", metadata: {}, data: { "application/json": { "a/b~c": [1, null] } } }];
  check(!/NaN/.test(J(JSON.parse(toIpynb({ ...doc, metadata: {} })).cells)), "the cell run again, null in the same place: null");
}

// many: each part's text once, and written back
for (const k of [NOTES_MAX, NOTES_MAX + 1, 50000]) {
  const t = stringifyExact(parseExact(`{"cells":[{"cell_type":"code","id":"a","metadata":{},"source":["x"],"execution_count":1,"outputs":[{"output_type":"display_data","metadata":{},"data":{"application/json":{"v":[${Array(k).fill("NaN").join()}],"s":"\\u2028\\"NaN\\""},"text/plain":["${"p".repeat(1000)}"]}}]}],"metadata":{"kernelspec":{"name":"python3"},"language_info":{"name":"python"}},"nbformat":4,"nbformat_minor":5}`), 1);
  const doc = open(t), notes = doc.cells[0].outputs[0].metadata.sagebrush.numbers;
  check(Object.keys(notes).length === (k > NOTES_MAX ? 1 : k), `${k} in an output: ${k > NOTES_MAX ? "its text once" : "one by one"}`, Object.keys(notes).length);
  check(J(notes).length < 60 * NOTES_MAX + t.length, `${k}: the notes no larger than the file`, J(notes).length);
  check(toIpynb(clone(doc)) === t && (await exported(clone(doc))).s === t, `${k}: written back`);
  const v = doc.cells[0].outputs[0].data["application/json"].v;
  v[3] = 1;
  const w = toIpynb(doc), now = JSON.parse(w.replaceAll(/\bNaN\b(?!\\")/g, "null")).cells[0].outputs[0].data["application/json"].v;
  check(now[3] === 1 && w.split(/^ *NaN,?$/m).length === k, `${k}: one changed, written as it is now, and every other as it was`, w.split(/^ *NaN,?$/m).length);
  v.shift();
  check(k <= NOTES_MAX || !/^ *NaN,?$/m.test(toIpynb(doc)), `${k}: one taken out of the list: the others' places aren't theirs any more, their values`);
}

// notes not made by reading: a file's own aren't notes; one that doesn't fit, or says another value, changes nothing
{
  const own = file("NaN").replace('"m": NaN', '"m": 5, "sagebrush": {"numbers": {"/metadata/m": "6"}, "x": 1}');
  same(open(own).cells[0].outputs[0].metadata, { m: 5, sagebrush: { x: 1, numbers: { '["data","application/json","a/b~c","1"]': "NaN" } } }, "a file's own `numbers`: not a note");
  const base = open(file("1")), o = base.cells[0].outputs[0], plain = toIpynb(base);
  const M = '["metadata","m"]';
  for (const numbers of [{ [M]: "NaN" }, { [M]: "2" }, { '["metadata","zz"]': "NaN" }, { '["metadata","m","x","y"]': "NaN" }, { '["output_type"]': "NaN" }, { '["output_type","0"]': "\"d\"" }, { "": "NaN" }, { "[]": "NaN" }, { "/metadata/m": "NaN" }, { [M]: 'NaN, "x": 1' },
    { [M]: "NaN:" }, { [M]: "-Infinity :" }, { [M]: "" }, { [M]: 3 }, { [M]: null }, { '["metadata","__proto__","x"]': "NaN" }, { '["__proto__"]': "{}" }, { '["data","application/json","a/b~c","length"]': "NaN" }, "text", null, 0, [1]]) {
    o.metadata = { m: 1, sagebrush: { numbers } };
    check(toIpynb(base) === plain && Object.prototype.x === undefined, `a note that isn't one: ignored, and never written (${J(numbers)})`, toIpynb(base));
  }
}

// what isn't JSON, nor Python's, is still refused; and the marks can't be written in a file
for (const bad of ["{NaN::1}", "{NaN: :1}", '{"a":1,Infinity::2}', "[NaN:]", '{"a":NaN:,"b":1}', '{"a":-Infinity:}', "{NaN: 1}", "{NaN :1}", "[NaN\u00a0]", "[NaN", "NaN NaN", '[1NaN]', '[NaN"x"]', '{"a": NaN 1}', "[-NaN]", "[NaNa]", "[NaN", '["NaN]', '{"a" NaN}', "[+Infinity]", "[nan]", '{"cells": [], "x": -}'])
  check((() => { try { parseExact(bad); return false; } catch { return true; } })(), `refused: ${bad}`);
for (const bad of ["{12345678901234567890: 1}", "{1e400 :1}", "[12345678901234567890.]", "[012345678901234567890]", "[1.2.3e400]", "[1e400 1]", "[+1e400]", "[.5e400]", "[1e400e]", "[12345678901234567890-1]", "[- 1e400]", "[1e400\u00a0]"])
  check((() => { try { parseExact(bad); return false; } catch { return true; } })(), `refused: ${bad}`);
// (a number JSON writes as it is, or with the same value and within 2^53, as before: no note)
for (const n of ["0", "-0", "1.0", "1e5", "1E-400", "0.1234567890123456789", "9007199254740991", "9007199254740992", "10000000000000000", "1.5e+300", "1e+21", "1.2345678901234567e-7", "123456789012345680000"])
  check(!/"numbers"/.test(J(parseNotebook(file(n)))) && toIpynb(open(file(n))) === file(J(JSON.parse(n))).replaceAll(`"${J(JSON.parse(n))}"`, `"${n}"`), `${n}: no note, written as before`, toIpynb(open(file(n))).slice(0, 200));
for (const s of ["9007199254740993", "1e400", "NaN", 'a "NaN" b', "\\", '\\"', "[NaN, Infinity]", "\\\\\"NaN", "a\\"]) same(parseExact(J([s, 1]).replace(/1\]$/, "NaN]"))[0], s, `a text is never a number: ${J(s)}`);
// where a note goes, and doesn't
{
  const nb = (outputs, metadata = {}) => stringifyExact(parseExact(`{"cells":[{"cell_type":"code","id":"a","metadata":{},"source":["x"],"execution_count":1,"outputs":[${outputs}]},{"cell_type":"code","id":"b","metadata":{},"source":["y"],"execution_count":null,"outputs":[]}],"metadata":{"w":[NaN],"kernelspec":{"name":"python3","display_name":"Python 3","language":"python"},"language_info":{"name":"python"}},"nbformat":4,"nbformat_minor":5}`), 1);
  const kept = async (what, outputs) => {
    const t = nb(outputs), doc = clone(open(t)), w = toIpynb(doc);
    check(w === t && (await exported(doc)).s === t, what, w.slice(0, 600));
    return doc.cells[0].outputs[0];
  };
  await kept("a stream's metadata", '{"output_type":"stream","name":"stdout","metadata":{"k":NaN},"text":["hi"]}');
  const items = Array.from({ length: 150 }, (_, i) => `"m${i}":{"v":NaN}`).join();
  const o = await kept("150 parts with one each", `{"output_type":"display_data","metadata":{},"data":{${items}}}`);
  same(Object.keys(o.metadata.sagebrush.numbers), ['["data"]'], "...noted once");
  const long = "k".repeat(20000), many = await kept("50 numbers under a 20,000-character key", `{"output_type":"display_data","metadata":{},"data":{"application/json":{"${long}":[${Array(50).fill("NaN").join()}]}}}`);
  check(J(many.metadata).length < 3 * long.length, "...their paths not repeated", J(many.metadata).length);
  const deep = 3000, t0 = performance.now();
  await kept("one nested 3,000 deep", `{"output_type":"display_data","metadata":{},"data":{"application/json":${"[".repeat(deep)}NaN${"]".repeat(deep)}}}`);
  check(performance.now() - t0 < 5000, "...in good time", performance.now() - t0);
  // (metadata that isn't an object: left as it is, with no note)
  same(JSON.parse(toIpynb(open(nb('{"output_type":"display_data","metadata":[1,NaN],"data":{}}'))).replace(/NaN/g, "7")).cells[0].outputs[0].metadata, [1, null], "metadata that is a list");
  // (a raw or Markdown cell's attachments; one replaced since: as it is now)
  for (const type of ["raw", "markdown"]) {
    const t = nb('{"output_type":"display_data","metadata":{},"data":{}}').replace(/"cells": \[/, `"cells": [{"cell_type":"${type}","id":"att","metadata":{"tags":["t"]},"source":["x"],"attachments":{"a.json":{"application/json":{"id":9007199254740993,"x":NaN}}}},`);
    const d = clone(open(t)), w = toIpynb(d), e = await exported(d);
    check(/"id": 9007199254740993,\s*"x": NaN/.test(w) && !w.includes('"numbers"') && w.includes('"tags"') && e.s.includes("9007199254740993") && !e.s.includes('"numbers"'), `a ${type} cell's attachments`, w.slice(0, 600));
    d.cells[0].attachments["a.json"]["application/json"].id = 5;
    check(/"id": 5,\s*"x": NaN/.test(toIpynb(d)), "...one changed since: as it is now", toIpynb(d).slice(0, 600));
  }
  // (a `sagebrush` that can't hold the notes: kept, exactly, beside them)
  for (const sb of ["5", '"x"', "{}", "null", "[]", "[NaN,1]", "false", "[9007199254740993]"]) for (const items of ['"k":9007199254740993', Array.from({ length: 150 }, (_, i) => `"k${i}":9007199254740993`).join()])
    await kept(`sagebrush ${sb} (${items.length})`, `{"output_type":"display_data","metadata":{"sagebrush":${sb},${items}},"data":{"application/json":[9007199254740993,NaN]}}`);
  // (more than are noted one by one, and another part of the same metadata taken out or changed)
  {
    const ks = Array.from({ length: 101 }, (_, i) => `"k${i}":9007199254740993`).join();
    const cell = (md) => stringifyExact(parseExact(`{"cells":[{"cell_type":"code","id":"a","metadata":${md},"source":["x"],"execution_count":1,"outputs":[]}],"metadata":{"kernelspec":{"name":"python3","display_name":"Python 3","language":"python"},"language_info":{"name":"python"}},"nbformat":4,"nbformat_minor":5}`), 1);
    for (const [md, what] of [[`{${ks},"sagebrush":{"ms":1}}`, "101 numbers and a run time"], ['{"sagebrush":{"ms":9007199254740993}}', "a run time past 2^53"], [`{${ks},"sagebrush":{"ms":NaN}}`, "a run time that is NaN"]]) {
      const w = toIpynb(clone(open(cell(md))));
      check(w === cell(md), `cell metadata with ${what}`, w.slice(0, 600));
    }
    const doc = open(cell(`{${ks},"tags":["a"]}`));
    doc.cells[0].metadata.tags.push("b");
    delete doc.cells[0].metadata.k5;
    check(toIpynb(doc).split("9007199254740993").length === 101 && /"b"/.test(toIpynb(doc)) && !/k5"/.test(toIpynb(doc)), "...a tag added, a key taken out: every other number as it was");
  }
  // (another's notes, any number of them, each fitting: only as many looked at as are ever made)
  const list = Array(20000).fill(1), base = open(nb(`{"output_type":"display_data","metadata":{},"data":{"x":${J(list)}}}`)), out = base.cells[0].outputs[0], plain = toIpynb(base);
  for (const numbers of [Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`["data",${" ".repeat(i)}"x"]`, J(list)])), "x".repeat(1e5)]) {
    out.metadata = { sagebrush: { numbers } };
    // (counted, not timed: each note looked at has its path read)
    const parse = JSON.parse;
    let read = 0, w;
    JSON.parse = (text, ...more) => { if (Object.hasOwn(numbers, text)) read++; return parse(text, ...more); };
    try { w = toIpynb(base); } finally { JSON.parse = parse; }
    check(w === plain && read > 0 && read <= 101, "a great many notes that aren't ours: a hundred and one looked at, at most", read);
  }
  // (the notebook's own numbers, once for the export, not once for each cell)
  const big = open(nb("").replace("NaN", `NaN, ${J("x".repeat(50))}`)), md = big.metadata;
  let reads = 0;
  await exported({ ...big, cells: Array(50).fill(big.cells[1]), get metadata() { reads++; return md; } });
  check(reads < 10, "exported: the notebook's metadata gone through once", reads);
}
// as the workspace's shell shows a notebook: the numbers, no notes
{
  const w = open(file("NaN")), t = unmark(J(exactNotebook(w)));
  check(!t.includes("numbers") && (t.match(/:NaN|,NaN/g) ?? []).length === 4 && exactNotebook(null) === null && J(exactNotebook({ cells: [1, null, { x: 2 }] })) === '{"cells":[1,null,{"x":2}]}', "shown with its numbers", t);
}
// (nbformat 3: its cells' and the notebook's metadata, and JSON kept as text in an output)
{
  const doc = open('{"nbformat":3,"nbformat_minor":0,"metadata":{"w":NaN},"worksheets":[{"cells":[{"cell_type":"code","language":"python","input":"x","metadata":{"k":Infinity},"outputs":[]}]}]}');
  const j = parseExact(toIpynb(doc));
  check(/"w": NaN/.test(toIpynb(doc)) && /"k": Infinity/.test(toIpynb(doc)) && j.nbformat === 4, "nbformat 3: kept", toIpynb(doc));
  // (an output's metadata by its new keys, and by the page's reader as by the workspace's writes)
  for (const type of ["display_data", "pyout"]) for (const more of ["", "," + Array.from({ length: 101 }, (_, i) => `"n${i}":NaN`).join()]) {
    const t = `{"nbformat":3,"nbformat_minor":0,"metadata":{},"worksheets":[{"cells":[]},{"cells":[{"cell_type":"code","language":"python","input":"x","metadata":{},"outputs":[{"output_type":"${type}","text":"t","metadata":{"png":{"k":9007199254740993,"m":NaN${more}},"other":Infinity}}]}]}]}`;
    for (const [how, d] of [["read", open(t)], ["written", { mode: "python", ...fromNbformat(parseNotebook(t)) }]]) {
      const w = toIpynb(clone(d));
      check(/"image\/png": \{\s*"k": 9007199254740993,\s*"m": NaN/.test(w) && w.split("NaN").length === (more ? 103 : 2) && /"other": Infinity/.test(w) && !/numbers|worksheets/.test(w), `nbformat 3's ${type}, ${how}${more && ", many"}: its metadata's numbers`, w.slice(0, 700));
    }
  }
}
// (nbformat 3: a short key's value is the one kept, its numbers too, whichever comes first; #22850, #22851. The metadata
// wanted is nbformat 5.10.4's)
{
  const N = "9007199254740993", many = Array.from({ length: 100 }, (_, i) => `"n${i}":${N}`).join();
  for (const [md, want] of [
    ['"image/png":{"m":Infinity},"png":{"m":NaN}', '{"image/png":{"m":NaN}}'],
    ['"png":{"m":NaN},"image/png":{"m":Infinity}', '{"image/png":{"m":NaN}}'],
    [`"image/png":{"m":${N}},"png":{"m":1}`, '{"image/png":{"m":1}}'],
    [`"image/png":{"m":${N}},"png":{"m":9007199254740992}`, '{"image/png":{"m":9007199254740992}}'],
    [`"png":{"m":NaN},${many}`, `{${many},"image/png":{"m":NaN}}`],
    [`"image/png":{"m":Infinity},${many},"png":{"m":NaN}`, `{"image/png":{"m":NaN},${many}}`],
    [`"png":{"m":NaN},"a\\"],{b":["}",{"png":${N}}],${many}`, `{"a\\"],{b":["}",{"png":${N}}],${many},"image/png":{"m":NaN}}`],
  ]) {
    const t = `{"nbformat":3,"nbformat_minor":0,"metadata":{},"worksheets":[{"cells":[{"cell_type":"code","language":"python","input":"x","metadata":{},"outputs":[{"output_type":"display_data","text":"t","metadata":{${md}}}]}]}]}`;
    for (const [how, d] of [["read", open(t)], ["written", { mode: "python", ...fromNbformat(parseNotebook(t)) }]])
      same(stringifyExact(parseExact(toIpynb(clone(d))).cells[0].outputs[0].metadata), want, `nbformat 3, ${how}: ${md.slice(0, 60)}`);
  }
}
// (a file's `sagebrush` that isn't Sagebrush's: kept as it is, the notebook's (#22849) and, with a run time, a cell's)
for (const sb of ["9007199254740993", "NaN", '"x"', "{}", "null", "[1,NaN]", "0", "false", '{"own":NaN}']) for (const more of ["", ',"k":9007199254740993']) {
  const t = (n) => `{"cells":[{"cell_type":"code","id":"a","metadata":{"sagebrush":${sb}${more}},"source":[],"execution_count":null,"outputs":[]}],"metadata":{"sagebrush":${n}${more},"language_info":{"name":"python"}},"nbformat":4,"nbformat_minor":5}`;
  const doc = clone(open(t(sb))), text = (v) => stringifyExact(v.metadata.sagebrush);
  const w = parseExact(toIpynb(doc)), x = parseExact((await exported(doc)).s);
  same([text(w), text(x), text(w.cells[0])], [sb, sb, sb], `the notebook's sagebrush ${sb}${more}`);
  doc.cells[0].ms = 7;
  same(text(parseExact(toIpynb(doc)).cells[0]), sb === '{"own":NaN}' ? '{"own":NaN,"ms":7}' : sb, `a cell's sagebrush ${sb}${more}, run`);
  same(text(parseExact(toIpynb({ ...doc, mode: "cpython" }))), sb === '{"own":NaN}' ? '{"own":NaN,"mode":"cpython"}' : '{"mode":"cpython"}', `the notebook's sagebrush ${sb}${more}, a runtime chosen`);
}
// (a mark of Sagebrush's put in a `sagebrush` of the file's that can't hold one (#23333): the file's own noted beside it, also
// in the file written, and as it was once no mark is left, whichever goes first, also after a save and an open between.  An object that is itself like that note is noted whole; one with more numbers than
// are noted one by one holds the mark)
const MANY = `{"v":[${Array(NOTES_MAX + 1).fill("9007199254740993")}]}`, LIKE = ['{"replaced":"3"}', '{"replaced":"null"}', '{"replaced":"{}"}', JSON.stringify({ replaced: '{"replaced":"3"}' })];
for (const sb of [MANY, ...LIKE, '{"replaced":"3","a":1}', '{"replaced":"{\\"a\\":1}"}', '"x"', "3", "null", "{}", "[]", "[1,NaN]", "false", "9007199254740993", '"a\\"}"', undefined, '{"own":NaN}', '{"replaced":{"a":1}}', '{"replaced":"no JSON"}']) for (const more of ["", '"k":9007199254740993']) for (const between of [false, true]) {
  const md = [sb && `"sagebrush":${sb}`, more].filter(Boolean).join(), what = `marks beside the file's own ${sb?.slice(0, 60)} (${more}${between ? ", saved between" : ""})`;
  const t = `{"cells":[{"cell_type":"code","id":"a","metadata":{${md}},"source":[],"execution_count":null,"outputs":[]}],"metadata":{},"nbformat":4,"nbformat_minor":5}`;
  let doc = clone(open(t));
  const text = () => stringifyExact(parseExact(toIpynb(doc)).cells[0].metadata), its = JSON.stringify;
  const set = (k, v) => { const c = doc.cells[0], was = its(c.metadata), next = withMark(c.metadata, k, v); check(its(c.metadata) === was, "withMark leaves what it is given as it was"); if (next) c.metadata = next; else delete c.metadata; if (between) doc = clone(open(toIpynb(doc))); };
  const first = text();
  same(first, `{${md}}`, `${what}: opened`);
  set("failed", true);
  const marked = parseExact(toIpynb(doc)).cells[0].metadata.sagebrush, holds = sb?.startsWith("{") && sb !== "{}" && !LIKE.includes(sb);
  same([marked.failed, holds || sb === undefined ? undefined : marked.replaced], [true, holds ? undefined : sb], `${what}: the mark and the file's own, both in the file`);
  if (holds) same(stringifyExact(marked), sb.slice(0, -1) + ',"failed":true}', `${what}: an object holds the mark itself`);
  set("manual", true); set("failed", undefined);
  same(parseExact(toIpynb(doc)).cells[0].metadata.sagebrush.manual, true, `${what}: one mark of two gone`);
  set("failed", undefined); set("manual", undefined);
  same(text(), first, `${what}: no mark left`);
}
// (Sagebrush's own note of a runtime goes with it)
same("sagebrush" in JSON.parse(toIpynb(open('{"cells":[],"metadata":{"sagebrush":{"mode":"cpython"},"kernelspec":{"name":"python3","language":"python"}},"nbformat":4,"nbformat_minor":5}').mode === "cpython" ? { mode: "python", cells: [], metadata: { sagebrush: { mode: "cpython" } } } : { cells: [] })).metadata, false, "no runtime left: no note");
// a cell's attachments put in another cell: their numbers with them, that cell's own metadata as it was, neither changed
for (const [n, md] of [["9007199254740993", '{"k":1e400}'], ["NaN", '{"sagebrush":"x"}'], ["9007199254740993", '{"sagebrush":{"a":NaN},"t":1}'], ["1", "{}"], ["1e400", "[1]"]]) for (const count of [1, NOTES_MAX + 1]) {
  const file = (m, a) => `{"cells":[{"cell_type":"raw","id":"a","metadata":${m},"source":[]${a}}],"metadata":{},"nbformat":4,"nbformat_minor":5}`, att = `{"a":{"application/json":{"v":[${Array(count).fill(n)}]}}}`;
  const from = open(file('{"w":NaN}', `,"attachments":${att}`)).cells[0], to = open(file(md, "")).cells[0], was = J([from, to]);
  const got = { id: "a", type: "raw", code: "", ...withAttachments(to.metadata, exactAttachments(from)) }, t = stringifyExact(parseExact(toIpynb({ mode: "python", cells: [clone(got)] })).cells[0]);
  const plainMd = md === "[1]"; // (metadata that can't hold a note: the values alone)
  check(t.includes(`"metadata":${md}`) && t.includes(`"attachments":${plainMd ? att.replaceAll(n, "null") : att}`) && !J(got).includes("sagebrush-number-") && J([from, to]) === was, `attachments with ${count} of ${n} put beside ${md}`, t);
}
same(exactAttachments({ attachments: {} }), null, "no attachments: none");
// a version's notes: none said to be none only where a number could have been changed; and put in place of the cell's own
same([1, 2 ** 53, -9.1e15, null, "9007199254740993", 1.5].map((v) => attachmentNotes({ attachments: { a: { "application/json": [v] } } })), [null, {}, {}, {}, null, null], "a version's notes");
same(withAttachmentNotes({ id: "a", attachments: { a: 2 ** 53 }, numbers: {} }, { t: 1, sagebrush: { numbers: { '["attachments","a"]': "9007199254740993" } } }), { id: "a", attachments: { a: 2 ** 53 }, metadata: { t: 1 } }, "a version without notes: the cell's go");
same(withAttachmentNotes({ id: "a", attachments: { a: 2 ** 53 }, numbers: {} }), { id: "a", attachments: { a: 2 ** 53 } }, "...and no metadata made");
// …of one from before versions said it, nothing is known: the cell's stay where the value is still that one
same(withAttachmentNotes({ id: "a", attachments: { a: 2 ** 53, b: 2 ** 53 + 2 }, numbers: null }, { sagebrush: { numbers: { '["attachments","a"]': "9007199254740993", '["attachments","b"]': "9007199254740993" } } }), { id: "a", attachments: { a: 2 ** 53, b: 2 ** 53 + 2 }, metadata: { sagebrush: { numbers: { '["attachments","a"]': "9007199254740993" } } } }, "a version that says nothing of notes: the cell's stay");
// …as such a version comes from the history: said to say nothing, and the same record again
{
  const was = [{ type: "settings", kernel: "python3" }, { type: "cell", id: "a", pos: 0, input: "", cell_type: "raw", attachments: { a: { "application/json": 2 ** 53 } } }];
  same([docOfRecords(was).cells[0].numbers, recordsOf(docOfRecords(was))], [null, was], "a version that says nothing of notes, read and written again");
}
// two versions merged: a cell's attachments and their numbers' notes as one, in the page's merge and in the history's own
{
  const LIST = Array.from({ length: 100 }, (_, i) => `${223456789012345678n + 100n * BigInt(i)}`);
  const cell = (x, more = "") => open(`{"cells":[{"cell_type":"raw","id":"a","metadata":{},"source":[],"attachments":{"id":{"application/json":${x}}${more}}}],"metadata":{},"nbformat":4,"nbformat_minor":5}`);
  const ids = (d) => [...toIpynb(d).matchAll(/\d{16,}|null|1e400/g)].map((m) => m[0]);
  const list = `,"list":{"application/json":[${LIST.join()}]}`;
  for (const [what, base, a, b, want] of [
    ["replaced on both sides, one by a number of the same double", cell("123456789012345678"), cell("223456789012345678"), cell("123456789012345679"), ["123456789012345679"]],
    ["the same, the other way", cell("123456789012345678"), cell("123456789012345679"), cell("223456789012345678"), ["223456789012345678"]],
    ["changed on one side to the double itself, a hundred more added on the other", cell("123456789012345678"), cell("123456789012345680"), cell("123456789012345678", list), ["123456789012345680", ...LIST]],
    ["the same, the other way", cell("123456789012345678"), cell("123456789012345678", list), cell("123456789012345680"), ["123456789012345680", ...LIST]],
    ["null for 1e400 on one side, a name added on the other", cell("1e400"), cell("null"), cell("1e400", ',"b":{"application/json":1}'), ["null"]],
  ]) {
    same(ids(docOfRecords(exactRecords3(recordsOf(base), recordsOf(a), recordsOf(b)))), want, `merged: ${what}`);
    same(ids(fromRecords(notebookCodec.merge3(toRecords(base), toRecords(a), toRecords(b)))), want, `...as concurrent versions: ${what}`);
    const r = recordsOf(a); same(exactRecords3(recordsOf(base), r, recordsOf(base)), r, `...changed on one side only, it is as that side has it: ${what}`);
  }
}
// the Share dialog's "what changed", from a published file with such numbers
{
  const t = file("NaN"), bytes = (s) => new TextEncoder().encode(s), was = globalThis.fetch;
  globalThis.fetch = async (u) => (/\/versions$/.test(u) ? Response.json({ versions: [{ created: 1 }], latest: "v" }) : /share\/c\//.test(u) ? Response.json({ id: "v", files_origin: "https://files.invalid", manifest: { files: [{ path: "a.ipynb", sha256: "0" }] } }) : new Response(bytes(t)));
  const p = await published("s", { path: "a.ipynb", data: bytes(t.replace('"x"', '"y"')) });
  globalThis.fetch = was;
  same(p?.changed, "1 cell edited", "published: compared");
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
