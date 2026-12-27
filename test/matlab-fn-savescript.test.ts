import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

// matlab.io.saveVariablesToScript (lib/_matlab_fn/files_savescript.py).  The rule tested: running the script gives each
// variable back, its class, size, complexity and zeros' signs included; which file a variable goes to, and what the
// modes do, are the function's page's.
const CLI = join(__dirname, "..", "src", "cli.js");
// (each run starts MATLAB mode anew, some seconds of one core: two tests at a time, and few runs in each)
const exec = promisify(execFile);
const together = { concurrency: 2 };
const HEAD = "% Variables saved by matlab.io.saveVariablesToScript in Sagebrush: run this script to make them again.\n";
const SAVE = "matlab.io.saveVariablesToScript";

async function inDir(f: (dir: string, run: (code: string) => Promise<string>) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "savescript-"));
  try {
    await f(dir, async (code) => {
      writeFileSync(join(dir, "main_prog.m"), code);
      return (await exec(process.execPath, [CLI, "--matlab", "main_prog.m"], { cwd: dir, encoding: "utf8", timeout: 120000 })).stdout;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SAME = `function same(w, a, b)
if ~isequaln(a, b) || ~strcmp(class(a), class(b)) || ~isequal(size(a), size(b)), disp(['differs: ' w]), end
if isnumeric(a) && (isreal(a) ~= isreal(b) || issparse(a) ~= issparse(b)), disp(['kind: ' w]), end
if isfloat(a) && ~issparse(a) && ~isequal(1 ./ real(a(real(a) == 0)), 1 ./ real(b(real(b) == 0))), disp(['zeros: ' w]), end
end
`;

/** each value saved, cleared, made again by the script, and compared, with each of the options */
const roundTrip = (values: Record<string, string>, options: string[]) => inDir(async (_dir, run) => {
  const names = Object.keys(values);
  const out = await run([
    ...names.map((n) => `${n} = ${values[n]};`),
    ...names.map((n) => `kept.${n} = ${n};`),
    ...options.flatMap((o, k) => [
      `[r1, r2] = ${SAVE}("again${k}", {${names.map((n) => `'${n}'`).join(", ")}}${o});`,
      "disp(numel(r1)), disp(size(r2))",
      `clear ${names.join(" ")}`,
      `again${k}`,
      ...names.map((n) => `same('${n}${o}', kept.${n}, ${n});`),
    ]),
    "x = 1; same('control', x, 2), same('control', x, single(1)), same('control', 0, -0)",
  ].join("\n") + "\n" + SAME);
  assert.equal(out, `    ${names.length}\n     0     1\n`.repeat(options.length) + "differs: control\ndiffers: control\nzeros: control\n");
});

const NUMBERS = {
  a1: "57.3", a2: "0.1 + 0.2", a3: "-0", a4: "[0 -0 NaN -Inf Inf]", a5: "[1; 2; 3]/7", a6: "-magic(4)/3", a7: "1e-300", a8: "realmin/8", a9: "2^70",
  b1: "zeros(0, 4)", b2: "[]", b3: "zeros(1, 0, 'int8')", b4: "false(0, 1)", b5: "single(0.1)", b6: "single([1.5 pi; 1e20 -Inf])", b7: "(1:90)/11",
  c1: "int8([5 -6; 7 8])", c2: "uint64(9007199254740992)", c3: "true", c4: "[true false; false false]", c5: "3-4i", c6: "[2+1i 5]", c7: "complex([4 5], [0 0])",
  c8: "[NaN+2i 1]", c9: "complex(0, -0)", d1: "sparse([2 3], [1 3], [4 5.5])", d2: "sparse(3, 4)", d3: "sparse([0 3 0]) > 1", d4: "sparse([1 2], [1 2], [2i 3])",
  d5: "single([1+0.1i 7])",
};
const OTHERS = {
  a1: "'it''s'", a2: "\"say \"\"so\"\"\"", a3: "''", a4: "char(zeros(1, 0))", a5: "['abc'; 'd''f']", a6: "['p' char(10) 'q' char(0)]", a7: "\"p\" + newline + \"q\"",
  a8: "'na\u00efve \u65e5\u672c'", a9: "repmat('some words ', 1, 30)", b1: "string(repmat('some words ', 1, 30))", b2: "[\"a\" \"b\"\"c\"; \"\" \"d\" + char(9)]", b3: "strings(0, 2)", b4: "\"\"",
  c1: "{}", c2: "cell(0, 3)", c3: "{[], 'a'; 3, \"b\"}", c4: "{1, {2, [1 2; 3 4]}; struct('q', {5, 6}), {}}", c5: "cell(2, 2, 2)", c6: "{zeros(0, 3)}",
  d1: "struct()", d2: "struct('u', {})", d3: "struct('u', {1, 'x', {2}}, 'v', {[], 4, []})", d4: "struct('in', struct('deep', {{1, 'z'}}))", d5: "repmat(struct(), 1, 2)",
};
const SOLID = {
  a1: "reshape(1:24, 2, 3, 4)", a2: "reshape(int8(1:8), 2, 2, 2)", a3: "reshape(1:8, 2, 2, 2) > 4", a4: "reshape('abcdefgh', 2, 2, 2)", a5: "reshape([1i 2 3 4 5 6 7 8], 2, 2, 2)",
  a6: "single(reshape([1i 2 3 4 5 6 7 8], 2, 2, 2))", a7: "reshape(1:16, 2, 2, 2, 2)", a8: "zeros(2, 0, 3)", a9: "reshape([\"a\" \"b\" \"c\" \"d\"], 1, 2, 2)", b1: "reshape(1:3, 1, 1, 3)",
};

test("saveVariablesToScript", together, async (t) => {
  const NARROW = ", MaximumTextWidth=32";
  await Promise.all([
    t.test("numbers come back as they were", () => roundTrip(NUMBERS, ["", NARROW])),
    t.test("text, cells and structures come back as they were", () => roundTrip(OTHERS, ["", NARROW])),
    t.test("N-D arrays come back, as a row or by slices", () => roundTrip(SOLID, ["", ", MultidimensionalFormat=[1 3]", ", MultidimensionalFormat=[2 3]"])),

    t.test("the text, a slice at a time, and no line longer than the width", () => inDir(async (dir, run) => {
      await run(`v = cat(3, [1 2 3], [4 5 6.5]);\n${SAVE}("cut.m", MultidimensionalFormat=[2 3])\nw = (1:300)/7; t = repmat('ab ', 1, 100);\n${SAVE}("narrow", MaximumTextWidth=50)\n`);
      assert.equal(readFileSync(join(dir, "cut.m"), "utf8"), HEAD + "\nv = zeros(1, 3, 2);\nv(1,:,:) = ...\n  [1 4;\n   2 5;\n   3 6.5];\n");
      assert.ok(readFileSync(join(dir, "narrow.m"), "utf8").slice(HEAD.length).split("\n").every((l) => l.length <= 50));
    })),

    t.test("large and deep variables go to the MAT-file, which the script loads", () => inDir(async (_dir, run) => {
      assert.equal(await run([
        "few = 1:3; many = (1:9)/2; deep = {{{4}}};",
        `[r1, r2] = ${SAVE}("parts", MaximumArraySize=8, MaximumNestingLevel=2);`,
        "disp(r1), disp(r2)",
        "clear few many deep r1 r2",
        "parts, disp(isequal(many, (1:9)/2)), disp(deep{1}{1}{1}), disp(few)",
        // (exactly MaximumArraySize elements still fit)
        `[r1, r2] = ${SAVE}("parts", "many", MaximumArraySize=9); disp(numel(r1)), disp(size(r2))`,
      ].join("\n")), "    {'few'}\n    {'deep'}\n    {'many'}\n   1\n     4\n     1     2     3\n     1\n     0     1\n");
    })),

    t.test("update changes only what is there, append adds at the end, create starts again", () => inDir(async (dir, run) => {
      writeFileSync(join(dir, "mine.m"), "p = 1; % first\nq = 'it''s; %';\nr.a = 1;\nr.b = [1 2 ...\n 3];\ns = q';\n");
      const steps: [string, string][] = [
        [`p = 5; r = 6; extra = 7;\n${SAVE}("mine", SaveMode="Update")`, "p = 5; % first\nq = 'it''s; %';\nr = 6;\ns = q';\n"],
        [`p = 8;\n${SAVE}("mine", {"p", "extra"}, SaveMode="append")`, "p = 8; % first\nq = 'it''s; %';\nr = 6;\ns = q';\n\nextra = 7;\n"],
        // (from the script to the MAT-file, and back)
        [`p = 1:9;\n${SAVE}("mine", "p", SaveMode="append", MaximumArraySize=5)\nclear p\nmine\nif ~isequal(p, 1:9), error('p'), end`, " % first\nq = 'it''s; %';\nr = 6;\ns = q';\n\nextra = 7;\n\nload('mine.mat', 'p');\n"],
        [`p = 2;\n${SAVE}("mine", "p", SaveMode="update")`, " % first\nq = 'it''s; %';\nr = 6;\ns = q';\n\nextra = 7;\n\np = 2;\n"],
        [`${SAVE}("mine", "p")`, HEAD + "\np = 2;\n"],
      ];
      const out = await run(steps.map(([code]) => `${code}\nfprintf('%s@@', fileread('mine.m'))\n`).join(""));
      assert.deepEqual(out.split("@@"), [...steps.map(([, want]) => want), ""]);
    })),

    t.test("a variable moved to the MAT-file is loaded before what uses it", () => inDir(async (dir, run) => {
      writeFileSync(join(dir, "s.m"), "v=1; w=v(1);\n");
      writeFileSync(join(dir, "t.m"), "a = 1;\nb = a(1);\nc = 3;\nload('t.mat', 'z');\nd = c(1) + z;\n");
      writeFileSync(join(dir, "u.m"), "load('u.mat', 'k');\nload('u.mat', 'm');\nn = m + 1;\n");
      writeFileSync(join(dir, "x.m"), "a = 1;\nb = a;\na = 2;\n");
      const out = await run([
        `v = 1:20; ${SAVE}("s", SaveMode="update", MaximumArraySize=10); v = 99; s, disp([w v(1)]), clear v w, s, disp([w v(2)])`,
        `z = 0; k = 1; m = 2; save('t.mat', 'z'); save('u.mat', 'k', 'm');`,
        `a = 5:9; c = 6:9; ${SAVE}("t", {"a", "c"}, SaveMode="update", MaximumArraySize=2); clear a b c d z, t, disp([b d])`,
        `m = 4; ${SAVE}("u", "m", SaveMode="update"); clear k m n, u, disp([k n])`,
        `a = 7; try, ${SAVE}("x", "a", SaveMode="update"), catch e, disp(e.message), end`,
      ].join("\n"));
      assert.equal(out, "     1     1\n     1     2\n     5     6\n     1     5\n"
        + `${SAVE}: the script changes 'a' after it has used it for 'b', so with one new value it would work differently: this is not supported in Sagebrush. Nothing was written.\n`);
      assert.deepEqual(["s", "t", "u", "x"].map((f) => readFileSync(join(dir, f + ".m"), "utf8")), ["load('s.mat', 'v'); w=v(1);\n",
        "load('t.mat', 'a');\nb = a(1);\nload('t.mat', 'z', 'c');\nd = c(1) + z;\n", "load('u.mat', 'k');\nm = 4;\nn = m + 1;\n", "a = 1;\nb = a;\na = 2;\n"]);
    })),

    t.test("what it refuses, leaving the files as they were", () => inDir(async (dir, run) => {
      writeFileSync(join(dir, "loops.m"), "a = 1;\nif a, b = 2; end\n");
      const bad = [
        `${SAVE}("loops", "a", SaveMode="append")`, `${SAVE}("none", "a", SaveMode="update")`, `${SAVE}("x1", "nothere")`, `${SAVE}("x1", "h")`,
        `${SAVE}("x1", "gap")`, `${SAVE}("x1", "a", MaximumTextWidth=31)`, `${SAVE}("x1", "a", MaximumArraySize=10001)`, `${SAVE}("x1", "a", MaximumNestingLevel=0)`,
        `${SAVE}("x1", "a", SaveMode="new")`, `${SAVE}("x1", "a", MultidimensionalFormat=[2 1])`, `${SAVE}("x1", "solid", MultidimensionalFormat=[1 4])`,
        `${SAVE}("x1", "many", MaximumArraySize=5, MATFileVersion="v7.3")`, `${SAVE}("x1", {"zeros", "solid", "none0"})`, `${SAVE}("no-name", "a")`, `${SAVE}()`, "inside(1)", "matlab.io.nosuch(1)",
      ];
      const out = await run(["a = 1; h = @sin; gap = [\"u\" missing]; solid = ones(2, 2, 2); many = 1:9; none0 = zeros(0, 3);", "zeros = 4;",
        ...bad.map((l) => `try, ${l}, disp('no error'), catch e, disp('refused'), end`), `function inside(k), ${SAVE}("x1"), end`].join("\n") + "\n");
      assert.equal(out, "refused\n".repeat(bad.length));
      assert.equal(readFileSync(join(dir, "loops.m"), "utf8"), "a = 1;\nif a, b = 2; end\n");
      assert.ok(!existsSync(join(dir, "x1.m")) && !existsSync(join(dir, "x1.mat")) && !existsSync(join(dir, "none.m")));
    })),
  ]);
});
