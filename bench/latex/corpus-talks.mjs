#!/usr/bin/env node
// Append licensed beamer demos to the scoreboard. Search needs a signed-in gh.
//   node bench/latex/corpus-talks.mjs [--total 40] [--cache DIR]
//   node bench/latex/corpus-talks.mjs --restore

import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { UA, append, arg, classify, corpus, publishable, source } from "./corpus-build.mjs";

const licenses = new Set([
  "MIT", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "Unlicense", "CC0-1.0",
  "CC-BY-4.0", "LPPL-1.3c", "GPL-2.0", "GPL-3.0",
]);
let next = 0;
async function pace() {
  while (next > Date.now()) await sleep(next - Date.now());
  next = Date.now() + 1000;
}
async function api(endpoint, query) {
  await pace();
  const out = execFileSync("gh", ["api", "--method", "GET", "-H", "User-Agent: " + UA, endpoint, "--jq", query], { encoding: "utf8" });
  return JSON.parse(out);
}
async function download(url) {
  await pace();
  const r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "error" });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

// (repositories no pin of them can stand for a talk: the found main is a figure fragment, or the theme must be generated
//  from its .dtx first; TeX makes no PDF of either as found)
const EXCLUDED = new Set(["sano-jin/express-beamer", "StickCui/XDUstyle-Beamer-Theme"]);
async function* repositories() {
  for (const term of ["beamer theme", "beamer talk"]) {
    const q = encodeURIComponent(`${term} language:TeX stars:>20`);
    for (let page = 1; ; page++) {
      const items = await api(`search/repositories?q=${q}&sort=stars&per_page=100&page=${page}`,
        "[.items[] | {name: .full_name, branch: .default_branch, license: .license.spdx_id}]");
      for (const item of items) if (licenses.has(item.license) && publishable(item.name) && !EXCLUDED.has(item.name)) yield item;
      if (items.length < 100) break;
    }
  }
}

async function talk({ name, branch, license }) {
  const [sha] = await api(`repos/${name}/commits/${encodeURIComponent(branch)}`, "[.sha]");
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid commit");
  const short = sha.slice(0, 8), dir = `gh_${name.replace("/", "_")}_${short}`;
  const url = `https://codeload.github.com/${name}/tar.gz/${sha}`;
  const src = await source(dir, url, download, null, true);
  const f = src && classify(src.dir, true);
  if (!f || /[`|\r\n]/.test(f.main)) return null;
  const [authors, repo] = name.split("/");
  const doc = {
    name, dir, field: "talks", main: f.main, archive: { url, sha256: src.sha256 },
    engine: f.engine, cls: f.cls, tags: f.tags, license,
    abs: `https://github.com/${name}/tree/${sha}`, title: repo + " demo talk", authors,
  };
  if (!publishable(doc)) return null;
  return {
    doc, description: `\`${f.main}\`, the demo talk of ${name}`,
    link: `[${name} @ ${short}](${doc.abs})`, origin: "the repository's license",
  };
}

const talks = corpus.docs.filter((d) => d.id.startsWith("B"));
if (process.argv.includes("--restore")) {
  for (const d of talks) {
    const src = await source(d.dir, d.archive.url, download, d.archive.sha256, true, true);
    const ok = src && classify(src.dir, true, d.main);
    src?.done();
    if (!ok) throw new Error(`Missing beamer main for ${d.id}`);
  }
  console.log(`Verified ${talks.length} talk archives and mains`);
} else {
  const total = Number(arg("total", "40"));
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("Invalid talk total");
  const seen = new Set(talks.map((d) => d.name.toLowerCase())), additions = [];
  if (total > talks.length) {
    for await (const repo of repositories()) {
      if (seen.has(repo.name.toLowerCase())) continue;
      seen.add(repo.name.toLowerCase());
      try {
        const entry = await talk(repo);
        if (entry) additions.push(entry);
      } catch (e) { console.error("  skip", repo.name, e.message); }
      if (talks.length + additions.length >= total) break;
    }
  }
  append("B", additions);
  console.log(`talks: ${talks.length + additions.length}/${total}`);
}
