import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/data_categorical.py. The expected values follow from the rules of the functions' documentation.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
// each expression's value as compact text
const values = (setup: string[], cases: [string, string][]) => {
  const out = run([...setup, ...cases.map(([c]) => `disp(jsonencode(${c}))`)]);
  assert.deepEqual(out.trimEnd().split("\n").map((s, i) => [cases[i]?.[0], s]), cases);
};
const errors = (setup: string[], cases: [string, RegExp][]) => {
  const out = run([...setup, ...cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`)]).trimEnd().split("\n");
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

test("categorical: values, value sets, names and what is undefined", () => {
  values([], [
    ['categories(categorical(["elm" " oak" "elm " "" missing "ash"]))', '["ash","elm","oak"]'],
    ['isundefined(categorical({"b", "", "a"}))', "[false,true,false]"],
    ["categories(categorical([7 -2 NaN 7 0.5]))", '["-2","0.5","7"]'],
    ["cellstr(categorical([7 9 8], [9 7]))", '["7","9","<undefined>"]'],
    ['cellstr(categorical([4 5 NaN 6], [4 5 NaN], ["x" "y" "none"]))', '["x","y","none","<undefined>"]'],
    ['categories(categorical([1 2 3], [1 2 3], ["odd" "even" "odd"]))', '["odd","even"]'],
    ['cellstr(categorical([1 2 3], [1 2 3], ["odd" "even" "odd"]))', '["odd","even","odd"]'],
    ['cellstr(categorical(["q" missing ""], ["q" missing], ["Q" "gone"]))', '["Q","gone","<undefined>"]'],
    ["categories(categorical(int16([300 -4])))", '["-4","300"]'],
    ["categories(categorical(uint64(1234567)))", '["1234567"]'],
    ["categories(categorical([1 Inf -Inf]))", '["-Inf","1","Inf"]'],
    ["cellstr(categorical([true false], [false true], {'no', 'yes'}))", '["yes","no"]'],
    ["cellstr(categorical(days([1 3]), days([3 1]), {'three', 'one'}))", '["one","three"]'],
    ["size(categorical(zeros(0, 3)))", "[0,3]"],
    ["size(categorical([]))", "[0,0]"],
    ["size(categorical(ones(2, 3, 2)))", "[2,3,2]"],
    ['isordinal(categorical(categorical(["a" "b"]), Ordinal=true))', "true"],
    ["isprotected(categorical(1, Ordinal=true))", "true"],
    ["isprotected(categorical(1, 'Protected', true))", "true"],
    ["isordinal(5)", "false"],
  ]);
  errors([], [
    ["categorical([1 1.000001])", /too close/],
    ["categorical(123456)", /default category name of 123456 is not supported/],
    ["categorical([1 2], [1 1])", /unique/],
    ["categorical([1 2], [1 2], {'a'})", /number of category names/],
    ["categorical([1 2], [1 2], {'a', ''})", /empty/],
    ["categorical([1 2], [1 NaN])", /needs a category name/],
    ["categorical([1 2], {'1', '2'})", /class of the input/],
    ["categorical(1i)", /complex/],
    ["categorical({1, 2})", /character vectors only/],
    ["categorical(1, Ordinal=true, Protected=false)", /always protected/],
    ["categorical()", /[Nn]ot enough input/],
  ]);
});

test("categorical: display in the Command Window", () => {
  assert.equal(run(['c = categorical(["ab" "c"; "" "defg"])', "d = c(1)", "e = c(:, 1)", "f = c([], 1)", "g = {d, c}"]), [
    "\nc = \n\n  2×2 categorical array\n\n     ab               c    \n     <undefined>      defg \n\n",
    "\nd = \n\n  categorical\n\n     ab \n\n",
    "\ne = \n\n  2×1 categorical array\n\n     ab \n     <undefined> \n\n",
    "\nf = \n\n  0×1 empty categorical array\n\n",
    "\ng =\n\n  1×2 cell array\n\n    {[ab]}    {2×2 categorical}\n\n",
  ].join(""));
  const wide = run(["w = categorical(1:20)"]);
  assert.match(wide, /Columns 1 through \d+\n\n     1      2 /);
  assert.ok(wide.split("\n").every((l) => l.length < 80));
});

test("categorical: comparison, ordinal order, undefined elements", () => {
  values(['c = categorical(["r" "g" ""]);', 'o = categorical([2 3 1 NaN], 1:3, ["low" "mid" "top"], Ordinal=true);'], [
    ['c == "r"', "[true,false,false]"],
    ['"r" ~= c', "[false,true,true]"],
    ["c == c", "[true,true,false]"],
    ["c ~= c", "[false,false,true]"],
    ["c == {'g', 'g', 'g'}", "[false,true,false]"],
    ['c == "absent"', "[false,false,false]"],
    ['c == categorical(["g" "g" "x"])', "[false,true,false]"],
    ["size(c == c')", "[3,3]"],
    ['o > "low"', "[true,true,false,false]"],
    ['"mid" <= o', "[true,true,false,false]"],
    ["o < o(2)", "[true,false,true,false]"],
    ["cellstr(max(o))", '["top"]'],
    ["cellstr(min(o))", '["low"]'],
    ["cellstr(sort(o))", '["low","mid","top","<undefined>"]'],
    ["cellstr(sort(o, 'descend'))", '["<undefined>","top","mid","low"]'],
    ["ismissing(c)", "[false,false,true]"],
    ["anymissing(o)", "true"],
    ["cellstr(max(o, [], 2))", '["top"]'],
    ["isequal(c, c)", "false"],
    ["isequaln(c, c)", "true"],
    ["isequal(c(1:2), reordercats(c(1:2), [2 1]))", "true"],
    ["isequal(o(1:2), c(1:2))", "false"],
    ['ismember(c, ["g" "z"])', "[false,true,false]"],
    ['ismember("r", c)', "true"],
  ]);
  errors(['c = categorical(["r" "g"]);', 'o = categorical([2 3], 1:3, ["low" "mid" "top"], Ordinal=true);'], [
    ['c < "r"', /only for ordinal/],
    ['o < "none"', /'none' is not a category/],
    ["o == c", /ordinal/],
    ["c == 1", /not with double/],
    ["c + 1", /Operator '\+' is not supported/],
    ["-c", /Operator '-'/],
    ["max(c)", /must be ordinal/],
    ["c == categorical([1 2 3])", /incompatible sizes|Arrays have/],
    ["strcmp(c, 'r')", /use ==/],
    ["sin(c)", /not supported/],
    ["max(o, 2)", /another value/],
    ["ismissing(c, categorical({'g'}))", /indicator/],
    ["standardizeMissing(c, categorical({'g'}))", /not supported/],
    ["upper(c)", /string first/],
    ["sprintf('%s', c)", /string first/],
  ]);
});

test("categorical: indexing, assignment, growth, deletion, joining", () => {
  values(['c = categorical(["r" "g" "r"]);', 'd = c; d(5) = "b"; d(1) = "";', "e = c; e(2) = [];", 'm = c; m([1 3]) = ["k" "a"];',
    'o = categorical([1 2], 1:2, ["lo" "hi"], Ordinal=true);', 'n(2, 2) = categorical("z");', "f = c; f(2) = missing; g = c; g(:) = c(2);"], [
    ["cellstr(d)", '["<undefined>","g","r","<undefined>","b"]'],
    ["categories(d)", '["g","r","b"]'],
    ["cellstr(c)", '["r","g","r"]'],
    ["cellstr(e)", '["r","r"]'],
    ["categories(e)", '["g","r"]'],
    ["categories(m)", '["g","r","a","k"]'],
    ["isundefined(n)", "[[true,true],[true,false]]"],
    ["cellstr(f)", '["r","<undefined>","r"]'],
    ["cellstr(g)", '["g","g","g"]'],
    ['cellstr(c(c == "r"))', '["r","r"]'],
    ["size(c(:))", "[3,1]"],
    ["size(c')", "[3,1]"],
    ['categories([c categorical(["a" "g"])])', '["g","r","a"]'],
    ['cellstr([c "a" {\'g\'} missing])', '["r","g","r","a","g","<undefined>"]'],
    ["size([c; c])", "[2,3]"],
    ["size([c []])", "[1,3]"],
    ["cellstr(reshape([o; o], 1, 4))", '["lo","lo","hi","hi"]'],
    ["isordinal([o o])", "true"],
    ["cellstr(repmat(o, 1, 2))", '["lo","hi","lo","hi"]'],
    ["cellstr(fliplr(o))", '["hi","lo"]'],
    ["size(reshape(c, 3, 1))", "[3,1]"],
    ["cellstr(unique(c))", '["g","r"]'],
  ]);
  errors(['c = categorical(["r" "g"], Protected=true);', 'o = categorical([1 2], 1:2, ["lo" "hi"], Ordinal=true);'], [
    ['c(1) = "new"', /'new'.*protected/],
    ['[c "new"]', /protected/],
    ["[c categorical(\"r\")]", /protected/],
    ["[o reordercats(o, [2 1])]", /same categories in the same order/],
    ["[c o]", /[Oo]rdinal/],
    ["c(1) = 5", /class double/],
    ["[c 5]", /class double/],
    ["c(9)", /exceed/],
    ["c{1}", /[Bb]race/],
    ["c.name", /name/],
  ]);
});

test("categorical: the functions that change categories", () => {
  values(['c = categorical(["b" "a" "d" "b"]);', "o = categorical([1 2 4], 1:4, {'w', 'x', 'y', 'z'}, 'Ordinal', true);"], [
    ['categories(addcats(c, ["z" "e"]))', '["a","b","d","z","e"]'],
    ["categories(addcats(c, 'c', 'Before', 'd'))", '["a","b","c","d"]'],
    ['cellstr(addcats(o, "v", After="w"))', '["w","x","z"]'],
    ['cellstr(removecats(c, "b"))', '["<undefined>","a","d","<undefined>"]'],
    ["categories(removecats(o))", '["w","x","z"]'],
    ["categories(c(1:2))", '["a","b","d"]'],
    ["categories(mergecats(c, {'b', 'd'}))", '["a","b"]'],
    ["cellstr(mergecats(c, {'a', 'b'}, 'n'))", '["n","n","d","n"]'],
    ["categories(mergecats(o, {'x', 'y'}, 'm'))", '["w","m","z"]'],
    ["cellstr(renamecats(c, {'p', 'q', 'r'}))", '["q","p","r","q"]'],
    ["categories(renamecats(c, {'d', 'a'}, {'D', 'A'}))", '["A","b","D"]'],
    ["categories(reordercats(c, {'d', 'a', 'b'}))", '["d","a","b"]'],
    ["categories(reordercats(reordercats(c, [3 1 2])))", '["a","b","d"]'],
    ["cellstr(setcats(c, {'d', 'q', 'a'}))", '["<undefined>","a","d","<undefined>"]'],
    ["iscategory(c, {'a'; 'q'})", "[true,false]"],
    ["size(iscategory(c, {'a'; 'q'}))", "[2,1]"],
    ['categories(c, OutputType="string")', '["a","b","d"]'],
    ['class(categories(c, OutputType="categorical"))', '"categorical"'],
  ]);
  errors(["c = categorical({'b', 'a', 'd'});", "o = categorical(1:3, Ordinal=true);"], [
    ["addcats(c, 'a')", /category already/],
    ["addcats(o, 'n')", /Before or After/],
    ["removecats(c, 'n')", /not a category/],
    ["mergecats(o, {'1', '3'})", /consecutive/],
    ["mergecats(c, {'a', 'b'}, 'd')", /not merged/],
    ["renamecats(c, {'a', 'b'})", /number of new names/],
    ["renamecats(c, 'a', 'b')", /must not be one of/],
    ["reordercats(c, [1 2])", /permutation/],
    ["reordercats(c, [1 1 2])", /permutation/],
    ["setcats(c, {'a', 'a'})", /unique/],
    ["categories(5)", /must be a categorical array/],
    ["isundefined(5)", /must be a categorical array/],
  ]);
});

test("categorical: counting and combining", () => {
  values(["c = categorical([1 2 9; 2 2 1], [1 2 3]);", 'r = c(1, :);', 'p = categorical(["a" "b"]) .* categorical(["y" "x"]);'], [
    ["countcats(c)", "[[1,0,1],[1,2,0],[0,0,0]]"],
    ["countcats(c, 2)", "[[1,1,0],[1,2,0]]"],
    ["countcats(r)", "[1,1,0]"],
    ["countcats(r')", "[1,1,0]"],
    ["size(countcats(r'))", "[3,1]"],
    ["size(countcats(c, 3))", "[2,3,3]"],
    ["size(countcats(categorical(zeros(0, 4))))", "[0,4]"],
    ["histcounts(c)", "[2,3,0]"],
    ["histcounts(c, {'2', '1'})", "[3,2]"],
    ["histcounts(c(:, 1:2), 'Normalization', 'probability')", "[0.25,0.75,0]"],
    ["histcounts(c, 'Normalization', 'cumcount')", "[2,5,5]"],
    ["cellstr(p)", '["a y","b x"]'],
    ["categories(p)", '["a x","a y","b x","b y"]'],
  ]);
});

test("categorical: many elements", () => {
  // (each of 7 values 100000 / 7 times, one more for the first 5)
  values(["c = categorical(mod(0:99999, 7));"], [["countcats(c)", "[14286,14286,14286,14286,14286,14285,14285]"], ["nnz(c == '3')", "14286"]]);
});

test("categorical: bars and histograms of categories", () => {
  values(["x = categorical({'m', 's', 'l'}); x = reordercats(x, {'s', 'm', 'l'});", "b = bar(x, [5 3 8]);", "y = b.YData; t = xticklabels; close;",
    "h = barh(x, [5 3 8]); u = yticklabels; close;", "g = histogram(categorical([1 1 2 NaN]), BarWidth=0.4); v = g.Values; w = g.BarWidth; k = xticklabels; close;"], [
    ["y", "[3,5,8]"],
    ["t", '["s","m","l"]'],
    ["u", '["s","m","l"]'],
    ["v", "[2,1]"],
    ["w", "0.4"],
    ["k", '["1","2"]'],
    ["size(b)", "[1,1]"],
  ]);
  errors([], [
    ["bar(categorical({'a', 'a'}), [1 2])", /each of its categories once/],
    ["pie(categorical({'a', 'a'}))", /not supported/],
    ["histogram(categorical(1:3), NumDisplayBins=2)", /not supported/],
  ]);
});

test("categorical: an assignment that fails adds no categories", () => {
  values(['a = categorical(["x" "y"]);', 'try, a(1:2) = ["a" "b" "c"]; catch, end', "b = a; b(2) = \"z\";"], [
    ["categories(a)", '["x","y"]'],
    ["categories(b)", '["x","y","z"]'],
  ]);
});

test("categorical: a histogram's heights follow its data and normalization, and are read-only", () => {
  values(["h = histogram(categorical([1 1 2 2 2]));", "h.Normalization = 'probability'; p = h.Values;", "h.Data = categorical([1 2 2 3]); d = h.Values;", "l = get(gca, 'XTickLabel');",
    "h.Normalization = 'count'; try, h.Data = 5; catch, end; c = h.Values;", "h.Categories = {'3', '2'}; k = h.Values;",
    "figure; g = histogram(categorical([1 1 2]), {'2'}); g.Data = categorical([2 2 2 1]); g = g.Values;",
    "try, h.Values = [99 88]; catch e, x = e.message; end; try, h.Data = 5; catch e, y = e.message; end; try, h.NumDisplayBins = 1; catch e, z = e.message; end; close all"], [
    ["p", "[0.4,0.6]"], ["d", "[0.25,0.5,0.25]"], ["l", '["1","2","3"]'], ["c", "[1,2,1]"], ["k", "[1,2]"], ["g", "3"],
    ["[contains(x, 'read-only') contains(y, 'categorical') contains(z, 'not supported')]", "[true,true,true]"],
  ]);
});

test("categorical: a part of a histogram's data is set as the whole is; a refused change leaves everything", () => {
  values(['h = histogram(categorical(["a" "a" "b"]));', 'h.Data(1) = "b"; v = h.Values; y = h.YData; same = isequal(h.Values, histcounts(h.Data));', "h.Data(end+1) = 'c'; w = h.Values; c = h.Categories;",
    "try, h.Values(1) = 99; catch e, x = e.message; end; try, h.YData(2) = 5; catch, end; u = [h.Values(:)' h.YData(:)'];",
    'g = histogram(categorical(["a" "a" "b"]), {\'b\'}); try, g.Categories = 42; catch e, z = e.message; end; k = g.Categories; n = g.Values; g.Categories{1} = \'a\'; m = g.Values; close all'], [
    ["v", "[1,2]"], ["y(:)'", "[1,2]"], ["same", "true"], ["w", "[1,2,1]"], ["c", '["a","b","c"]'], ["u", "[1,2,1,1,2,1]"],
    ["[contains(x, 'read-only') contains(z, 'Categories must be')]", "[true,true]"], ["k", '["b"]'], ["n", "1"], ["m", "2"],
  ]);
});
