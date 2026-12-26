// matlab-jit-fuzz.mjs SEED N [int]: a MATLAB program of N random %#jit functions, each called with several arguments in
// try/catch; int: with integer classes and growing arrays. Compiled and interpreted, it must print the same.
const [seed, N] = process.argv.slice(2).map(Number), INT = process.argv[4] === "int";
const CLS = ["int32", "uint8", "int8", "uint32", "int16", "uint16"][seed % 6];
let s = seed * 7919 + 13;
const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const R = (n) => Math.floor(rnd() * n), pick = (a) => a[R(a.length)], p = (x) => rnd() < x;
const scal = ["a", "b", "c", "d"], arrs = ["X", "Y", "Z"];
let loopVars = [], depth = 0, wc = 0, fnIx = 0;
const lit = () => pick(["0", "1", "2", "3", "-1", "0.5", "-0", "1e10", "4", "7", "0.1", "-2.5", "1e-3", "Inf", "NaN", "pi", "eps"].concat(["1", "2", "3", "2", "3"]));
const ivar = () => (loopVars.length && p(0.75) ? pick(loopVars) : pick(["1", "2", "3", "n", "end", "end-1", "1", "2"]));
const ix = () => (p(0.8) ? ivar() : p(0.5) ? `${ivar()}+1` : p(0.5) ? `mod(${pick(["a", "n", ...loopVars])},3)+1` : `(${num(1)})`);
const el = () => { const A = pick(arrs); if (p(0.6)) return p(0.5) ? `${A}(${pick(["1", "end", ...loopVars, "1"])})` : `${A}(${pick(["1", "end", ...loopVars])},${pick(["1", "end", ...loopVars])})`; return p(0.5) ? `${A}(${ix()})` : `${A}(${ix()},${ix()})`; };
function num(d) {
  if (d <= 0) return p(0.45) ? pick([...scal, "n", ...loopVars, ...loopVars]) : p(0.5) ? lit() : el();
  if (INT && p(0.2)) return pick([`${CLS}(${num(d - 1)})`, `double(${num(d - 1)})`, `idivide(${CLS}(${num(0)}),${CLS}(${num(0)}))`, `bitand(${pick(["a", "n", "c", "5"])},${pick(["n", "3", ...loopVars])})`, `bitshift(${pick(["n", "7", ...loopVars])},${pick(["1", "-1", "2"])})`, `intmax('${CLS}')`, `bitxor(${CLS}(${num(0)}),${pick(["3", "n"])})`, "Q(" + ix() + ")"]);
  switch (R(13)) {
    case 0: case 1: case 2: case 3: return `(${num(d - 1)} ${pick(["+", "-", "*", ".*", "/", "./", "-", "+"])} ${num(d - 1)})`;
    case 4: return `${pick(["-", "-", "+"])}${num(0)}`;
    case 5: return `${pick(["abs", "floor", "ceil", "fix", "round", "sqrt", "sin", "cos", "exp", "sign", "log", "tan", "atan", "log2"])}(${num(d - 1)})`;
    case 6: return `${pick(["mod", "rem", "max", "min"])}(${num(d - 1)},${num(d - 1)})`;
    case 7: return `(${num(d - 1)})^${pick(["2", "3", "0.5", "-1", "(" + num(0) + ")", "0"])}`;
    case 8: return pick([`numel(${pick(arrs)})`, `size(${pick(arrs)},${pick(["1", "2", "3"])})`, `length(${pick(arrs)})`, "nargin"]);
    case 9: return p(0.3) && fnIx ? `f${R(fnIx)}(${num(0)},${pick([...arrs, num(0)])},${pick(["2", "3"])})` : num(d - 1);
    case 10: return p(0.3) ? cond(1) : num(d - 1);
    default: return num(d - 1);
  }
}
function cond(d) {
  if (d <= 0) return p(0.85) ? `${num(1)} ${pick(["<", "<=", ">", ">=", "==", "~="])} ${num(1)}` : pick([num(0), "true", "false", `isnan(${num(0)})`, `isempty(${pick(arrs)})`, "u"]);
  switch (R(5)) {
    case 0: case 1: return `(${cond(d - 1)}) ${pick(["&&", "||", "&", "|"])} (${cond(d - 1)})`;
    case 2: return `~(${cond(d - 1)})`;
    default: return cond(d - 1);
  }
}
const arrE = (d) => {
  if (d <= 0) return p(0.8) ? pick(arrs) : pick([`zeros(n)`, `ones(n,2)`, `ones(2,n)`, `zeros(size(${pick(arrs)}))`, `[${num(0)} ${num(0)}]`, `[${num(0)}; ${num(0)}]`, `[${num(0)},${num(0)};1,2]`]);
  switch (R(8)) {
    case 0: case 1: return `(${arrE(d - 1)} ${pick(["+", "-", ".*", "./"])} ${arrE(d - 1)})`;
    case 2: return `(${arrE(d - 1)} ${pick(["+", "-", "*", "/", ".*", "<", "=="])} ${num(0)})`;
    case 3: return `(${num(0)} ${pick(["+", "-", "*", "./"])} ${arrE(d - 1)})`;
    case 4: return `${arrE(d - 1)}'`;
    case 5: return `${pick(["abs", "floor", "sin", "sqrt", "exp", "round", "-", "isnan", "~"])}(${arrE(d - 1)})`;
    default: return arrE(d - 1);
  }
};
const arrI = (d) => pick([`(Q + ${num(0)})`, `(Q .* ${num(0)})`, `-Q`, `Q'`, `abs(Q)`, `${CLS}(${arrE(0)})`, `(Q + Q)`, `(Q ./ ${num(0)})`, `zeros(1,n,'${CLS}')`, `(${num(0)} - Q)`]);
const block = (n, inLoop, ind) => Array.from({ length: 1 + R(n) }, () => stmt(inLoop, ind)).join("");
function stmt(inLoop, ind) {
  const k = R(20), i2 = ind + "  ";
  if (depth > 2 && k >= 10) return `${ind}${pick(scal)} = ${num(1)};\n`;
  depth++;
  let r;
  if (INT && k < 3) r = `${ind}${pick([`Q(${ix()}) = ${num(1)}`, `Q(end+1) = ${num(1)}`, `W(end+1) = ${num(0)}`, `V(numel(V)+1) = ${num(0)}`, `P(${ix()}) = ${num(1)}`, `Q = ${arrI(1)}`, `P(${ix()},${ix()}) = ${num(0)}`, `${pick(arrs)}(${pick(arrs)}(1)*0+${ix()}) = ${num(0)}`, `X(end+1) = ${num(0)}`])};\n`;
  else if (k < 5) r = `${ind}${pick(scal)} = ${num(2)};\n`;
  else if (k < 6) r = `${ind}u = ${cond(1)};\n`;
  else if (k < 9) r = `${ind}${el()} = ${p(0.1) ? cond(0) : num(1)};\n`;
  else if (k < 11) r = `${ind}${pick(arrs)} = ${arrE(2)};\n`;
  else if (k < 14) r = `${ind}if ${cond(1)}\n${block(2, inLoop, i2)}${p(0.3) ? `${ind}elseif ${cond(1)}\n${block(2, inLoop, i2)}` : ""}${p(0.5) ? `${ind}else\n${block(2, inLoop, i2)}` : ""}${ind}end\n`;
  else if (k < 17) {
    const v = pick(["i", "j", "k", ...scal.slice(3)]);
    const range = pick(["1:n", "1:n", "1:2", "n:-1:1", `1:numel(${pick(arrs)})`, `1:size(${pick(arrs)},1)`, `2:n-1`, `0.1:0.3:n`, `1:0.5:3`, `[3 1 2]`, `X`, `3:-2:0`, `1:0`, `n`, `a:b`, `-1:c`].slice(0, p(0.7) ? 8 : 16));
    // (bounded: a:b may be long, so it is guarded)
    const g = /^a:b|c$/.test(range);
    loopVars.push(v);
    const body = block(3, true, i2);
    loopVars.pop();
    r = g ? `${ind}if abs(a) < 20 && abs(b) < 20 && abs(c) < 20\n${ind}for ${v} = ${range}\n${body}${ind}end\n${ind}end\n` : `${ind}for ${v} = ${range}\n${body}${ind}end\n`;
  } else if (k < 18) { const w = `w${wc++}`; r = `${ind}${w} = 0;\n${ind}while ${w} < ${2 + R(4)} && (${cond(1)})\n${i2}${w} = ${w} + 1;\n${block(2, true, i2)}${ind}end\n`; }
  else if (k < 19 && inLoop) r = `${ind}if ${cond(0)}, ${pick(["break", "continue"])}; end\n`;
  else if (p(0.2)) r = `${ind}if ${cond(0)}, return; end\n`;
  else r = `${ind}[${pick(scal)}, ${pick([...scal, "u", "~"])}] = ${pick([`size(${pick(arrs)})`, fnIx ? `f${R(fnIx)}(a,X,2)` : "size(X)"])};\n`;
  depth--;
  return r;
}
let out = "", calls = "";
const As = ["1", "-0", "NaN", "2.5", "-3", "true", "Inf", "0.1", ...(INT ? [`${CLS}(7)`, `${CLS}(100)`, `${CLS}(-3)`] : [])], Xs = ["[1 2 3]", "[1 2;3 4]", "[0.5;-1;3]", "magic(3)", "5", "zeros(0,3)", "zeros(3,0)", "[1 0 1]==1", "magic(4)", "rand(4)>2", "ones(4)", "magic(4)", "[NaN 1;Inf -0]", "ones(3,2)", "[]", "[4 5]", ...(INT ? [`${CLS}([1 2;3 4])`, `${CLS}([5 6 7])`] : [])], Ns = ["2", "3", "2", "4", "3", "1", "0"];
for (let f = 0; f < N; f++) {
  fnIx = f; wc = 0; loopVars = [];
  const outs = pick(["[r,q,X]", "[r,q]", "r", "[X,r]", "[Y,X]", "[r,Z,Y]", "[r,q,a]"]);
  const init0 = INT ? `  Q = ${CLS}([1 2 3]); W = [];\n` : "";
  const init = init0 + (p(0.93) ? "  b = 1; c = 0; d = -1; Y = zeros(3); Z = X; u = true; r = 7; q = a;\n" : "  b = 1; Y = X; c = 2; if a > 1, Z = X; end\n");
  out += `function ${outs} = f${f}(a,X,n)\n%#jit\n${init}${block(7, false, "  ")}${/\br\b/.test(outs) ? "  r = a + b;\n" : ""}${/\bq\b/.test(outs) ? `  q = ${pick(["c", "d", "u", "Y", "Z", "numel(X)", ...(INT ? ["Q", "W", "Q", "P"] : [])])};\n` : ""}end\n`;
  const m = outs.split(",").length;
  for (let k = 0; k < 6; k++) {
    const args = [pick(As), pick(Xs), pick(Ns)], L = Array.from({ length: k === 5 ? 1 : m }, (_, q) => `v${q}`);
    calls += `fprintf('f${f} %d:', ${k}); try, A0 = ${args[1]}; [${L.join(",")}] = f${f}(${args[0]}, A0, ${args[2]}); ${L.map((v) => `sh(${v});`).join(" ")} sh(A0); catch e, fprintf(' ERR %s', e.message); end, fprintf('\\n');\n`;
  }
}
console.log(calls + out + "function sh(v)\nfprintf(' <%s %s: %s>', class(v), mat2str(size(v)), sprintf('%.17g ', double(v(:))));\nend");
