"""The session's constants and environment (the best-80% plan, X3-R and the R plan's #3), by the lead's ruling:
- the version fields are R 4.5.3's exactly (R.version, version, R.version.string, R.Version(): base.py's VALUES and
  r_version here); the host fields (platform, arch, os, system, .Platform, capabilities()) describe Sagebrush
  honestly, not the oracle's build;
- the environment is a session-local synthetic one, a fixed allow-list: nothing is ever read from the host process,
  whose environment can hold secrets. Sys.setenv() and Sys.unsetenv() change only the session's map. Sagebrush's own
  version is Sys.getenv("SAGEBRUSH_VERSION"), never a new name in base;
- interactive() is FALSE (Rscript's), commandArgs() is "R", the locale is C.UTF-8 (LC_NUMERIC and a few others C, as
  R 4.5.3 reports them under C.UTF-8).
A first-use module, so it adds nothing to Rill's start. (Not named session.py: importing it would bind
_rill.session, the function run_cell calls, to the module.)"""
from . import mem
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, chr_

from .base import coerce, platform_list, r_version_list  # (the constants' data, in base.py: R.version is a start value)


# (capabilities(): R's names in R's order; TRUE only where Sagebrush really has it: long.double, as Rill's sums use
# an 80-bit accumulator)
CAPABILITIES = (("jpeg", False), ("png", False), ("tiff", False), ("tcltk", False), ("X11", False), ("aqua", False),
                ("http/ftp", False), ("sockets", False), ("libxml", False), ("fifo", False), ("cledit", False),
                ("iconv", False), ("NLS", False), ("Rprof", False), ("profmem", False), ("cairo", False),
                ("ICU", False), ("long.double", True), ("libcurl", False))

# (the synthetic environment every session starts with; nothing from the host)
ENVIRONMENT = (("HOME", "/home/r"), ("LANG", "C.UTF-8"), ("R_HOME", "/usr/lib/R"), ("SAGEBRUSH_VERSION", "development"),
               ("USER", "r"))

LOCALE = (("LC_CTYPE", "C.UTF-8"), ("LC_NUMERIC", "C"), ("LC_TIME", "C.UTF-8"), ("LC_COLLATE", "C.UTF-8"),
          ("LC_MONETARY", "C.UTF-8"), ("LC_MESSAGES", "C.UTF-8"), ("LC_PAPER", "C.UTF-8"), ("LC_NAME", "C"),
          ("LC_ADDRESS", "C"), ("LC_TELEPHONE", "C"), ("LC_MEASUREMENT", "C.UTF-8"), ("LC_IDENTIFICATION", "C"))


GETLOCALE_CATEGORIES = ("LC_COLLATE", "LC_CTYPE", "LC_MONETARY", "LC_NUMERIC", "LC_TIME", "LC_MESSAGES", "LC_PAPER",
                        "LC_MEASUREMENT")


def _env(sess):
    env = getattr(sess, "r_environment", None)
    if env is None:
        env = dict(ENVIRONMENT)
        sess.r_environment = env
    return env


def _strings(v, what, call):
    if not isinstance(v, RVector) or v.type != "character" or (v.attrs and set(v.attrs) - {"names"}):
        raise RError("wrong type for argument", call) if what == "x" else NotSupported("%s of this kind" % what)
    return v.data


def _flag(v, default):
    if v is None or v is NULL:
        return default
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1:
        return v.data[0]
    raise NotSupported("this kind of logical argument")


def Sys_getenv(sess, call, args):
    """Sys.getenv(x = NULL, unset = "", names = NA): from the session's synthetic environment only."""
    a = dict(args)
    env = _env(sess)
    x = a.get("x", NULL)
    if x is NULL:
        with mem.reserve(len(env), "character", (len(env), "character")):
            keys = sorted(env)
            return RVector("character", [env[k] for k in keys], {"names": chr_(keys), "class": chr_(["Dlist"])})
    keys = _strings(x, "x", call)
    unset = a.get("unset", chr_([""]))
    if not (isinstance(unset, RVector) and len(unset.data) == 1
            and unset.type in ("character", "logical", "integer", "double") and not unset.attrs):
        raise NotSupported("Sys.getenv(unset =) of this kind")
    if not keys:
        # (no names: every variable as "NAME=value", in the order they were set (an update keeps its place), R 4.5.3;
        # named NA only with names = TRUE. The strings are charged to the allowance with the result)
        names = _flag(a.get("names"), None)
        pairs = list(env.items())
        with mem.reserve(len(pairs), "character", extra_bytes=sum(len(k) + len(v) + 1 for k, v in pairs)):
            out = ["%s=%s" % kv for kv in pairs]
            return RVector("character", out, {"names": RVector("character", [None] * len(out))} if names else None)
    # (as character, R 4.5.3: unset = TRUE gives "TRUE"; unset = NA stays NA, R's missing string)
    miss = unset.data[0] if unset.type == "character" else coerce(unset, "character")[0]
    names = _flag(a.get("names"), None)
    if names is None:
        names = len(keys) > 1
    n = len(keys)
    with mem.reserve(n, "character", *([(n, "character")] if names else [])):
        # (an NA name is looked up as "NA", as R does: Sys.setenv(`NA` = "v"); Sys.getenv(NA_character_) is "v")
        out = [env.get("NA" if k is None else k, miss) for k in keys]
        return RVector("character", out, {"names": chr_(list(keys))} if names else None)


def Sys_setenv(sess, call, args):
    """Sys.setenv(...): each named value, as character, into the session's map only; invisible TRUE for each."""
    env = _env(sess)
    # (R 4.5.3: Sys.setenv() with no arguments is this error too)
    if not args or any(name is None for name, _ in args):
        raise RError("all arguments must be named", call)
    for name, v in args:
        if not isinstance(v, RVector) or len(v.data) != 1 or v.type not in ("character", "logical", "integer", "double"):
            raise NotSupported("Sys.setenv() of this kind of value")
    # (R 4.5.3 unlists the values: factors alone are their labels, Sys.setenv(A = factor("blue")) stores "blue"; a
    # factor among other values is its code, and any other class its underlying value (a Date its day count))
    from .factors import is_factor, labels_of
    if all(is_factor(v) for _, v in args):
        args = [(name, chr_(labels_of(v))) for name, v in args]
    else:
        args = [(name, RVector(v.type, v.data)) for name, v in args]
    # (R 4.5.3 combines the values into one vector first, so each is written as the highest type among them:
    # Sys.setenv(A = TRUE) stores "TRUE", Sys.setenv(A = TRUE, B = 2.5) stores "1")
    top = max((v.type for _, v in args), key=_RANK.index)
    done = []
    for name, v in args:
        # (a name with "=" in it is no variable's: R reports FALSE for it and sets nothing)
        if not name or "=" in name:
            done.append(False)
            continue
        env[name] = _env_string(v, top)
        done.append(True)
    sess.visible = False
    return RVector("logical", done)


_RANK = ("logical", "integer", "double", "character")


def _env_string(v, top):
    """The string a value is stored as, as R 4.5.3 stores it: the values are combined into one vector of type top first,
    then written as character. NA of any type is "NA"; a logical among numbers is 1 or 0 ("1"), an integer among
    doubles a double (100000L beside 2.5 is "1e+05"); among strings each is written from its own type."""
    x = v.data[0]
    if x is None:
        return "NA"
    if v.type == "character":
        return x
    if top != "character" and v.type != top:
        v = RVector(top, coerce(v, top))
    return coerce(v, "character")[0]


def Sys_unsetenv(sess, call, args):
    """Sys.unsetenv(x): removed from the session's map only; invisible TRUE for each."""
    env = _env(sess)
    keys = _strings(dict(args).get("x", NULL), "x", call)
    with mem.reserve(len(keys), "logical"):
        for k in keys:
            env.pop("NA" if k is None else k, None)
        sess.visible = False
        return RVector("logical", [True] * len(keys))


def R_Version(sess, call, args):
    return r_version_list(False)


def interactive(sess, call, args):
    return RVector("logical", [False])


def commandArgs(sess, call, args):
    trailing = _flag(dict(args).get("trailingOnly"), False)
    return chr_([] if trailing else ["R"])


def l10n_info(sess, call, args):
    return RList([RVector("logical", [True]), RVector("logical", [True]), RVector("logical", [False]), chr_(["UTF-8"])],
                 {"names": chr_(["MBCS", "UTF-8", "Latin-1", "codeset"])})


def Sys_getlocale(sess, call, args):
    category = dict(args).get("category", chr_(["LC_ALL"]))
    if not (isinstance(category, RVector) and len(category.data) == 1):
        raise NotSupported("Sys.getlocale(category =) of this kind")
    # (matched by its label, a factor's too, R 4.5.3: Sys.getlocale(factor("LC_NUMERIC")) is "C")
    from .factors import is_factor, labels_of
    if is_factor(category):
        c = labels_of(category)[0]
    else:
        c = category.data[0] if category.type == "character" else None
    if c == "LC_ALL":
        return chr_([";".join("%s=%s" % kv for kv in LOCALE)])
    # (only R's own categories: LC_NAME, LC_ADDRESS, LC_TELEPHONE and LC_IDENTIFICATION are in LC_ALL's string but
    # aren't categories of Sys.getlocale(), nor is a number, R 4.5.3)
    if c not in GETLOCALE_CATEGORIES:
        raise RError("invalid 'category' argument", call)
    return chr_([dict(LOCALE)[c]])


def capabilities(sess, call, args):
    what = dict(args).get("what", NULL)
    caps = dict(CAPABILITIES)
    keys = [k for k, _ in CAPABILITIES]
    if what is not NULL:
        # (in the order asked for, R 4.5.3: capabilities(c("png", "jpeg")) is png then jpeg)
        wanted = _strings(what, "capabilities(what =)", call)
        with mem.reserve(len(wanted), "logical", (len(wanted), "character")):
            keys = [k for k in wanted if k in caps]
            return RVector("logical", [caps[k] for k in keys], {"names": chr_(keys)})
    return RVector("logical", [caps[k] for k in keys], {"names": chr_(keys)})


def R_home(sess, call, args):
    component = dict(args).get("component", chr_(["home"]))
    if not (isinstance(component, RVector) and component.type == "character" and component.data == ["home"]):
        raise NotSupported("R.home(component =) other than \"home\"")
    # (the session's R_HOME, as Sys.setenv() left it; with none, R's error, never anything from the host)
    home = _env(sess).get("R_HOME")
    if home is None:
        raise RError("unable to determine R home location", call)
    return chr_([home])


ENTRIES = {"Sys.getenv": Sys_getenv, "Sys.setenv": Sys_setenv, "Sys.unsetenv": Sys_unsetenv, "R.Version": R_Version,
           "interactive": interactive, "commandArgs": commandArgs, "l10n_info": l10n_info,
           "Sys.getlocale": Sys_getlocale, "capabilities": capabilities, "R.home": R_home}
