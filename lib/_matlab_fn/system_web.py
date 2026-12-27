"""webread, websave, webwrite, urlread and weboptions.

Sagebrush's programs have no way to the network (design/security.md, rule 6).  What a folder has pinned in its
.sagebrush-data snapshot is read as urllib.request reads it (lib/_sbdata.py), so a page saved there is read by its
address; any other address, and everything that sends data, is refused in words.  A refusal is an error even where
urlread's second output asks for no error: that output is for a server's or a file's failure."""

import re

import numpy as np

import _matlab as _m
from _matlab import Cell, Char, StrArr, _err, _istext, _text
from _matlab_fn import bs, bi
from _matlab_fn import system_uri as _u

_NO_NET = ("%s: access to the network is not supported in Sagebrush. Only addresses pinned in the folder's "
           ".sagebrush-data snapshot are read (%s).")

# (the order in which the page's current example lists them)
_OPTIONS = ("CharacterEncoding", "UserAgent", "Timeout", "Username", "Password", "BasicAuthenticationMethod", "KeyName",
            "KeyValue", "ContentType", "ContentReader", "MediaType", "RequestMethod", "ArrayFormat", "HeaderFields",
            "CertificateFilename")
_CHOICES = {
    "ContentType": ("auto", "text", "image", "audio", "binary", "table", "json", "xmldom", "raw"),
    "RequestMethod": ("auto", "get", "post", "put", "delete", "patch"),
    "ArrayFormat": _u.FORMATS,
    "BasicAuthenticationMethod": ("challenge", "preemptive"),
}


class WebOptions(_u._Net):
    """weboptions' object: v holds each option's value"""
    __slots__ = ("v",)
    mclass = "weboptions"
    shape = (1, 1)

    def __init__(self, v):
        self.v = v

    def copy(self):
        return WebOptions(dict(self.v))

    def blocks(self):
        d = dict(self.v)
        if _m._numel(d["Password"]):
            # (stars, as the page says, and always eight: the password's length isn't shown)
            d["Password"] = Char("*" * 8)
        return ["  weboptions with properties:"], [_m._struct_fields_text(d, list(_OPTIONS))], True

    def brief(self, in_cell):
        return "1×1 weboptions" if in_cell else "[1×1 weboptions]"

    def equal(self, other, nan_equal):
        return type(other) is WebOptions and all(
            _m._scalar(_m._B["isequal"].call(1, [self.v[k], other.v[k]])) for k in _OPTIONS)

    def getprop(self, name):
        if name not in self.v:
            raise self.missing_prop(name)
        return self.v[name]

    def setprop(self, name, v):
        if name not in self.v:
            raise self.missing_prop(name)
        self.v[name] = _option(name, v)
        return self

    def text(self, name):
        return _text(self.v[name])


def _option(name, v):
    """an option's value, checked as the page says, or an error"""
    if name == "Timeout":
        x = _m._scalar(v) if _m._isnumlike(v) and not _istext(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind in "fiu" else 0.0
        if not x > 0 or 2147.483647 < x < float("inf"):
            raise _err("The option Timeout must be a positive number of seconds up to 2147.483647, or Inf.")
        return float(x)
    if name == "ContentReader":
        if not _m._iscallable(v) and (_istext(v) or _m._numel(v)):
            raise _err("The option ContentReader must be a function handle or [].")
        return v
    if name == "HeaderFields":
        if _istext(v) or _m._numel(v) and not (type(v) in (Cell, StrArr) and len(v.shape) == 2 and v.shape[1] == 2):
            raise _err("The option HeaderFields must be an m-by-2 string array or cell array of character vectors.")
        if type(v) is Cell and not all(_istext(e) for e in v.a) or type(v) is StrArr and None in v.a:
            raise _err("The option HeaderFields must hold text only.")
        return v if _m._numel(v) else _m._empty_double()
    if name == "KeyValue" and _m._isnumlike(v) and not _istext(v) and _m._numel(v) == 1 and _m._arr(v).dtype.kind != "c":
        return v
    t = _u.name_text(v, "value") if _istext(v) else None
    if t is None:
        raise _err("The option %s must be a character vector or a string scalar." % name)
    if name in _CHOICES and t not in _CHOICES[name]:
        raise _err("The option %s must be one of: %s." % (name, ", ".join(_CHOICES[name])))
    return Char(t)


@bs("weboptions")
def weboptions_(*args):
    """the options of webread, websave and webwrite, from names and values"""
    v = dict.fromkeys(_OPTIONS, Char(""))
    v.update({k: Char("auto") for k in ("CharacterEncoding", "ContentType", "MediaType", "RequestMethod")})
    v.update(UserAgent=Char("MATLAB " + _text(_m._B["version"].call(1, []))), Timeout=5.0, ContentReader=_m._empty_double(),
             HeaderFields=_m._empty_double(), ArrayFormat=Char("csv"), CertificateFilename=Char("default"),
             BasicAuthenticationMethod=Char("challenge"))
    for name, x in _named(args, _OPTIONS, "weboptions"):
        v[name] = _option(name, x)
    return WebOptions(v)


def _named(args, names, what):
    if len(args) % 2:
        raise _err("%s: each option's name needs a value." % what)
    out = []
    for i in range(0, len(args), 2):
        t = _text(args[i]).lower() if _istext(args[i]) and _text(args[i]) is not None else ""
        n = next((k for k in names if k.lower() == t), None)
        if n is None:
            raise _err("%s: the options are %s." % (what, ", ".join(names)))
        out.append((n, args[i + 1]))
    return out


# ------------------------------------------------------------------ one request

class _Failed(Exception):
    """the pinned answer isn't a success, or a file isn't there"""


def _fetch(what, url):
    """(body, content type) of the pinned answer at url"""
    from urllib.error import HTTPError, URLError
    from urllib.request import urlopen
    try:
        with urlopen(url) as r:
            return r.read(), r.headers.get("Content-Type") or ""
    except HTTPError as e:
        raise _Failed("%s: the answer pinned for %s is an error, HTTP status %d %s." % (what, e.url, e.code, e.msg)) from None
    except URLError as e:
        raise _err(_NO_NET % (what, e.reason)) from None


def _with_query(url, parts):
    if not parts:
        return url
    url, mark, fragment = url.partition("#")
    join = "" if url.endswith(("?", "&")) else "&" if "?" in url else "?"
    return url + join + "&".join(parts) + mark + fragment


def _address(what, v):
    url = v.encoded() if type(v) is _u.URI else _u.name_text(v, "web address")
    if not re.match("https?://", url, re.I):
        raise _err("%s: the address must start with http:// or https://." % what)
    return url


def _request(what, args):
    """the answer to webread's or websave's arguments, and the options"""
    args = list(args)
    o = args.pop() if type(args[-1]) is WebOptions else weboptions_()
    if not args:
        raise _err("%s: the web address is missing." % what)
    url = _address(what, args[0])
    if len(args) % 2 == 0:
        raise _err("%s: each query name needs a value." % what)
    fmt = o.text("ArrayFormat")
    url = _with_query(url, [_u.pair(_u.name_text(args[i]), args[i + 1], fmt, False) for i in range(1, len(args), 2)])
    if o.text("RequestMethod") not in ("auto", "get"):
        raise _err(_NO_NET % (what, "only GET requests are pinned"))
    for k in ("Username", "Password", "KeyName", "KeyValue", "HeaderFields"):
        if _m._numel(o.v[k]):
            raise _err(_NO_NET % (what, "an answer pinned there doesn't depend on the option %s" % k))
    try:
        body, ctype = _fetch(what, url)
    except _Failed as e:
        raise _err(str(e)) from None
    return url, body, ctype, o


def _decoded(what, body, ctype, encoding):
    """the body as text: in the encoding asked for, else the answer's own, else UTF-8"""
    if encoding == "auto":
        m = re.search(";\\s*charset\\s*=\\s*\"?([^\\s;\"]+)", ctype, re.I)
        encoding = m.group(1) if m else "UTF-8"
    try:
        return body.decode(encoding)
    except LookupError:
        raise _err("%s: the character encoding '%s' is not supported in Sagebrush." % (what, encoding)) from None
    except UnicodeDecodeError:
        raise _err("%s: the content is not text in the encoding %s. The option CharacterEncoding names another." % (what, encoding)) from None


def _bytes(body):
    return _m._box(np.frombuffer(body, dtype=np.uint8).reshape(_m._stored((len(body), 1))).copy())


_FORM = ("application/javascript", "application/x-javascript", "application/x-www-form-urlencoded")


def _kind(ctype, url):
    """which of ContentType's kinds a media type is"""
    t = ctype.partition(";")[0].strip().lower()
    if t == "application/json":
        return "json"
    if t in ("text/xml", "application/xml"):
        return "xmldom"
    if t == "text/csv" or "spreadsheet" in t or t == "application/vnd.ms-excel":
        return "table"
    if t in ("text/plain", "text/html") or t in _FORM or url.partition("#")[0].partition("?")[0].endswith(".m"):
        return "text"
    if t.startswith(("image/", "audio/")):
        return t[:5]
    if t.startswith("text/") or t.endswith(("+json", "+xml")) or not t:
        return ""
    return "binary"


@bi("webread")
def webread_(nargout, url, *args):
    """the content of a pinned web address, as text, numbers, a structure or bytes"""
    url, body, ctype, o = _request("webread", (url,) + args)
    if _m._numel(o.v["ContentReader"]):
        return _read_with(nargout, o.v["ContentReader"], url, body)
    kind = _kind(ctype, url)
    want = o.text("ContentType")
    if want == "auto":
        want = "text" if kind == "xmldom" else kind
        if not want:
            raise _err("webread: Sagebrush doesn't choose an output type for the content type '%s'. Set the option ContentType, "
                       "for example to 'text' or 'binary'." % ctype)
    if want in ("image", "audio", "table", "xmldom"):
        raise _err("webread: content as '%s' is not supported in Sagebrush yet. The option ContentType 'binary' gives its bytes%s."
                   % (want, ", 'text' its text" if want in ("table", "xmldom") else ""))
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:TooManyOutputs")
    if want == "binary" or want == "raw" and kind not in ("text", "xmldom", "json"):
        return _bytes(body)
    if want == "text" and kind in ("image", "audio", "binary"):
        raise _err("webread: the content type '%s' is not text." % ctype)
    text = _decoded("webread", body, ctype, o.text("CharacterEncoding"))
    if want == "json":
        return _m._B["jsondecode"].call(1, [Char(text)])
    if want == "raw":
        return Char(np.array([[float(ord(c)) for c in text]]).reshape(_m._stored((len(text), 1))))
    return Char(text)


def _read_with(nargout, f, url, body):
    """ContentReader's results for a file with the content (its name ends as the address does)"""
    import os
    import tempfile
    m = re.search("/[^/]*(\\.[A-Za-z0-9]+)\\Z", re.sub("[?#].*", "", url.partition("://")[2]))
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "content" + (m.group(1) if m else ""))
        with open(p, "wb") as fh:
            fh.write(body)
        return f.call(nargout, [Char(p)])


@bs("websave")
def websave_(filename, url, *args):
    """saves the content of a pinned web address, byte for byte, and gives the file's full name"""
    import os
    name = _u.name_text(filename, "file")
    if not name:
        raise _err("websave: the file's name is empty.")
    if _m._latex[0]:
        raise _err("websave: code in a LaTeX document can't write files.")
    body = _request("websave", (url,) + args)[1]
    path = os.path.abspath(name)
    try:
        with open(path, "wb") as fh:
            fh.write(body)
    except OSError as e:
        raise _err("websave: can't write the file %s: %s." % (path, e.strerror or "an error")) from None
    if path.endswith(".m"):
        _m._refresh_path()
    return Char(path)


@bi("webwrite")
def webwrite_(nargout, url, *args):
    """refused: it sends data, and a program here has no access to the network"""
    raise _err("webwrite: access to the network is not supported in Sagebrush, so data can't be sent to a web service.")


_URLREAD = ("Get", "Post", "Charset", "Timeout", "UserAgent", "Authentication", "Username", "Password")


@bi("urlread")
def urlread_(nargout, url, *args):
    """the text at a pinned web address or in a file named by a file:// address, and whether it was read"""
    url = _u.name_text(url, "web address")
    encoding = "auto"
    query = []
    for name, v in _named(args, _URLREAD, "urlread"):
        if name == "Get":
            if type(v) is not Cell or len(v.a) % 2:
                raise _err("urlread: the option Get must be a cell array of names and values.")
            query = [_u.pair(_u.name_text(v.a[i]), v.a[i + 1], "csv", False) for i in range(0, len(v.a), 2)]
        elif name == "Post":
            raise _err(_NO_NET % ("urlread", "only GET requests are pinned"))
        elif name == "Timeout":
            _option("Timeout", v)
        elif name in ("Charset", "UserAgent"):
            t = _u.name_text(v, "value")
            encoding = t if name == "Charset" else encoding
        else:
            raise _err(_NO_NET % ("urlread", "an answer pinned there doesn't depend on the option %s" % name))
    try:
        if re.match("file:", url, re.I):
            body, ctype = _local(url, query), ""
        else:
            body, ctype = _fetch("urlread", _with_query(_address("urlread", Char(url)), query))
    except _Failed as e:
        if nargout < 2:
            raise _err(str(e)) from None
        return [Char(""), 0.0]
    text = Char(_decoded("urlread", body, ctype, encoding))
    return text if nargout < 2 else [text, 1.0]


def _local(url, query):
    m = re.match("file://(?:localhost)?(/[^?#]*)\\Z", url, re.I)
    if m is None or query:
        raise _err("urlread: a file's address must be file:/// and the file's full path, without a query.")
    path = _u.decode(m.group(1))
    try:
        with open(path, "rb") as fh:
            return fh.read()
    except OSError as e:
        raise _Failed("urlread: can't read the file %s: %s." % (path, e.strerror or "an error")) from None
