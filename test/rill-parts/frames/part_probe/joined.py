"""probe: functions that show what the evaluator gives a part about the running call, jumps and the search path."""
from ...adapt import DOTS, Closure, Function, Primitive, in_order, jump_target

# (the targets that keep_checking()'s check has made, before the function runs)
KEPT = []


def _keep(call, plan):
    KEPT.append(jump_target())


NONE = Function(Closure())
JOINED = {name: NONE for name in ("given", "force_given", "call_shown", "caller_call", "by_program", "note", "path_labels",
                                  "start_leaving", "start_quiet", "stop_leaving", "parents", "read_clock", "same_args", "running",
                                  "calls_running", "defaults", "start_checked", "keep_target", "path_renewed", "beyond_base", "probed",
                                  "handed", "leap_kept", "first_on", "first_off")}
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
    "escape_now": Function(Closure("expr", required=("expr",)), evaluated=False),
    "stop_here": Function(Closure("message", required=("message",))),
    "escape_caught": Function(Closure("expr", required=("expr",)), evaluated=False),
    "leap": Function(Closure("value", required=("value",))),
    "leap_late": Function(Closure("value", required=("value",))),
    "last_of": Function(Closure("expr", "last", required=("expr", "last")), evaluated=False),
    "caught": Function(Closure("expr", required=("expr",)), evaluated=False),
    "caught_other": Function(Closure("expr", "message", required=("expr", "message")), evaluated=False),
    "caught_then": Function(Closure("expr", "then", required=("expr", "then")), evaluated=False),
    "caught_again": Function(Closure("expr", "then", required=("expr", "then")), evaluated=False),
    "closing": Function(Closure("expr", required=("expr",)), evaluated=False),
    "plain": Function(Closure("expr", required=("expr",)), evaluated=False),
    "at_once": Function(Closure("expr", required=("expr",)), evaluated=False),
    "lose": Function(Closure("expr", required=("expr",)), evaluated=False),
    "lose_closing": Function(Closure("expr", required=("expr",)), evaluated=False),
    "lose_at_once": Function(Closure("expr", required=("expr",)), evaluated=False),
    "other_way_out": Function(Closure("expr", required=("expr",)), evaluated=False),
    "called_from": Function(Closure("n", required=("n",))),
    "in_order": Function(Closure("a", DOTS, "b"), evaluated=False),
    "with_return": Function(Closure("expr", "own", required=("expr", "own")), evaluated=False),
    "is_done": Function(Closure("x", required=("x",)), evaluated=False),
    "its_env": Function(Closure("x", required=("x",)), evaluated=False),
    "sizes": Function(Closure("x", required=("x",))),
    "kept_frame": Function(Closure("what", required=("what",))),
    "summary.probed": Function(Closure("object", "how", required=("object", "how"))),
    "summary.data.frame": Function(Closure("object", required=("object",))),
    "hand_on": Function(Closure("f", "x", "late"), order=in_order("x f")),
    "keep_checking": Function(Closure("x"), order=in_order("x", check=_keep)),
    "escape_apply": Function(Closure("f", required=("f",))),
    "print.probed": Function(Closure("x", DOTS, required=("x",))),
    "seen<-": Function(Closure("x", "value", required=("x", "value"))),
    "put_on": Function(Closure("what", "name", "pos", required=("what", "name"))),
    "put_made": Function(Closure("name", required=("name",))),
    "parent_label": Function(Closure("env", required=("env",))),
    "take_off": Function(Closure("name", required=("name",))),
    "path_bad": Function(Closure("how", required=("how",))),
    "path_set": Function(Closure("name", "var", "value", required=("name", "var", "value"))),
    "seen_on": Function(Closure("label", "name", required=("label", "name"))),
    "open_file": Function(Closure("name", "mode", required=("name", "mode"))),
})


def load(name):
    from . import probe
    return probe.seen_replaced if name == "seen<-" else getattr(probe, name.replace(".", "_"))
