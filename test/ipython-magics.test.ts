import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { notebookSession } from "../src/notebook-session";

interface Observation { out: string; warning: string | null; timed: boolean }
interface Case {
  name: string;
  module?: string;
  steps: ({ write: string; file?: string } | { code: string; sagebrush?: Pick<Observation, "out">; notes?: number })[];
  expected: Observation[];
}

// IPython 9.17.1 on CPython 3.14.10, with timings and exception text omitted.
const { cases }: { cases: Case[] } = JSON.parse(
  readFileSync(join(__dirname, "../../test/ipython_magic_cases.json"), "utf8"),
);

for (const row of cases) test(`IPython magics ${row.name}`, async () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-magic-"));
  const messages: any[] = [];
  const session = notebookSession((msg: any) => messages.push(msg), { captureStreams: true });
  let id = 0;
  const run = async (code: string, notes = 0) => {
    const n = ++id;
    await session.handle({ id: n, code });
    const stream = (name: string) => messages.filter((msg) => msg.id === n && msg.stream === name)
      .map((msg) => msg.text).join("");
    // Sagebrush's note on a class it leaves alone (IPython has none), counted by the step.
    const note = /^\[autoreload of [\w.]+: .*\]\n/gm;
    const all = stream("stderr");
    assert.equal(all.match(note)?.length ?? 0, notes, `${code}\n${all}`);
    const err = all.replace(note, "");
    const out = stream("stdout");
    assert.equal(!!messages.find((msg) => msg.id === n && msg.done)?.error, false, `${code}\n${err}`);
    const warning = err.match(/^(\w*Error)(?::.*)?$/m)?.[1] ?? null;
    assert.ok(warning || !err, `${code}\n${err}`);
    return { out: out.replace(/^Wall time: .*\n/gm, ""), warning, timed: /^Wall time: /m.test(out) };
  };

  try {
    await session.ready;
    if (row.module) await run(`import sys\nsys.path.insert(0, ${JSON.stringify(dir)})`);
    let when = 1_700_000_000;
    let checked = 0;
    for (const step of row.steps) {
      if ("write" in step) {
        // (a step may write another module of the row, as a dependency)
        const path = join(dir, `${step.file ?? row.module}.py`);
        writeFileSync(path, step.write);
        when += 17;
        utimesSync(path, when, when);
      } else {
        // (where Sagebrush leaves a class alone, with its notes, existing instances keep the old class)
        const expected = { ...row.expected[checked++], ...step.sagebrush };
        assert.deepEqual(await run(step.code, step.notes), expected, step.code);
      }
    }
    assert.equal(checked, row.expected.length);
  } finally {
    try {
      const names = new Set(row.steps.map((step) => "write" in step ? step.file ?? row.module : row.module));
      const pops = [...names].map((name) => `sys.modules.pop(${JSON.stringify(name)}, None)\n`).join("");
      if (row.module) await run(`%unload_ext autoreload\nsys.path.remove(${JSON.stringify(dir)})\n${pops}pass`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
