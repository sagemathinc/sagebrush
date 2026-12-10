"""The session's constants and environment (the best-80% plan, X3-R and the R plan's #3), by the lead's ruling:
- the version fields are R 4.5.3's exactly (R.version, version, R.version.string, R.Version(): base.py's VALUES and
  r_version here); the host fields (platform, arch, os, system, .Platform, capabilities()) describe Sagebrush
  honestly, not the oracle's build;
- the environment is a session-local synthetic one, a fixed allow-list: nothing is ever read from the host process,
  whose environment can hold secrets. Sys.setenv() and Sys.unsetenv() change only the session's map. Sagebrush's own
  version is Sys.getenv("SAGEBRUSH_VERSION"), never a new name in base;
- interactive() is FALSE (Rscript's), commandArgs() is "R", the locale is C.UTF-8 (LC_NUMERIC and a few others C, as
  R 4.5.3 reports them under C.UTF-8).
A first-use module, so it adds nothing to Rill's start."""
from .eval import NotSupported, RError
from .values import NULL, RList, RVector, chr_

from .base import platform_list, r_version_list  # (the constants' data, in base.py: R.version is a start value)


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
        keys = sorted(env)
        return RVector("character", [env[k] for k in keys], {"names": chr_(keys), "class": chr_(["Dlist"])})
    keys = _strings(x, "x", call)
    unset = a.get("unset", chr_([""]))
    if not (isinstance(unset, RVector) and len(unset.data) == 1 and unset.type in ("character", "logical")):
        raise NotSupported("Sys.getenv(unset =) of this kind")
    miss = unset.data[0] if unset.type == "character" or unset.data[0] is not None else None
    out = [env.get(k, miss) if k is not None else miss for k in keys]
    names = _flag(a.get("names"), None)
    if names is None:
        names = len(keys) > 1
    return RVector("character", out, {"names": chr_(list(keys))} if names else None)


def Sys_setenv(sess, call, args):
    """Sys.setenv(...): each named value, as character, into the session's map only; invisible TRUE for each."""
    env = _env(sess)
    if any(name is None for name, _ in args):
        raise RError("all arguments must be named", call)
    for name, v in args:
        if not isinstance(v, RVector) or len(v.data) != 1 or v.type not in ("character", "logical", "integer", "double"):
            raise NotSupported("Sys.setenv() of this kind of value")
    from .base import coerce
    for name, v in args:
        env[name] = v.data[0] if v.type == "character" else coerce(v, "character")[0]
    sess.visible = False
    return RVector("logical", [True] * len(args))


def Sys_unsetenv(sess, call, args):
    """Sys.unsetenv(x): removed from the session's map only; invisible TRUE for each."""
    env = _env(sess)
    keys = _strings(dict(args).get("x", NULL), "x", call)
    for k in keys:
        env.pop(k, None)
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
    if not (isinstance(category, RVector) and category.type == "character" and len(category.data) == 1):
        raise NotSupported("Sys.getlocale(category =) of this kind")
    c = category.data[0]
    if c == "LC_ALL":
        return chr_([";".join("%s=%s" % kv for kv in LOCALE)])
    locale = dict(LOCALE)
    if c not in locale:
        raise RError("invalid 'category' argument", call)
    return chr_([locale[c]])


def capabilities(sess, call, args):
    what = dict(args).get("what", NULL)
    caps = dict(CAPABILITIES)
    keys = [k for k, _ in CAPABILITIES]
    if what is not NULL:
        # (in the order asked for, R 4.5.3: capabilities(c("png", "jpeg")) is png then jpeg)
        wanted = _strings(what, "capabilities(what =)", call)
        keys = [k for k in wanted if k in caps]
    return RVector("logical", [caps[k] for k in keys], {"names": chr_(keys)})


def R_home(sess, call, args):
    component = dict(args).get("component", chr_(["home"]))
    if not (isinstance(component, RVector) and component.type == "character" and component.data == ["home"]):
        raise NotSupported("R.home(component =) other than \"home\"")
    return chr_([_env(sess).get("R_HOME", "")])


ENTRIES = {"Sys.getenv": Sys_getenv, "Sys.setenv": Sys_setenv, "Sys.unsetenv": Sys_unsetenv, "R.Version": R_Version,
           "interactive": interactive, "commandArgs": commandArgs, "l10n_info": l10n_info,
           "Sys.getlocale": Sys_getlocale, "capabilities": capabilities, "R.home": R_home}
