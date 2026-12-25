"""probe: functions that show what the evaluator gives a part about the running call, jumps and the search path."""
from ...adapt import DOTS, Closure, Function

NONE = Function(Closure())
JOINED = {name: NONE for name in ("given", "force_given", "call_shown", "caller_call", "by_program", "note", "path_labels",
                                  "start_leaving", "start_quiet", "stop_leaving", "parents", "read_clock", "same_args")}
JOINED.update({
    "run_noted": Function(Closure("f", DOTS, required=("f",)), evaluated=False),
    "run_plain": Function(Closure("f", DOTS, required=("f",))),
    "call_by": Function(Closure("f", required=("f",))),
    "leaving": Function(Closure("expr", required=("expr",)), evaluated=False),
    "escape": Function(Closure("expr", required=("expr",)), evaluated=False),
    "escape_caught": Function(Closure("expr", required=("expr",)), evaluated=False),
    "leap": Function(Closure("value", required=("value",))),
    "leap_late": Function(Closure("value", required=("value",))),
    "last_of": Function(Closure("expr", "last", required=("expr", "last")), evaluated=False),
    "put_on": Function(Closure("what", "name", "pos", required=("what", "name"))),
    "take_off": Function(Closure("name", required=("name",))),
    "path_bad": Function(Closure("how", required=("how",))),
    "path_set": Function(Closure("name", "var", "value", required=("name", "var", "value"))),
    "seen_on": Function(Closure("label", "name", required=("label", "name"))),
    "open_file": Function(Closure("name", "mode", required=("name", "mode"))),
})


def load(name):
    from . import probe
    return getattr(probe, name)
