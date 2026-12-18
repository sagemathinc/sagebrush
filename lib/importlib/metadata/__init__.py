"""importlib.metadata, for the distributions this runtime has: the curated
PyPI packages (packages/pypi-<name>/, pinned in its package registry) and
the optional packages of the session's package set that stand for one
(optional/<name>/sagebrush.json's "distribution": scikit-learn, pandas).

CPython 3.14's Lib/importlib/metadata reads installed distributions'
*.dist-info directories; Sagebrush installs none, so this module is not a
copy (PSF License; see cdn/LICENSE-CPython.txt). Its parts:

- version(name): a curated package's pinned version, or an optional
  package's own version, looked up by the project's normalized name, as
  CPython's Prepared.normalize does it;
- PackageNotFoundError, as CPython's (a ModuleNotFoundError), for any other
  name: Sagebrush's own modules (numpy, say) are not distributions here;
- entry_points(**params), EntryPoint and EntryPoints, as CPython's: these
  distributions are installed without a *.dist-info directory, so none
  declares an entry point (as a package on sys.path without one, on
  CPython), and every selection is empty (the classes are CPython 3.14's,
  PSF License). NetworkX's import asks for its backends' group this way;
- the rest of CPython's API (distribution, metadata, files, requires, ...)
  is refused with NotImplementedError naming it, never answered with
  something plausible.
"""
import re

__all__ = ["PackageNotFoundError", "entry_points", "version"]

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
    found = _curated().get(_normalize(distribution_name))
    if found is None:
        raise PackageNotFoundError(distribution_name)
    return found


class EntryPoint:
    """An entry point as defined by Python packaging conventions.

    See `the packaging docs on entry points
    <https://packaging.python.org/specifications/entry-points/>`_
    for more information.
    """

    pattern = re.compile(
        r'(?P<module>[\w.]+)\s*'
        r'(:\s*(?P<attr>[\w.]+)\s*)?'
        r'((?P<extras>\[.*\])\s*)?$'
    )

    # (the distribution it came from: there is none here)
    dist = None

    def __init__(self, name, value, group):
        vars(self).update(name=name, value=value, group=group)

    def load(self):
        """Load the entry point from its definition. If only a module
        is indicated by the value, return that module. Otherwise,
        return the named object.
        """
        import functools
        from importlib import import_module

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

    def __setattr__(self, name, value):
        raise AttributeError("EntryPoint objects are immutable.")

    def matches(self, **params):
        """EntryPoint matches the given parameters: each of them equals
        this entry point's attribute of that name."""
        return all(value == getattr(self, param) for param, value in params.items())

    def _key(self):
        return self.name, self.value, self.group

    def __lt__(self, other):
        return self._key() < other._key()

    def __eq__(self, other):
        return self._key() == other._key()

    def __repr__(self):
        return f'EntryPoint(name={self.name!r}, value={self.value!r}, group={self.group!r})'

    def __hash__(self):
        return hash(self._key())


class EntryPoints(tuple):
    """An immutable collection of selectable EntryPoint objects."""

    __slots__ = ()

    def __getitem__(self, name):
        """Get the EntryPoint in self matching name."""
        try:
            return next(iter(self.select(name=name)))
        except StopIteration:
            raise KeyError(name)

    def __repr__(self):
        return f'{self.__class__.__name__}({tuple(self)!r})'

    def select(self, **params):
        """Select entry points from self that match the given parameters
        (typically group and/or name)."""
        return EntryPoints(ep for ep in self if ep.matches(**params))

    @property
    def names(self):
        """Return the set of all names of all entry points."""
        return {ep.name for ep in self}

    @property
    def groups(self):
        """Return the set of all groups of all entry points."""
        return {ep.group for ep in self}


def entry_points(**params):
    """Return EntryPoint objects for all installed packages.

    Pass selection parameters (group or name) to filter the result to
    entry points matching those properties (see EntryPoints.select()).

    (No distribution here declares an entry point: the selection is
    always empty.)

    :return: EntryPoints for all installed packages.
    """
    return EntryPoints().select(**params)


def __getattr__(name):
    if name in _REFUSED:
        raise NotImplementedError(f"importlib.metadata.{name} is not supported here: only version(), "
                                  "entry_points() and PackageNotFoundError, for the curated PyPI packages")
    raise AttributeError(f"module 'importlib.metadata' has no attribute {name!r}")
