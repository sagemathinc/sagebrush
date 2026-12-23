// CPython 3.14.10, IPython 9.19.1 / ipykernel 7.4.0 (allow_errors).
// Sage 10.10 gives the same names and values. Keep the exception and note
// lines without the shell's colours, %tb hint or warning about leaving.
module.exports = [
  ["sys.exit()", ""], ["sys.exit(0)", "0"], ["sys.exit(None)", ""], ["sys.exit(1)", "1"],
  ["sys.exit('msg')", "msg"], ["raise SystemExit", ""], ["raise SystemExit('bad exit')", "bad exit"],
  ["raise SystemExit(None)", "None"], ["sys.exit(False)", "False"],
  ["e=SystemExit(1); e.args=('a'*4095+'🚫',); raise e", "a".repeat(4095) + "🚫"],
  ["sys.exit(('bad',))", "bad"], ["sys.exit(())", ""], ["raise SystemExit(('bad',))", "('bad',)"],
  ["sys.exit(('a','b'))", "('a', 'b')"], ["sys.exit((None,))", "None"], ["sys.exit((('bad',),))", "('bad',)"],
  ["class Status(tuple): pass\nsys.exit(Status(('bad',)))", "bad"],
  ["class Done(SystemExit): pass\nsys.exit(Done('bad'))", "bad", "Done"],
  ["ex=SystemExit('bad'); ex.add_note('try again'); raise ex", "bad", "SystemExit", "try again"],
  ["err=SystemExit('bad'); err.add_note('a\\nb'); err.add_note('last'); raise err", "bad", "SystemExit", "a", "b", "last"],
].map(([code, evalue, ename = "SystemExit", ...notes]) => ({
  code, error: { output_type: "error", ename, evalue, traceback: [evalue ? ename + ": " + evalue : ename, ...notes] },
}));
