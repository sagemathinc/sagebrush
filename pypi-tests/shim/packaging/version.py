import functools
import re


@functools.total_ordering
class Version:
    def __init__(self, version):
        # (a release number, and a local part ("2.5.1+local"), which orders it after that release; anything else, a
        # pre-release say, is refused, not guessed at)
        m = re.fullmatch(r"(\d+(?:\.\d+)*)(\+[A-Za-z0-9.]+)?", version)
        if not m:
            raise NotImplementedError("packaging.version: only plain release numbers, not %r" % version)
        self._text = version
        parts = [int(p) for p in m[1].split(".")]
        while len(parts) > 1 and parts[-1] == 0:
            parts.pop()
        self.release = tuple(parts)
        self.local = m[2] or ""

    def __str__(self):
        return self._text

    def __eq__(self, other):
        return isinstance(other, Version) and (self.release, self.local) == (other.release, other.local)

    def __lt__(self, other):
        return (self.release, self.local) < (other.release, other.local)

    def __hash__(self):
        return hash((self.release, self.local))


def parse(version):
    return Version(version)
