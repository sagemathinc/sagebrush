"""The names the tests of the dates part import, from Rill itself: its values and errors, the part's functions as Rill
calls them (parts/dates/joined.py), and a program run through Rill.  The author wrote the tests against a stand-in and
a small evaluator with these names; here they run on Rill."""
import _rill
from _rill import adapt, base, values
from _rill.eval import NotSupported, RError, Session as RillSession
from _rill.parse import Parser
from _rill.parts import FUNCTIONS, METHODS
from _rill.parts.dates import joined, rdates
from _rill.values import NULL, GLOBAL_ENV, Lang, RList, RVector, sym

OPS = ("+", "-", "*", "/", "^", "%%", "%/%", "&", "|", "!", "==", "!=", "<", "<=", ">", ">=")


def lgl(d, attrs=None): return RVector("logical", list(d), attrs)
def int_(d, attrs=None): return RVector("integer", list(d), attrs)
def dbl(d, attrs=None): return RVector("double", list(d), attrs)
def chr_(d, attrs=None): return RVector("character", list(d), attrs)


def has_class(v, name):
    c = (getattr(v, "attrs", None) or {}).get("class")
    return c is not None and name in c.data


def factor(v):
    levels = sorted(set(v.data))
    return int_([levels.index(s) + 1 for s in v.data], {"levels": chr_(levels), "class": chr_(["factor"])})


class Session(RillSession):
    """A session that keeps what is printed."""

    def __init__(self):
        self.out = []
        RillSession.__init__(self, self.out.append, self.out.append)

SESSION = Session()


def Env():
    return GLOBAL_ENV


def function_value():
    return base.BUILTINS["sum"]


def _entry(name):
    f = (FUNCTIONS if name in FUNCTIONS else METHODS)[name]
    generic = name.rsplit(".", 1)[0] if name.endswith((".Date", ".difftime")) and name != "as.Date" else name

    def run(sess, call, args):
        got = adapt.run_matched(f, SESSION, Lang(sym(generic), list(args)), list(args), generic)
        return got.value if isinstance(got, adapt.Invisible) else got
    return run


BUILTINS = {name: _entry(name) for name in joined.JOINED}
FORMALS = {name: how.signature for name, how in joined.JOINED.items()}


def run_program(src):
    """What the program prints.  A refusal is raised, an error is the line "Error: <message>"."""
    out, err = [], []
    said = [None]
    sess = RillSession(out.append, err.append)
    _rill._run(sess, src, err.append, said)
    text = "".join(out).rstrip("\n")
    if said[0] is None:
        return text
    message = said[0][0]
    if "Sagebrush's R doesn't support" in message :
        raise NotSupported(message)
    return (text + "\n" if text else "") + "Error: " + message


def by_method(before, src):
    """What a call prints that goes to the method of its first argument's class at once: Rill's own round(), signif()
    and print() stop at an argument they don't know before they ask for a method."""
    out = []
    sess = RillSession(out.append, out.append)
    parser = Parser(before)
    for expr in iter(parser.statement, None):
        sess.evaluate(expr)
    e = Parser(src).statement()
    args = [(name, sess.evaluate(v) if isinstance(v, (Lang, type(sym("x")))) else v) for name, v in e.args]
    generic, of = e.fn.name, "Date" if has_class(args[0][1], "Date") else "difftime"
    try:
        got = adapt.run_matched(METHODS[generic + "." + of], sess, Lang(e.fn, args), args, generic)
        if not isinstance(got, adapt.Invisible) and generic != "print":
            base.print_value(sess, got)
    except RError as err:
        return "Error: " + err.message
    return "".join(out).rstrip("\n")
