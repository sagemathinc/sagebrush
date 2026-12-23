import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// try() (lib/_rill/tries.py): expr's value and visibility when it ends normally; an R error caught, its text
// ("Error in <call> : <message>", wrapped as the top-level error's header, "Error : <message>" without a call) written
// to stderr unless silent, and returned invisibly as a "try-error" with its condition; stop() in expr under try's own
// call; a returned condition is a value; the caller's bindings and data environments don't reach the handler;
// pending warnings follow the error ("In addition:"); a missing expr is the error caught; return() and break pass
// through. Expected outputs: the oracle's (R 4.5.3, LC_ALL=C.UTF-8): stdout and stderr each. Before this, the program
// failed at its first line: try was not implemented.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const PROGRAM = "try(stop(\"boom\"))\nr <- try(stop(\"boom\"), silent = TRUE)\nclass(r)\ncat(r)\ninherits(r, \"try-error\")\nf <- function(x) { if (x < 0) stop(\"negative input\") ; sqrt(x) }\ntry(f(-1))\nv <- try(f(4)); v\ntry(log(-1))\ng <- function() try(stop(\"inner\"))\ng()\ntry(stop(\"a message that is quite long so that the error line wraps around here\"))\nh <- function(aaaaaaaaaaaaaaaaaaaaaaaa) stop(\"a message of moderate length here\")\ntry(h(1))\nx <- try(sqrt(\"a\"), silent = TRUE); cat(x)\ntry(stop(\"e1\")); cat(\"after\\n\")\nres <- try(1 + 1); res\ne <- attr(r, \"condition\"); conditionMessage(e)\nk <- function(v) { r <- try(log(v), silent = TRUE); if (inherits(r, \"try-error\")) \"failed\" else r }\nk(10); k(\"a\")\nfor (i in 1:3) { r <- try(if (i == 2) stop(\"two\") else i, silent = TRUE); cat(class(r), \"\\n\") }\ntry(stop(\"multi\\nline\"))\ne <- tryCatch(stop(\"x\"), error = function(e) e); flag <- FALSE; z <- try(e, silent = {flag <- TRUE; TRUE}); flag\nf <- function(tryCatch) try(42); f(function(...) 99)\nwith(list(x = 7), try(x + 1))\n{try({log(-1); stop(\"first\")}); try(stop(\"second\"))}\nf <- function(x) stop(\"bad\"); try(f(1e+05), silent = {options(scipen = 999); FALSE}); options(scipen = 0)\nr <- try(silent = TRUE); cat(r)\ng <- function() { try(return(5)); 6 }; g()\nh <- function() { for (i in 1:3) { x <- try(if (i == 2) break else i) }; i }; h()\n";
const R_OUTPUT = "[1] \"try-error\"\nError in try(stop(\"boom\"), silent = TRUE) : boom\n[1] TRUE\n[1] 2\n[1] NaN\nError in sqrt(\"a\") : non-numeric argument to mathematical function\nafter\n[1] 2\n[1] \"boom\"\n[1] 2.302585\n[1] \"failed\"\ninteger \ntry-error \ninteger \n[1] FALSE\n[1] 42\n[1] 8\nError in try(silent = TRUE) : argument \"expr\" is missing, with no default\n[1] 5\n[1] 2\n";
const R_ERRORS = "Error in try(stop(\"boom\")) : boom\nError in f(-1) : negative input\nWarning message:\nIn log(-1) : NaNs produced\nError in try(stop(\"inner\")) : inner\nError in try(stop(\"a message that is quite long so that the error line wraps around here\")) : \n  a message that is quite long so that the error line wraps around here\nError in h(1) : a message of moderate length here\nError in try(stop(\"e1\")) : e1\nError in try(stop(\"multi\\nline\")) : multi\nline\nError in try({ : first\nIn addition: Warning message:\nIn log(-1) : NaNs produced\nError in try(stop(\"second\")) : second\nError in f(1e+05) : bad\n";
const REFUSED: [string, string][] = [
 ["try(stop(\"x\"), outFile = stdout())\n", "try(outFile =)"],
 ["try(stop(\"x\"), silent = NA)\n", "try(silent =) other than TRUE or FALSE"],
 ["print(try(stop(\"x\"), silent = TRUE))\n", "an error or a warning that R reports under a call of its own code"]
];

test("try, as R", { timeout: 300000 }, () => {
  const got = run([PROGRAM, ...REFUSED.map(([p]) => p)]);
  assert.deepEqual(got[0], [R_OUTPUT, R_ERRORS, 0]);
  REFUSED.forEach(([p, what], k) => {
    const [, err, status] = got[1 + k];
    assert.equal(status, 1, p);
    assert.ok(err.includes("doesn't support " + what), p + " " + err);
  });
});
