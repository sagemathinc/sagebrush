"""probe: functions that show what the evaluator gives a part about the running call, jumps and the search path."""
from ...adapt import DOTS, Closure, Function, Primitive

NONE = Function(Closure())
JOINED = {name: NONE for name in ("given", "force_given", "call_shown", "caller_call", "by_program", "note", "path_labels",
                                  "start_leaving", "start_quiet", "stop_leaving", "parents", "read_clock", "same_args", "running",
                                  "calls_running", "defaults")}
JOINED.update({
    "run_noted": Function(Closure("f", DOTS, required=("f",)), evaluated=False),
    "run_plain": Function(Closure("f", DOTS, required=("f",))),
    "run_named": Function(Closure("f", DOTS, required=("f",))),
    "run_named_plain": Function(Closure("f", DOTS, required=("f",))),
    "run_named_simple": Function(Primitive("f", "x")),
    "solve_for": Function(Closure("f", "at", required=("f", "at"))),
    "call_by": Function(Closure("f", required=("f",))),
    "leaving": Function(Closure("expr", required=("expr",)), evaluated=False),
    "escape": Function(Closure("expr", required=("expr",)), evaluated=False),
    "escape_caught": Function(Closure("expr", required=("expr",)), evaluated=False),
    "leap": Function(Closure("value", required=("value",))),
    "leap_late": Function(Closure("value", required=("value",))),
    "last_of": Function(Closure("expr", "last", required=("expr", "last")), evaluated=False),
    "caught": Function(Closure("expr", required=("expr",)), evaluated=False),
    "caught_other": Function(Closure("expr", "message", required=("expr", "message")), evaluated=False),
    "caught_then": Function(Closure("expr", "then", required=("expr", "then")), evaluated=False),
    "caught_again": Function(Closure("expr", "then", required=("expr", "then")), evaluated=False),
    "closing": Function(Closure("expr", required=("expr",)), evaluated=False),
    "seen<-": Function(Closure("x", "value", required=("x", "value"))),
    "put_on": Function(Closure("what", "name", "pos", required=("what", "name"))),
    "take_off": Function(Closure("name", required=("name",))),
    "path_bad": Function(Closure("how", required=("how",))),
    "path_set": Function(Closure("name", "var", "value", required=("name", "var", "value"))),
    "seen_on": Function(Closure("label", "name", required=("label", "name"))),
    "open_file": Function(Closure("name", "mode", required=("name", "mode"))),
})


def load(name):
    from . import probe
    return probe.seen_replaced if name == "seen<-" else getattr(probe, name)
