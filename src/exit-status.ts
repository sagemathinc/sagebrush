// How a program's end becomes an exit status, by CPython's rules, for the Terminal's commands (web/term-run.ts).
// A copy of src/cli.ts's exitCode and guarded, kept apart on purpose: the CLI keeps its own, since moving them out of
// cli.ts changed the minified CLI bundle by 77 KB (identifier renaming, not new code).  A change to one is made to both.
import { R } from "./compile";
import { unbox } from "./runtime/object";

// A SystemExit's status as the process's exit code, by CPython's rule
// (Python/pythonrun.c), from its Python type, not how this runtime holds it:
// None is 0; an integer (bool and int subclasses too) is its value, its low
// byte as the system keeps it, or -1 (255) if it does not fit a long long;
// anything else is written to stderr, and is 1.
export function exitCode(c: any): number {
  if (c === null || c === undefined) return 0;
  let int = false;
  try {
    int = R.typeOf(c).$mro.includes(R.T.int);
  } catch {}
  if (int) {
    try {
      // (its integer as stored, as CPython reads it: an int subclass's __index__ is not asked, CORR-0BE-1)
      const v = BigInt(unbox(c));
      return v >= -(2n ** 63n) && v < 2n ** 63n ? Number(BigInt.asUintN(8, v)) : 255;
    } catch {}
  }
  R.stdout.flush();
  let text: string;
  try {
    text = String(R.str(c));
  } catch {
    text = "(an exit status that could not be written as text)";
  }
  R.stderr.write(text + "\n");
  return 1;
}

// A SystemExit's code as CPython reads it (Python/pythonrun.c, #12672): when a class before SystemExit in the
// exception's MRO defines code or __getattribute__, that is asked (a property, a class attribute, an override);
// otherwise SystemExit's own member, which is never missing (deleted or never set, it is None: a __getattr__ isn't
// asked), the status this runtime keeps (exc.$code).  If the lookup raises, that kept status, as before: the runtime's
// lookup doesn't yet model every case CPython's does (super().code, a descriptor-bound __getattribute__, #16428's
// review), so a raise isn't taken as the program's own.  src/cli.ts, src/exit-status.ts and
// src/notebook-session.ts (the cell's and the kernel's) each have this rule.
function systemExitCode(exc: any): any {
  let asked = false;
  for (const c of R.typeOf(exc).$mro) {
    if (c === R.T.SystemExit) break;
    if (c.$dict.get("code") !== undefined || c.$dict.get("__getattribute__") !== undefined) {
      asked = true;
      break;
    }
  }
  if (!asked) return exc.$code ?? null;
  try {
    return R.getattr(exc, "code");
  } catch {
    return exc.$code ?? null;
  }
}

// Run fn, reporting an uncaught exception as CPython does; returns the exit code.
// (an uncaught KeyboardInterrupt: after its traceback the process ends by
// SIGINT, as CPython's does, so a shell sees 130: endByInterrupt)
export function guarded(fn: () => void, onInterrupt?: () => void): number | null {
  try {
    fn();
    return null;
  } catch (e: any) {
    const exc = R.toPyExc(e);
    if (R.typeOf(exc).$mro.includes(R.T.SystemExit)) return exitCode(systemExitCode(exc));
    R.stdout.flush();
    R.stderr.write(R.formatException(exc));
    if (R.typeOf(exc).$mro.includes(R.T.KeyboardInterrupt)) {
      onInterrupt?.();
      return 130;
    }
    return 1;
  }
}
