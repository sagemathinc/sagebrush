import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/data_dictionary.py: dictionary and its functions.  What is expected follows from the documentation
// pages of the functions, or is a refusal where they leave the result open.
const CLI = __dirname + "/../src/cli.js";
const check = (code: string, want: string) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, want);
};
const T = "function t(f), try, r = f(); disp(r), catch e, disp(\"ERR \" + e.message), end, end";

test("dictionary: display, assignment in order, conversion, removal", () => {
  check("d = dictionary([\"iron\" \"tin\"], [7.5 50])\nd('lead') = \"82\"; d(\"iron\") = 26; d(\"tin\") = []\nd([\"x\" \"y\"]) = [1 2]; d([\"x\" \"y\"]) = []; d(\"lead\") = []\nd(\"iron\") = []\nu = dictionary",
    "\nd =\n\n  dictionary (string ⟼ double) with 2 entries:\n\n    \"iron\" ⟼ 7.5000\n    \"tin\"  ⟼ 50\n\n" +
    "\nd =\n\n  dictionary (string ⟼ double) with 2 entries:\n\n    \"iron\" ⟼ 26\n    \"lead\" ⟼ 82\n\n" +
    "\nd =\n\n  dictionary (string ⟼ double) with 1 entry:\n\n    \"iron\" ⟼ 26\n\n" +
    "\nd =\n\n  dictionary (string ⟼ double) with no entries.\n\n" +
    "\nu =\n\n  dictionary with unset key and value types.\n\n");
});

test("dictionary: look-ups, sizes, duplicates, one value for all, NaN and -0 as keys", () => {
  check("d = dictionary([4 NaN 0 4], [1 2 3 9]); disp(numEntries(d)); disp(d([NaN 4; -0 0])); disp(keys(d)'); disp(values(d)'); disp(size(keys(d)))\n" +
    "disp(isKey(d, [4; 5])); disp(size(d(zeros(0, 3)))); e = dictionary(1:3, true); disp(values(e)'); disp(class(values(e)))",
    "     3\n     2     9\n     3     3\n     4   NaN     0\n     9     2     3\n     3     1\n   1\n   0\n     0     3\n   1   1   1\nlogical\n");
});

test("dictionary: types are kept: integers, single, complex, empty results, dates", () => {
  check("d = dictionary(\"a\", uint8(3)); d(\"b\") = 300; disp(class(d(\"b\"))); disp(values(d)'); [k, v] = types(d); disp(k + v)\n" +
    "s = dictionary(single([1 2]), [1+2i 5]); disp(class(keys(s))); disp(s(2)); disp(imag(values(s))')\n" +
    "z = values(configureDictionary('char', 'int16')); disp(class(z)); disp(size(z)); disp(types(configureDictionary('char', 'int16')))\n" +
    "t = dictionary(datetime(2023, 5, [1 2]), duration(4, [5 6], 0)); disp(t(datetime(2023, 5, 2))); disp(size(values(t)))\n" +
    "disp(isConfigured(dictionary(string([]), []))); disp(ismissing(types(dictionary)))",
    "uint8\n     3   255\nstringuint8\nsingle\n     5\n     2     0\nint16\n     0     1\nstring\n   04:06:00\n     2     1\n   1\n   1\n");
});

test("dictionary: cells, braces, cell and structure keys, chained assignments, values are copies", () => {
  check("d = dictionary; d([\"p\" \"q\"]) = {[1 2 3], \"w\"}; [a, b] = d{[\"p\" \"q\"]}; disp(a); disp(b); disp(class(d(\"p\")))\n" +
    "e = d; e{\"p\"}(2) = 9; disp(e{\"p\"}); disp(d{\"p\"}); e{\"r\"} = {4}; disp(class(e{\"r\"})); disp(numEntries(d)); disp(e.numEntries)\n" +
    "k = dictionary({1, 'one', [1 1]}, 10:10:30); disp(k({[1 1]})); disp(isKey(k, {\"one\", 'one'}))\n" +
    "s = dictionary(struct('n', {1, 2}), [5 6]); disp(s(struct('n', 2))); f.d = dictionary(1, 2); f.d(3) = 4; disp(f.d(3)); g(f.d); disp(numEntries(f.d))\n" +
    "function g(d), d(9) = 9; disp(numEntries(d)); end",
    "     1     2     3\nw\ncell\n     1     9     3\n     1     2     3\ncell\n     2\n     3\n    30\n   0   1\n     6\n     4\n     3\n     2\n");
});

test("dictionary: insert, lookup, remove, entries, and the functions' other forms", () => {
  check("d = dictionary([3 1], [\"c\" \"a\"]); disp(values(insert(d, [1 2], [\"z\" \"b\"], Overwrite=false))'); disp(values(insert(d, 1, \"z\"))'); disp(d(1))\n" +
    "disp(lookup(d, [1 8], FallbackValue=\"none\")); disp(lookup(d, 1, FallbackValue={1})); disp(numEntries(remove(d, [1 3]))); disp(numEntries(d))\n" +
    "x = entries(d, \"struct\"); disp(size(x)); disp(x(2).Key); disp(x(2).Value); c = entries(d, \"cell\"); disp(size(c)); disp(c{1, 2}); k = keys(d, \"cell\"); disp(k{1}); v = d.values(\"cell\"); disp(v{2})",
    "    \"c\"    \"a\"    \"b\"\n    \"c\"    \"z\"\na\n    \"a\"    \"none\"\na\n     0\n     2\n     2     1\n     1\na\n     2     2\nc\n     3\na\n");
});

test("keyMatch and keyHash", () => {
  check("disp([keyMatch(NaN, NaN) keyMatch(1, single(1)) keyMatch([1 2], [1; 2]) keyMatch('a', \"a\") keyMatch(NaT, NaT) keyMatch({1, \"b\"}, {1, \"b\"})])\n" +
    "disp([keyMatch(struct('a', 1), struct('a', 1)) keyMatch(struct('a', 1), struct('a', 2)) keyMatch(struct('a', 1), struct('b', 1))])\n" +
    "disp(class(keyHash(\"a\"))); disp([keyHash([1 NaN]) == keyHash([1 NaN]) keyHash([1 2]) == keyHash([2 1]) keyHash(0) == keyHash(-0)])",
    "   1   0   0   0   1   1\n   1   0   0\nuint64\n   1   0   1\n");
});

test("dictionary: errors and refusals; a failed assignment changes nothing; containers.Map goes on", () => {
  check("d = dictionary([1 2], [\"a\" \"b\"]); u = dictionary;\nt(@() d(3)); t(@() u(1)); t(@() keys(u)); t(@() isKey(u, 1)); t(@() dictionary([1 2 3], [1 2])); t(@() dictionary(1)); t(@() d{1});\n" +
    "t(@() remove(d, 7)); t(@() [d d]); t(@() dictionary(@sin, 1)); t(@() dictionary(\"a\", 1, \"b\", \"x\")); t(@() lookup(d, 7, FallbackValue=[\"x\" \"y\"]));\n" +
    "try, d([5 6]) = {1, 2}; catch, disp(numEntries(d)), end\nm = containers.Map({'a', 'b'}, {1, 2}); disp(isKey(m, 'a')); disp(m.keys); remove(m, 'a'); disp(m.Count); disp(isequal(d, d)); disp(isequal(d, 1))\n" + T,
    ["ERR Key not found: the dictionary has no entry for this key.",
      "ERR A look-up needs a dictionary whose key and value types are set; this one has none yet.",
      "ERR keys needs a dictionary whose key and value types are set; this one has none yet.",
      "ERR isKey needs a dictionary whose key and value types are set; this one has none yet.",
      "ERR The keys (1×3) and the values (1×2) must have the same size, unless there is one value for all.",
      "ERR dictionary: the keys and the values come in pairs; one is missing.",
      "ERR Braces need a dictionary whose values are cells; this one's are of type string.",
      "ERR Removing a key that the dictionary does not have is not supported in Sagebrush.",
      "ERR Joining dictionaries into an array (to merge d2 into d1: d1(keys(d2)) = values(d2)) is not supported in Sagebrush.",
      "ERR A key of type function_handle is not supported in Sagebrush.",
      "ERR dictionary(k1, v1, k2, v2, ...) with values of different types is not supported in Sagebrush.",
      "ERR FallbackValue must be a scalar.",
      "     2", "   1", "    {'a'}    {'b'}", "   1", "   1", "   0"].join("\n") + "\n");
});

test("dictionary: a complex NaN without an imaginary part is the key NaN", () => {
  check("x = complex(NaN, 0); d = dictionary({NaN}, 1); disp([keyMatch(NaN, x) isKey(d, {x}) keyMatch(NaN, complex(1, NaN))]); d({x}) = 2; disp(numEntries(d))", "   1   1   0\n     1\n");
});
