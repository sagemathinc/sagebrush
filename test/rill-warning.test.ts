import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// R 4.5.3, LC_ALL=C.UTF-8, TZ=UTC, Rscript --vanilla - on stdin. As in the
// corpus, omit only the Rscript wrapper's final "Execution halted" line.
const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const CASES: [string, string, string, number][] = [
  ["warning(\"one\"); x <- warning(\"id=\", 7L, \" \", TRUE, \" \", NA); print(x)\n",
   "[1] \"id=7 TRUE NA\"\n", "Warning message:\none \nWarning message:\nid=7 TRUE NA \n", 0],
  ["warning(); warning(NULL); warning(c(\"a\",\"b\"), 1:3, x=FALSE, sep=\"!\")\n",
   "", "Warning message:\n \nWarning message:\n \nWarning message:\nab123FALSE! \n", 0],
  ["f <- function(x) {warning(\"n=\", x); warning(\"quiet call\", call.=FALSE); warning(\"end\")}; f(2)\n",
   "", "Warning messages:\n1: In f(2) : n=2\n2: quiet call \n3: In f(2) : end\n", 0],
  ["f <- function(x) warning(x); f(\"A\"); print(f(\"b\")); print(warning(\"hey\"))\n",
   "[1] \"b\"\n[1] \"hey\"\n", "Warning message:\nIn f(\"A\") : A\nWarning message:\nIn f(\"b\") : b\nWarning message:\nIn print(warning(\"hey\")) : hey\n", 0],
  ["f <- function(...) warning(...); f(\"A\", 3, call.=FALSE); f(\"B\", immediate.=FALSE, noBreaks.=FALSE)\n",
   "", "Warning message:\nA3 \nWarning message:\nIn f(\"B\", immediate. = FALSE, noBreaks. = FALSE) : B\n", 0],
  ["g <- function(x) x; g(warning(\"forced\"))\n",
   "", "Warning message:\nIn g(warning(\"forced\")) : forced\n", 0],
  ["{warning(\"before\"); sqrt(-1); warning(\"after\"); 42}\n",
   "[1] 42\n", "Warning messages:\n1: before \n2: In sqrt(-1) : NaNs produced\n3: after \n", 0],
  ["f <- function() {warning(\"first\");stop(\"bad\")}; f()\n",
   "", "Error in f() : bad\nIn addition: Warning message:\nIn f() : first\n", 1],
  ["warning(call.={cat(\"call\");FALSE},{cat(\"msg\");\"x\"})\n",
   "msgcall", "Warning message:\nx \n", 0],
  ["suppressWarnings(warning(\"x\")); suppressWarnings(invisible(4)); suppressWarnings({warning(\"a\"); 3}); suppressWarnings(sqrt(-1))\n",
   "[1] 3\n[1] NaN\n", "", 0],
  // Mutant: clearing the queue on entry to suppressWarnings loses "before".
  ["{warning(\"before\"); suppressWarnings({sqrt(-1);warning(\"inner\")});warning(\"after\");42}\n",
   "[1] 42\n", "Warning messages:\n1: before \n2: after \n", 0],
  ["x <- 0; suppressWarnings({x <- x+1; suppressWarnings(warning(\"x\")); warning(\"y\"); x}, classes=\"warning\"); print(x)\n",
   "[1] 1\n[1] 1\n", "", 0],
  ["suppressWarnings(x <- as.integer(\"bad\")); print(x); print(suppressWarnings(warning(\"abc\")))\n",
   "[1] NA\n[1] \"abc\"\n", "", 0],
  ["f <- function() {suppressWarnings({warning(\"d\");return(3)});4}; f();warning(\"outside\")\n",
   "[1] 3\n", "Warning message:\noutside \n", 0],
  ["{tryCatch(suppressWarnings({warning(\"x\"); stop(\"bad\")}), error=function(e) conditionMessage(e)); warning(\"after\")}\n",
   "", "Warning message:\nafter \n", 0],
  ["{warning(\"first\");suppressWarnings({warning(\"x\");stop(\"bad\")})}\n",
   "", "Error in withCallingHandlers(expr, warning = function(w) if (inherits(w,  : \n  bad\nIn addition: Warning message:\nfirst \n", 1],
  ["suppressWarnings()\n",
   "", "Error in suppressWarnings() : argument \"expr\" is missing, with no default\n", 1],
  ["warnings(); print(length(warnings())); warning(\"one\"); w <- warnings(); warning(\"two\"); print(w); warnings()\n",
   "[1] 0\nWarning message:\none\nWarning message:\ntwo\n", "Warning message:\none \nWarning message:\ntwo \n", 0],
  ["f <- function(x) warning(x); {warning(\"ok\"); f(3); sqrt(-1)}; warnings(); print(names(warnings())); print(warnings()[[2]]); print(class(warnings()))\n",
   "[1] NaN\nWarning messages:\n1: ok\n2: In f(3) : 3\n3: In sqrt(-1) : NaNs produced\n[1] \"ok\"            \"3\"             \"NaNs produced\"\nf(3)\n[1] \"warnings\"\n", "Warning messages:\n1: ok \n2: In f(3) : 3\n3: In sqrt(-1) : NaNs produced\n", 0],
  ["warning(\"x\"); {warning(\"y\"); warnings()}; suppressWarnings(warning(\"z\")); warnings()\n",
   "Warning message:\nx\nWarning message:\ny\n", "Warning message:\nx \nWarning message:\ny \n", 0],
  ["for(i in 1:11)warning(i);warnings()\n",
   "Warning messages:\n1: 1\n2: 2\n3: 3\n4: 4\n5: 5\n6: 6\n7: 7\n8: 8\n9: 9\n10: 10\n11: 11\n", "There were 11 warnings (use warnings() to see them)\n", 0],
  ["for(i in 1:51) warning(i); print(length(warnings())); print(names(warnings())[50])\n",
   "[1] 50\n[1] \"50\"\n", "There were 50 or more warnings (use warnings() to see the first 50)\n", 0],
  ["warning(\"abc\\n\"); warnings()\n",
   "Warning message:\nabc\n\n", "Warning message:\nabc\n \n", 0],
  ["f<-function() warning(paste(rep(\"a\", 70), collapse=\"\")); f(); warnings()\n",
   "Warning message:\nIn f() : aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n", "Warning message:\nIn f() :\n  aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n", 0],
  ["f <- function(i) warning(\"n=\", i); x <- lapply(1:2, f); warnings()\n",
   "Warning messages:\n1: In FUN(X[[i]], ...) : n=1\n2: In FUN(X[[i]], ...) : n=2\n", "Warning messages:\n1: In FUN(X[[i]], ...) : n=1\n2: In FUN(X[[i]], ...) : n=2\n", 0],
  ["suppressWarnings({warning(\"x\");return(1)})\n",
   "", "Error in withCallingHandlers(expr, warning = function(w) if (inherits(w,  : \n  no function to return from, jumping to top level\n", 1],
  ["for(i in 1:3){suppressWarnings({warning(\"a\");break})};warning(\"b\")\n",
   "", "Warning message:\nb \n", 0],
  ["warning(\"x\"); suppressWarnings(1.5L)\n",
   "[1] 1.5\n", "Warning message:\nx \nWarning message:\ninteger literal 1.5L contains decimal; using numeric value \n", 0],
  ["f <- function() {on.exit(warning(\"bye\")); warning(\"here\"); 42}; f()\n",
   "[1] 42\n", "Warning messages:\n1: In f() : here\n2: In f() : bye\n", 0],
  ["f <- function(...) suppressWarnings(...); f({warning(\"x\"); 42})\n",
   "[1] 42\n", "", 0],
  ["warning(1+2i,\" \", factor(c(\"a\",\"b\")))\n",
   "", "Warning message:\n1+2i ab \n", 0],
];

const REFUSED: [string, string][] = [
  ["warning(\"x\", immediate.=TRUE)\n", "warning(immediate. = TRUE)"],
  ["warning(\"x\", noBreaks.=TRUE)\n", "warning(noBreaks. = TRUE)"],
  ["warning(cat(\"unforced\"), domain=NA)\n", "warning(domain =)"],
  ["cnd <- tryCatch(stop(\"x\"), error=function(e) e); warning(cnd)\n", "warning() with a condition object"],
  ["suppressWarnings(warning(\"x\"), classes=\"message\")\n", "suppressWarnings(classes =) other than \"warning\""],
  ["suppressWarnings(1, classes={cat(\"unforced\"); \"warning\"})\n", "suppressWarnings(classes =) other than \"warning\""],
  ["warnings(cat(\"unforced\"))\n", "warnings() with arguments"],
  ["suppressWarnings(options(warn=1))\n", "options(warn =)"],
  ["suppressWarnings(options(warn=2))\n", "options(warn =)"],
];

test("warning(), suppressWarnings() and warnings()", { timeout: 300000 }, async t => {
  const got = run([...CASES, ...REFUSED].map(([p]) => p));
  for (const [i, [p, out, err, status]] of CASES.entries()) {
    await t.test(p.trim(), () => assert.deepEqual(got[i], [out, err, status]));
  }
  for (const [i, [p, what]] of REFUSED.entries()) {
    await t.test(p.trim(), () => {
      assert.deepEqual(got[CASES.length + i], ["", "Error: Sagebrush's R doesn't support " + what + " yet\n", 1]);
    });
  }
});
