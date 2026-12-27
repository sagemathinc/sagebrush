import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// matlab.net.QueryParameter and matlab.net.ArrayFormat (lib/_matlab_fn/files_queryparameter.py). What is expected comes from the
// classes' pages, and the encodings from UTF-8 and RFC 3986, by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};

test("QueryParameter: from a structure, a query's text, and names with values", () => {
  assert.equal(run([
    "s.speed = 12; s.unit = 'km/h';",
    "q = matlab.net.QueryParameter(s); disp(numel(q)); disp(class(q)); disp(class(q(2).Value)); disp(q(1).Value + 1)",
    "q(2)",
    "p = matlab.net.QueryParameter('?x=1+2%2B3&caf%C3%A9=%f0%9F%98%80');",
    "disp(p(1).Value); disp(class(p(1).Value)); disp(p(2).Name); disp(double(char(p(2).Value)))",
    "disp(string(p))",
    "import matlab.net.QueryParameter",
    "disp(char(QueryParameter('k', 'v', \"n\", 0.5)))",
  ]), "     2\nmatlab.net.QueryParameter\nchar\n    13\n\nans = \n\n  QueryParameter with properties:\n\n      Name: \"unit\"\n     Value: 'km/h'\n    Format: csv\n\n"
    + "1 2+3\nstring\ncafé\n      128512\nx=1+2%2B3&caf%C3%A9=%F0%9F%98%80\nk=v&n=0.5\n");
});

test("QueryParameter: what string and char write", () => {
  const cases: [string, string][] = [
    ["int8(-5)", "n+m=-5"], ["single(0.1)", "n+m=0.1"], ["1e10", "n+m=10000000000"], ["'a&b/c?d#e\"f[g]%'", "n+m=a%26b/c?d%23e%22f%5Bg%5D%25"],
    ["[]", "n+m="], ["''", "n+m="], ["\"\"", "n+m="], ["{}", "n+m="], ["['ab';'cd']", "n+m=ab,cd"], ["[\"x\" \"y\"]", "n+m=x,y"],
    ["[1;2.5;-3]", "n+m=1,2.5,-3"], ["{1 'b c'}", "n+m=1,b+c"],
    ["[1 2 3], matlab.net.ArrayFormat.json", "n+m=[1,2,3]"], ["7, matlab.net.ArrayFormat.json", "n+m=7"], ["{7}, matlab.net.ArrayFormat.json", "n+m=[7]"],
    ["{7}, matlab.net.ArrayFormat.php", "n+m[]=7"], ["{7}, matlab.net.ArrayFormat.repeating", "n+m=7"],
    ["[7 8], matlab.net.ArrayFormat.php", "n+m[]=7&n+m[]=8"], ["{7 'b'}, matlab.net.ArrayFormat.repeating", "n+m=7&n+m=b"],
  ];
  assert.equal(run(cases.map(([v]) => `disp(char(matlab.net.QueryParameter('n m', ${v})))`)), cases.map(([, t]) => t + "\n").join(""));
});

test("QueryParameter: a name that begins with ? comes back from the query's text", () => {
  assert.equal(run([
    "q = matlab.net.QueryParameter('?key', '?v'); disp(char(q)); r = matlab.net.QueryParameter(char(q)); disp(r.Name), disp(r.Value)",
    "q = [matlab.net.QueryParameter('?a', {1 2}, matlab.net.ArrayFormat.repeating) matlab.net.QueryParameter('?b', 3)]; disp(string(q))",
    "r = matlab.net.QueryParameter(string(q)); disp(r(1).Name + r(2).Name + r(3).Name)",
  ]), "%3Fkey=?v\n?key\n?v\n%3Fa=1&?a=2&?b=3\n?a?a?b\n");
});

test("QueryParameter: arrays, properties, comparison", () => {
  assert.equal(run([
    "q = matlab.net.QueryParameter('a', 1, 'b', 2, 'c', {3});",
    "r = q; r(3).Format = matlab.net.ArrayFormat.php; r(1).Name = 'z'; r(2).Value(2) = 9; disp(string(r)); disp(q.string())",
    "r(2) = []; r(end+1) = q(1); disp(size(r)); disp(string([r q(2)]))",
    "e = q([]); disp(isempty(e)); disp(strlength(string(e)))",
    "disp([isequal(q, q), isequal(q, r), isequal(q(1), matlab.net.QueryParameter(\"a\", 1)), q(1).Format == matlab.net.ArrayFormat.csv])",
    "q",
    "f = matlab.net.ArrayFormat.json",
    "disp(string(12)); disp(char([72 105]))",
  ]), "z=1&b=2,9&c[]=3\na=1&b=2&c=3\n     1     3\nz=1&c[]=3&a=1&b=2\n   1\n     0\n   1   0   1   1\n"
    + "\nq = \n\n  1×3 QueryParameter array with properties:\n\n    Name\n    Value\n    Format\n\n\nf = \n\n  ArrayFormat enumeration\n\n    json\n\n12\nHi\n");
});

test("QueryParameter: what the pages exclude or leave open is an error, never a guess", () => {
  const Q = "matlab.net.QueryParameter";
  const bad = [
    Q, `${Q}('')`, `${Q}('a=1&b')`, `${Q}('a=1=2')`, `${Q}('a=%zz')`, `${Q}('a=%ff')`, `${Q}(5)`, `${Q}('a', 1, 'b')`, `${Q}('a', NaT)`, `${Q}('a', 2i)`,
    `${Q}('a', magic(3))`, `${Q}('a', {[1 2]})`, `${Q}('a', struct())`, `${Q}(struct('a', {1 2}))`,
    ...["true", "pi", "NaN", "Inf", "1e20", "'x=y'", "datetime(2020,1,1)", "string(missing)", "{'u,w' 'v'}", "['ab ';'cde']",
      "{'u' 'v'}, matlab.net.ArrayFormat.json"].map((v) => `string(${Q}('a', ${v}))`),
    "matlab.net.ArrayFormat.xml",
  ];
  assert.equal(run(bad.map((c, k) => `try, x = ${c}; disp('no error: ${k}'), catch, end`)), "");
  assert.match(run([`try, x = string(${Q}('a', true)); catch e, disp(e.message), end`]), /logical .* is not supported in Sagebrush/);
});
