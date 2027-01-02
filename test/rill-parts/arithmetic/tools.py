"""A dump of results in one common form."""
import math

import rill_stub as S

def shown(kind, x):
    if x is None: return "NA"
    if kind == "logical": return "TRUE" if x else "FALSE"
    if kind == "integer": return str(int(x))
    if kind == "character": return "'%s'" % x
    if kind == "complex": return shown("double", x.real) + "|" + shown("double", x.imag)
    if x != x: return "NaN"
    if math.isinf(x): return "Inf" if x > 0 else "-Inf"
    return "%.17g" % x


def shown_attribute(a):
    if a is S.NULL: return "NULL"
    if isinstance(a, S.RList):
        t = "list(" + ";".join(map(shown_attribute, a.data)) + ")"
    else:
        t = "%s[%s]" % (a.type, " ".join(shown(a.type, x) for x in a.data))
    if a.attrs and "names" in a.attrs:
        t += "<" + ",".join(a.attrs["names"].data) + ">"
    return t


def dump(value, warnings):
    """(kind, elements, attributes in order, warnings)"""
    if value is S.NULL: return "NULL", ["NULL"], [], warnings
    at = [(k, shown_attribute(a)) for k, a in (value.attrs or {}).items()]
    return value.type, [shown(value.type, x) for x in value.data], at, warnings


def run(name, args):
    """our function: a dump, ('ERR', message, warnings) or ('REFUSED', message)"""
    sess = S.Session()
    try:
        v = S.BUILTINS[name](sess, None, args)
    except S.RError as e:
        return "ERR", str(e.message), sess.warnings
    except S.NotSupported as e:
        return "REFUSED", str(e.message)
    return dump(v, sess.warnings)


def canonical(d):
    if d[0] == "complex":
        d = (d[0], ["NA" if "NA" in v.split("|") else v for v in d[1]]) + d[2:]
    return d
