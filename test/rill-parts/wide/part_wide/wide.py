"""wide: the code of a second part, small functions that use what the form gives and say what they got."""
from ...adapt import (EMPTY, GLOBAL_ENV, NULL, Call, Eval, Force, Name, Promise, RError, Run, RVector, assign, chr_, deparse,
                      dbl, find_function, frame, int_, invisible, is_env, lgl, make_call, match_function, method_for, names_in, to_strings)


def said(name, value):
    """An argument as text: its name, and what it is."""
    if isinstance(value, Promise):
        text = "promise " + deparse(value.expr)
    elif value is EMPTY:
        text = "empty"
    elif isinstance(value, RVector):
        text = " ".join(str(v) for v in to_strings(value))
    else:
        text = deparse(value) if isinstance(value, (Name, Call)) else type(value).__name__
    return "%s=%s" % (name or "", text)


def says(what):
    """A function that gives its name and its arguments as it got them."""
    return lambda sess, call, args: chr_([what] + [said(n, v) for n, v in args])


def gen(sess, call, args):
    given = dict(args)
    return (yield Run(given["g"], [])) if "g" in given else NULL


def gen_method(sess, call, args):
    """Calls g, and says when it is closed."""
    try:
        return (yield Run(dict(args)["g"], []))
    finally:
        if sess.option("digits") == 3:
            sess.out("closed\n")


def set_gen(sess, call, args):
    given = dict(args)
    if "g" in given:
        yield Run(given["g"], [])
    x = given["x"]
    return RVector(x.type, list(x.data) + list(given["value"].data), x.attrs)


def called(name):
    """A method that calls the program's function `step`, if there is one, and says what it got."""
    def method(sess, call, args):
        step = find_function(sess, "hook")
        if step is not None:
            yield Run(step, [])
        return chr_([name] + [said(n, v) for n, v in args])
    return method


def set_part(sess, call, args):
    given = dict(args)
    step = find_function(sess, "hook")
    if step is not None:
        yield Run(step, [])
    x = given["x"]
    return RVector("character", ["set"] + [said(n, v) for n, v in args if n != "x"], x.attrs)


def total(sess, call, args):
    return dbl([sum(v.data[0] for _, v in args)])


def exprs(sess, call, args):
    return chr_([said(n, v) for n, v in args])


def where(sess, call, args, env):
    return chr_(["global" if env is GLOBAL_ENV else " ".join(names_in(env))])


def finds(sess, call, args, env):
    return chr_([match_function(sess, args[0][1], env).name])


def lazily(sess, call, args):
    given = dict(args)
    if "env" in given:
        return lgl([is_env(given["env"].env)])
    value = given["x"].value()
    return chr_([said("x", value), str(given["x"].done)])


def applied(sess, call, args):
    given = dict(args)
    return sess.apply(given["f"], [given["x"]] if "x" in given else [])


def returns(sess, call, args):
    given = dict(args)
    env = (yield Force(given["env"])) if "env" in given else given["expr"].env
    value = yield Eval(given["expr"].expr, env, own_return=True)
    sess.out("went on\n")
    return value


def runs(sess, call, args):
    """f called with the promises that are left; how: "call" for a call of its own in errors, "note" for a note."""
    given = dict(args)
    how = to_strings((yield Force(given["how"])))[0] if "how" in given else ""
    f = yield Force(given["f"])
    rest = [(n, v) for n, v in args if n not in ("f", "how")]
    return (yield Run(f, rest, "a note" if how == "note" else None, make_call("mine", Name("q")) if how == "call" else None))


def kept(sess, call, args):
    """How often it was called in this session, and sets the program's variable `k`."""
    try:
        sess.count += 1
    except AttributeError:
        sess.count = 1
    if args:
        assign(GLOBAL_ENV, "k", args[0][1])
    return int_([sess.count])


def breaks(sess, call, args):
    raise RError("broken", call)


def quiet(sess, call, args):
    """Its argument's value, which R doesn't print."""
    return invisible((yield Force(args[0][1])))


def loud(sess, call, args):
    """Its argument's value, which R prints whatever the argument was."""
    return (yield Force(args[0][1]))


def asks(sess, call, args):
    """A generic whose arguments aren't evaluated: it asks for gen()'s method and calls it itself."""
    values = []
    for name, p in args:
        values.append((name, (yield Force(p))))
    return method_for(sess, "gen", values[0][1])(sess, call, values)


def prim(sess, call, args):
    """Each argument asked for outside the evaluator's loop, and then in it."""
    for _, p in args:
        p.value()
        value = yield Force(p)
    return value


def callers(sess, call, args):
    """The calls of the program's functions that run, innermost first."""
    out, now = [], frame(sess)
    while now is not None:
        out.append(deparse(now.call))
        now = now.caller
    return chr_(out)


def opens(sess, call, args):
    """A generic whose arguments aren't evaluated, but for the first: its method gets them as they came."""
    value = yield Force(args[0][1])
    return method_for(sess, "opens", value)(sess, call, args)


def hands(sess, call, args):
    """Calls opens()'s method by hand, by a call of its own."""
    value = args[0][1].value()
    return method_for(sess, "opens", value)(sess, make_call("opens", Name("u"), Name("v")), args)


def trio(sess, call, args):
    """A generic whose arguments aren't evaluated, but for x: its method gets them as they came."""
    value = yield Force(dict(args)["x"])
    return method_for(sess, "trio", value)(sess, call, args)


def sends(sess, call, args):
    """The same, whose method gets the values."""
    values = []
    for name, p in args:
        values.append((name, (yield Force(p))))
    return method_for(sess, "trio", dict(values)["x"])(sess, call, values)


def trio_both(sess, call, args):
    """Hands on to the next method, trio.money."""
    value = yield Force(dict(args)["x"])
    return method_for(sess, "trio", RVector(value.type, value.data, {"class": chr_(["money"])}))(sess, call, args)


def trio_moved(sess, call, args):
    """Hands on to trio.rest: the arguments from the last to the first, the last with the value 10, and zeta = 9 after the
    second of them."""
    args = args[::-1]
    args[0] = args[0][0], dbl([10.0])
    args.insert(2, ("zeta", dbl([9.0])))
    return method_for(sess, "trio", RVector("double", [1.0], {"class": chr_(["rest"])}))(sess, call, args)


def lets(sess, call, args):
    """The usual generic, whose arguments aren't evaluated, but for x: its method gets them as they came."""
    value = yield Force(dict(args)["x"])
    method = method_for(sess, "lets", value)
    if method is not None:
        return method(sess, call, args)
    values = []
    for name, p in args:
        values.append((name, (yield Force(p))))
    return says("lets own")(sess, call, values)


def closes(sess, call, args):
    """Asks for what the evaluator refuses, and says when it is closed."""
    try:
        yield Eval(args[0][1].expr, 5)
    finally:
        sess.out("closed\n")


def set_field(sess, call, args):
    given = dict(args)
    if given["value"] is NULL:
        raise RError("broken", call)
    return set_part(sess, call, args)


def later(sess, call, args):
    """x, and by it n or k, which it evaluates itself."""
    given = dict(args)
    v = yield Force(given["n" if given["x"].data[0] else "k"])
    return chr_([said("x", given["x"]), said("v", v)] + [str(isinstance(p, Promise) and p.done) for _, p in args[1:]])


def steps(sess, call, args):
    """A generator that says what it got, and asks for what its order leaves out."""
    out = []
    for name, v in args:
        lazy = isinstance(v, Promise)
        out.append(said(name, (yield Force(v))) + " later" * lazy)
    return chr_(["steps"] + out)


def of_class(name):
    """A function that gives a value this class, or takes it away."""
    return lambda sess, call, args: RVector(args[0][1].type, args[0][1].data, {"class": chr_([name])} if name else None)


FUNCTIONS = {"money": of_class("money"), "coin": of_class("coin"), "both": of_class("both"), "rest": of_class("rest"), "moved": of_class("moved"), "trio.moved": trio_moved,
             "lets": lets, "gives": says("gives own"), "gives1": says("gives own"), "gives2": says("gives own"), "gives1.coin": says("coin"), "gives2.coin": says("coin"), **{f + "." + k: says(k) for f in ("lets", "gives") for k in ("money", "coin", "both", "rest")}, "trio": trio, "sends": sends, "pair": says("pair own"),
             "trio<-": says("trio<- own"), "trio.money": says("money"), "trio.coin": says("coin"), "trio.both": trio_both, "trio.rest": says("rest"),
             "pair.money": says("money"), "pair.coin": says("coin"), "trio<-.money": says("money"), "trio<-.coin": says("coin"), "plain": of_class(None), "gen": gen, "gen.money": gen_method, "gen<-": set_gen, "gen<-.money": set_gen,
             "$.money": called("$"), "[.money": called("["), "[[.money": called("[["), "@.money": called("@"),
             "[<-.money": set_part, "mean.money": called("mean"), "Ops.money": called("Ops"), "+.coin": called("+"),
             "length.money": called("length"), "abs.money": called("abs"), "summary.coin": says("summary"),
             "needs.money": says("needs"), "needs": says("needs own"), "@": says("@ own"), "total": total,
             "total<-": lambda sess, call, args: args[-1][1], "loose": says("loose"), "order3": says("order3"), "exprs": exprs, "where": where, "finds": finds,
             "$<-.money": set_field, "max.money": called("max"), "is.na.money": called("is.na"), "+.both": called("+"),
             "Ops.both": called("Ops"), "opens": opens, "opens.coin": says("opens"), "opens.money": says("opens"), "gen<-.coin": says("gen<-"),
             "opens.both": prim, "gen.both": says("gen"), "mean.both": lazily, "hands": hands, "prim": prim, "callers": callers, "closes": closes, "lazily": lazily, "asked": lambda sess, call, args: args[0][1].value(), "applied": applied, "returns": returns, "runs": runs, "kept": kept, "breaks": breaks, "tells": breaks,
             "cash": of_class("cash"), "note": of_class("note"), "later": later, "turn<-": says("turn<-"), "steps": steps, "%by%": says("by"),
             **{n: says(n) for n in "formal turned partly pick given checked early gen.cash opens.cash opens.note mean.cash gen<-.cash trio.cash pair.cash trio<-.cash Ops.cash marks [.cash".split()},
             "quiet": quiet, "loud": loud, "asks": asks, "holes": says("holes")}
OBJECTS = {"month.abb": chr_(["one", "two"])}
