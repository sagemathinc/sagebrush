#!/usr/bin/env node
// The course-documents corpus: original exams, homework sheets, problem-set templates, beamer lectures and a syllabus
// written for this benchmark (course/*.tex, this repository's license), scored by scoreboard.mjs like the arXiv corpus.
//
//   node bench/latex/course-corpus.mjs [--cache DIR]   # write each document as a pinned archive, check corpus-course.json
//   node bench/latex/course-corpus.mjs --update        # rewrite corpus-course.json's sha256s after editing a document
//   node bench/latex/scoreboard.mjs --corpus corpus-course.json --cache DIR
//
// Each archive is the document gzipped without a name or time, so its sha256 depends only on the text;
// scoreboard.mjs unpacks a `.eprint` archive as main.tex.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const here = new URL(".", import.meta.url).pathname;
const arg = (name, dflt) => { const i = process.argv.indexOf("--" + name); return i > 0 ? process.argv[i + 1] : dflt; };
const CACHE = arg("cache", join(here, "corpus-cache", "course"));
const CORPUS = join(here, "corpus-course.json");

// (zlib's gzip writes no name and a zero mtime: the header is fixed, so the bytes depend on the text alone)
const archive = (text) => gzipSync(text, { level: 9 });
const sha = (b) => createHash("sha256").update(b).digest("hex");

const corpus = JSON.parse(readFileSync(CORPUS, "utf8"));
const files = new Set(readdirSync(join(here, "course")).filter((f) => f.endsWith(".tex")));
mkdirSync(CACHE, { recursive: true });
let bad = 0;
for (const d of corpus.docs) {
  const file = d.dir + ".tex";
  if (!files.delete(file)) { console.error(`${d.id}: course/${file} is missing`); bad++; continue; }
  const bytes = archive(readFileSync(join(here, "course", file)));
  const got = sha(bytes);
  if (process.argv.includes("--update")) d.archive.sha256 = got;
  else if (got !== d.archive.sha256) { console.error(`${d.id}: course/${file} changed (sha256 ${got.slice(0, 12)}); run with --update`); bad++; }
  writeFileSync(join(CACHE, d.dir + ".eprint"), bytes);
}
for (const f of files) { console.error(`course/${f} isn't in corpus-course.json`); bad++; }
if (process.argv.includes("--update")) writeFileSync(CORPUS, JSON.stringify(corpus, null, 1) + "\n");
console.log(`${corpus.docs.length} documents written to ${CACHE}${bad ? `; ${bad} problem(s)` : ""}`);
process.exit(bad && !process.argv.includes("--update") ? 1 : 0);
