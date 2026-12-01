#!/usr/bin/env node
// ci: inline (ci.yml)

// test-file-shard.mjs WEIGHTS K/N FILE...: the files of shard K of N, NUL-separated, in the order given.
// Node's --test-shard deals files out by position, which put twice the CI time in one node-tests shard as in the
// other; this splits by weight instead. Heaviest file first (ties by path), each to the least-loaded shard (ties to
// the lowest), so every shard gets the same files for the same list. A file is weighed by its name without .js in
// WEIGHTS' "seconds"; one not listed weighs the median of the table. Every file lands in exactly one shard.

import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// shards(seconds, total, files): an array of total arrays of files, each in the order of files
export function shards(seconds, total, files) {
  if (!Number.isInteger(total) || total < 1) throw new Error(`bad shard count ${total}`);
  if (new Set(files).size !== files.length) throw new Error("a file is listed twice");
  const fallback = median(Object.values(seconds));
  const weigh = (file) => {
    const weight = seconds[basename(file).replace(/\.js$/, "")];
    return typeof weight === "number" && Number.isFinite(weight) && weight >= 0 ? weight : fallback;
  };
  const order = files
    .map((file, position) => ({ file, position, weight: weigh(file) }))
    .sort((a, b) => b.weight - a.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const loads = new Array(total).fill(0);
  const owner = new Map();
  for (const { file, weight } of order) {
    let best = 0;
    for (let index = 1; index < total; index++) if (loads[index] < loads[best]) best = index;
    loads[best] += weight;
    owner.set(file, best);
  }
  const result = Array.from({ length: total }, () => []);
  for (const file of files) result[owner.get(file)].push(file);
  if (result.reduce((count, shard) => count + shard.length, 0) !== files.length) {
    throw new Error("the shards do not cover the files");
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [weightsFile, shard, ...files] = process.argv.slice(2);
  const match = /^(\d+)\/(\d+)$/.exec(shard ?? "");
  if (!weightsFile || !match || files.length === 0) {
    console.error("usage: test-file-shard.mjs WEIGHTS K/N FILE...");
    process.exit(2);
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index < 1 || index > total) throw new Error(`bad shard ${shard}`);
  const { seconds } = JSON.parse(readFileSync(weightsFile, "utf8"));
  if (!seconds || typeof seconds !== "object") throw new Error(`${weightsFile}: no "seconds" table`);
  const selected = shards(seconds, total, files)[index - 1];
  if (selected.length === 0) throw new Error(`shard ${shard} is empty`);
  process.stdout.write(selected.map((file) => `${file}\0`).join(""));
}
