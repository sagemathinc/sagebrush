"""importlib.metadata, for the distributions this runtime has: those whose
*.dist-info or *.egg-info directory lies on sys.path, the curated
PyPI packages (packages/pypi-<name>/, pinned in its package registry) and
the optional packages of the session's package set that stand for one
(optional/<name>/sagebrush.json's "distribution": scikit-learn, pandas).

CPython 3.14's Lib/importlib/metadata reads only such directories;
Sagebrush installs none of its own packages that way, so this module is not a
copy (PSF License; see cdn/LICENSE-CPython.txt). Its parts:

- version(name): the version in a distribution's METADATA on sys.path, else a curated package's pinned version, or an optional
  package's own version, looked up by the project's normalized name, as
  CPython's Prepared.normalize does it;
- PackageNotFoundError, as CPython's (a ModuleNotFoundError), for any other
  name: Sagebrush's own modules (numpy, say) are not distributions here;
- entry_points(**params): the entry points of the distributions on sys.path, then those the curated packages' wheels declare (their entry_points.txt, recorded in
  the registry), as CPython's EntryPoint and EntryPoints (Lib/importlib/metadata's, copied; an entry point's dist is
  None, Sagebrush having no Distribution objects); the optional set's distributions declare none;
- the rest of CPython's API (distribution, metadata, files,
  requires, ...) is refused with NotImplementedError naming it, never
  answered with something plausible.
"""
import collections
import functools
import operator
import re
import textwrap
from importlib import import_module

__all__ = ["EntryPoint", "EntryPoints", "PackageNotFoundError", "entry_points", "version"]

# (CPython's names this module does not provide: refused when asked for)
_REFUSED = {
    "Distribution", "DistributionFinder", "PackageMetadata",
    "PackagePath", "FileHash", "MetadataPathFinder", "PathDistribution",
    "distribution", "distributions", "files", "metadata",
    "packages_distributions", "requires",
}


class PackageNotFoundError(ModuleNotFoundError):
    """The package was not found."""

    def __str__(self) -> str:
        return f"No package metadata was found for {self.name}"

    @property
    def name(self) -> str:  # type: ignore[override]
        (name,) = self.args
        return name


def _normalize(name):
    """PEP 503 normalization plus dashes as underscores (CPython's
    Prepared.normalize)."""
    return re.sub(r"[-_.]+", "-", name).lower().replace("-", "_")


def _curated():
    """{normalized project name: version} of the curated packages in the
    registry, empty if there is none."""
    import builtins
    import json

    # (the reader called once: it is a builtin anyone can replace)
    reader = getattr(builtins, "__pyjs_package_registry__", None)
    raw = reader() if reader is not None else None
    reg = json.loads(raw) if raw is not None else {}
    out = {}
    for pkg in (reg.get("packages") or {}).values():
        info = pkg.get("pypi")
        if info:
            out[_normalize(info["project"])] = info["version"]
    # (the optional set's, after: a curated package keeps its name)
    optional = getattr(builtins, "__pyjs_optional_distributions__", None)
    raw = optional() if optional is not None else None
    for name, ver in (json.loads(raw) if raw is not None else {}).items():
        out.setdefault(_normalize(name), ver)
    return out


def _on_path():
    """{normalized project name: its metadata directory} of the distributions on sys.path, the first of each name, as
    CPython's MetadataPathFinder and _unique find them."""
    import os
    import sys

    out = {}
    for root in sys.path:
        # (a str or a path object, as CPython's FastPath; anything else that can't be listed is passed over)
        if not isinstance(root, (str, os.PathLike)):
            continue
        try:
            names = os.listdir(root or ".")
        except Exception:
            continue
        for name in names:
            stem, dot, kind = name.lower().rpartition(".")
            if dot and kind in ("dist-info", "egg-info"):
                out.setdefault(_normalize(stem.partition("-")[0]), os.path.join(root, name))
    return out


def _read(folder, *names):
    # (the first of the files that is there and not empty, else "")
    import os

    for name in names:
        try:
            with open(os.path.join(folder, name) if name else folder, encoding="utf-8") as f:
                text = f.read()
        except (FileNotFoundError, IsADirectoryError, NotADirectoryError, PermissionError):
            continue
        if text:
            return text
    return ""


def _header(text, name):
    # (the first header of the name in a METADATA file, as email.message_from_string and CPython's _adapters.Message
    # read it: a value goes on in the indented lines after it, its own indentation then taken off; the headers end at
    # the first line that is neither; None when there is none)
    value = None
    for line in text.split("\n"):
        line += "\n"
        if line[0] in " \t":
            if value is not None:
                value += line
            continue
        if value is not None or not re.match(r"[!-9;-~]*:|From ", line):
            break
        key, colon, rest = line.partition(":")
        if colon and key.lower() == name:
            value = rest
    if value is None:
        return None
    value = value.lstrip(" \t\r\n").rstrip("\r\n")
    return textwrap.dedent(" " * 8 + value) if "\n" in value else value


def version(distribution_name):
    """Get the version string for the named package.

    :param distribution_name: The name of the distribution package to query.
    :return: The version string for the package as defined in the package's
        "Version" metadata key.
    """
    # (as CPython's Distribution.from_name: an empty name, then not found;
    # its normalization needs a str, as re.sub does)
    if not distribution_name:
        raise ValueError("A distribution name is required.")
    name = _normalize(distribution_name)
    folder = _on_path().get(name)
    if folder is not None:
        # (an .egg-info may be the metadata file itself; without a Version, None, with CPython 3.14's warning)
        found = _header(_read(folder, "METADATA", "PKG-INFO", ""), "version")
        if found is None:
            import warnings
            warnings.warn("Implicit None on return values is deprecated and will raise KeyErrors.",
                          DeprecationWarning, stacklevel=2)
        return found
    found = _curated().get(name)
    if found is None:
        raise PackageNotFoundError(distribution_name)
    return found


# (CPython's _collections.Pair)
class Pair(collections.namedtuple('Pair', 'name value')):
    @classmethod
    def parse(cls, text):
        return cls(*map(str.strip, text.split("=", 1)))


class Sectioned:
    """
    A simple entry point config parser for performance

    >>> for item in Sectioned.read(Sectioned._sample):
    ...     print(item)
    Pair(name='sec1', value='# comments ignored')
    Pair(name='sec1', value='a = 1')
    Pair(name='sec1', value='b = 2')
    Pair(name='sec2', value='a = 2')

    >>> res = Sectioned.section_pairs(Sectioned._sample)
    >>> item = next(res)
    >>> item.name
    'sec1'
    >>> item.value
    Pair(name='a', value='1')
    >>> item = next(res)
    >>> item.value
    Pair(name='b', value='2')
    >>> item = next(res)
    >>> item.name
    'sec2'
    >>> item.value
    Pair(name='a', value='2')
    >>> list(res)
    []
    """

    _sample = textwrap.dedent(
        """
        [sec1]
        # comments ignored
        a = 1
        b = 2

        [sec2]
        a = 2
        """
    ).lstrip()

    @classmethod
    def section_pairs(cls, text):
        return (
            section._replace(value=Pair.parse(section.value))
            for section in cls.read(text, filter_=cls.valid)
            if section.name is not None
        )

    @staticmethod
    def read(text, filter_=None):
        lines = filter(filter_, map(str.strip, text.splitlines()))
        name = None
        for value in lines:
            section_match = value.startswith('[') and value.endswith(']')
            if section_match:
                name = value.strip('[]')
                continue
            yield Pair(name, value)

    @staticmethod
    def valid(line):
        return line and not line.startswith('#')


class EntryPoint:
    """An entry point as defined by Python packaging conventions.

    See `the packaging docs on entry points
    <https://packaging.python.org/specifications/entry-points/>`_
    for more information.

    >>> ep = EntryPoint(
    ...     name=None, group=None, value='package.module:attr [extra1, extra2]')
    >>> ep.module
    'package.module'
    >>> ep.attr
    'attr'
    >>> ep.extras
    ['extra1', 'extra2']
    """

    pattern = re.compile(
        r'(?P<module>[\w.]+)\s*'
        r'(:\s*(?P<attr>[\w.]+)\s*)?'
        r'((?P<extras>\[.*\])\s*)?$'
    )
    """
    A regular expression describing the syntax for an entry point,
    which might look like:

        - module
        - package.module
        - package.module:attribute
        - package.module:object.attribute
        - package.module:attr [extra1, extra2]

    Other combinations are possible as well.

    The expression is lenient about whitespace around the ':',
    following the attr, and following any extras.
    """

    dist = None

    def __init__(self, name, value, group):
        vars(self).update(name=name, value=value, group=group)

    def load(self):
        """Load the entry point from its definition. If only a module
        is indicated by the value, return that module. Otherwise,
        return the named object.
        """
        match = self.pattern.match(self.value)
        module = import_module(match.group('module'))
        attrs = filter(None, (match.group('attr') or '').split('.'))
        return functools.reduce(getattr, attrs, module)

    @property
    def module(self):
        match = self.pattern.match(self.value)
        assert match is not None
        return match.group('module')

    @property
    def attr(self):
        match = self.pattern.match(self.value)
        assert match is not None
        return match.group('attr')

    @property
    def extras(self):
        match = self.pattern.match(self.value)
        assert match is not None
        return re.findall(r'\w+', match.group('extras') or '')

    def _for(self, dist):
        vars(self).update(dist=dist)
        return self

    def matches(self, **params):
        """
        EntryPoint matches the given parameters.

        >>> ep = EntryPoint(group='foo', name='bar', value='bing:bong [extra1, extra2]')
        >>> ep.matches(group='foo')
        True
        >>> ep.matches(name='bar', value='bing:bong [extra1, extra2]')
        True
        >>> ep.matches(group='foo', name='other')
        False
        >>> ep.matches()
        True
        >>> ep.matches(extras=['extra1', 'extra2'])
        True
        >>> ep.matches(module='bing')
        True
        >>> ep.matches(attr='bong')
        True
        """
        attrs = (getattr(self, param) for param in params)
        return all(map(operator.eq, params.values(), attrs))

    def _key(self):
        return self.name, self.value, self.group

    def __lt__(self, other):
        return self._key() < other._key()

    def __eq__(self, other):
        return self._key() == other._key()

    def __setattr__(self, name, value):
        raise AttributeError("EntryPoint objects are immutable.")

    def __repr__(self):
        return (
            f'EntryPoint(name={self.name!r}, value={self.value!r}, '
            f'group={self.group!r})'
        )

    def __hash__(self):
        return hash(self._key())


class EntryPoints(tuple):
    """
    An immutable collection of selectable EntryPoint objects.
    """

    __slots__ = ()

    def __getitem__(self, name):
        """
        Get the EntryPoint in self matching name.
        """
        try:
            return next(iter(self.select(name=name)))
        except StopIteration:
            raise KeyError(name)

    def __repr__(self):
        """
        Repr with classname and tuple constructor to
        signal that we deviate from regular tuple behavior.
        """
        return '%s(%r)' % (self.__class__.__name__, tuple(self))

    def select(self, **params):
        """
        Select entry points from self that match the
        given parameters (typically group and/or name).
        """
        return EntryPoints(ep for ep in self if ep.matches(**params))

    @property
    def names(self):
        """
        Return the set of all names of all entry points.
        """
        return {ep.name for ep in self}

    @property
    def groups(self):
        """
        Return the set of all groups of all entry points.
        """
        return {ep.group for ep in self}

    @classmethod
    def _from_text_for(cls, text, dist):
        return cls(ep._for(dist) for ep in cls._from_text(text))

    @staticmethod
    def _from_text(text):
        return (
            EntryPoint(name=item.value.name, value=item.value.value, group=item.name)
            for item in Sectioned.section_pairs(text or '')
        )



def _registry():
    import builtins
    import json

    reader = getattr(builtins, "__pyjs_package_registry__", None)
    raw = reader() if reader is not None else None
    return json.loads(raw) if raw is not None else {}


def entry_points(**params):
    """Return EntryPoint objects for all installed packages.

    Pass selection parameters (group or name) to filter the
    result to entry points matching those properties (see
    EntryPoints.select()).

    :return: EntryPoints for all installed packages.
    """
    # (each distribution once, as CPython's _unique: those on sys.path, then the curated ones, whose entry_points.txt
    # is as their wheel has it)
    found = _on_path()
    seen, texts = set(found), [_read(folder, "entry_points.txt") for folder in found.values()]
    for pkg in (_registry().get("packages") or {}).values():
        info = pkg.get("pypi")
        if info and _normalize(info["project"]) not in seen:
            seen.add(_normalize(info["project"]))
            texts.append(info.get("entry_points") or "")
    eps = (ep for text in texts for ep in EntryPoints._from_text(text))
    return EntryPoints(eps).select(**params)


def __getattr__(name):
    if name in _REFUSED:
        raise NotImplementedError(f"importlib.metadata.{name} is not supported here: only version(), "
                                  "entry_points() and PackageNotFoundError, for the curated PyPI packages")
    raise AttributeError(f"module 'importlib.metadata' has no attribute {name!r}")
