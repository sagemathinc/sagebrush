"""numpy.lib: NumPy's helpers that are not in its main namespace. The classes here are NumPy 2.5.1's (lib/_version.py and
lib/_arrayterator_impl.py, BSD-3-Clause, see NOTICE.md)."""
import re as _re
from functools import reduce as _reduce
from operator import mul as _mul

from . import array_utils, mixins, scimath, stride_tricks

__all__ = ["Arrayterator", "array_utils", "mixins", "NumpyVersion", "scimath", "stride_tricks"]


class NumpyVersion:
    __module__ = 'numpy.lib'

    def __init__(self, vstring):
        self.vstring = vstring
        ver_main = _re.match('\\d+\\.\\d+\\.\\d+', vstring)
        if not ver_main:
            raise ValueError('Not a valid numpy version string')
        self.version = ver_main.group()
        self.major, self.minor, self.bugfix = [int(x) for x in self.version.split('.')]
        if len(vstring) == ver_main.end():
            self.pre_release = 'final'
        else:
            alpha = _re.match('a\\d', vstring[ver_main.end():])
            beta = _re.match('b\\d', vstring[ver_main.end():])
            rc = _re.match('rc\\d', vstring[ver_main.end():])
            pre_rel = [m for m in [alpha, beta, rc] if m is not None]
            if pre_rel:
                self.pre_release = pre_rel[0].group()
            else:
                self.pre_release = ''
        self.is_devversion = bool(_re.search('.dev', vstring))

    def _compare_version(self, other):
        if self.major == other.major:
            if self.minor == other.minor:
                if self.bugfix == other.bugfix:
                    vercmp = 0
                elif self.bugfix > other.bugfix:
                    vercmp = 1
                else:
                    vercmp = -1
            elif self.minor > other.minor:
                vercmp = 1
            else:
                vercmp = -1
        elif self.major > other.major:
            vercmp = 1
        else:
            vercmp = -1
        return vercmp

    def _compare_pre_release(self, other):
        if self.pre_release == other.pre_release:
            vercmp = 0
        elif self.pre_release == 'final':
            vercmp = 1
        elif other.pre_release == 'final':
            vercmp = -1
        elif self.pre_release > other.pre_release:
            vercmp = 1
        else:
            vercmp = -1
        return vercmp

    def _compare(self, other):
        if not isinstance(other, (str, NumpyVersion)):
            raise ValueError('Invalid object to compare with NumpyVersion.')
        if isinstance(other, str):
            other = NumpyVersion(other)
        vercmp = self._compare_version(other)
        if vercmp == 0:
            vercmp = self._compare_pre_release(other)
            if vercmp == 0:
                if self.is_devversion is other.is_devversion:
                    vercmp = 0
                elif self.is_devversion:
                    vercmp = -1
                else:
                    vercmp = 1
        return vercmp

    def __lt__(self, other):
        return self._compare(other) < 0

    def __le__(self, other):
        return self._compare(other) <= 0

    def __eq__(self, other):
        return self._compare(other) == 0

    def __ne__(self, other):
        return self._compare(other) != 0

    def __gt__(self, other):
        return self._compare(other) > 0

    def __ge__(self, other):
        return self._compare(other) >= 0

    def __repr__(self):
        return f'NumpyVersion({self.vstring})'


class Arrayterator:
    __module__ = 'numpy.lib'

    def __init__(self, var, buf_size=None):
        self.var = var
        self.buf_size = buf_size
        self.start = [0 for dim in var.shape]
        self.stop = list(var.shape)
        self.step = [1 for dim in var.shape]

    def __getattr__(self, attr):
        return getattr(self.var, attr)

    def __getitem__(self, index):
        if not isinstance(index, tuple):
            index = (index,)
        fixed = []
        length, dims = (len(index), self.ndim)
        for slice_ in index:
            if slice_ is Ellipsis:
                fixed.extend([slice(None)] * (dims - length + 1))
                length = len(fixed)
            elif isinstance(slice_, int):
                fixed.append(slice(slice_, slice_ + 1, 1))
            else:
                fixed.append(slice_)
        index = tuple(fixed)
        if len(index) < dims:
            index += (slice(None),) * (dims - len(index))
        out = self.__class__(self.var, self.buf_size)
        for i, (start, stop, step, slice_) in enumerate(zip(self.start, self.stop, self.step, index)):
            out.start[i] = start + (slice_.start or 0)
            out.step[i] = step * (slice_.step or 1)
            out.stop[i] = start + (slice_.stop or stop - start)
            out.stop[i] = min(stop, out.stop[i])
        return out

    def __array__(self, dtype=None, copy=None):
        slice_ = tuple((slice(*t) for t in zip(self.start, self.stop, self.step)))
        return self.var[slice_]

    @property
    def flat(self):
        for block in self:
            yield from block.flat

    @property
    def shape(self):
        return tuple(((stop - start - 1) // step + 1 for start, stop, step in zip(self.start, self.stop, self.step)))

    def __iter__(self):
        if [dim for dim in self.shape if dim <= 0]:
            return
        start = self.start[:]
        stop = self.stop[:]
        step = self.step[:]
        ndims = self.var.ndim
        while True:
            count = self.buf_size or _reduce(_mul, self.shape)
            rundim = 0
            for i in range(ndims - 1, -1, -1):
                if count == 0:
                    stop[i] = start[i] + 1
                elif count <= self.shape[i]:
                    stop[i] = start[i] + count * step[i]
                    rundim = i
                else:
                    stop[i] = self.stop[i]
                stop[i] = min(self.stop[i], stop[i])
                count = count // self.shape[i]
            slice_ = tuple((slice(*t) for t in zip(start, stop, step)))
            yield self.var[slice_]
            start[rundim] = stop[rundim]
            for i in range(ndims - 1, 0, -1):
                if start[i] >= self.stop[i]:
                    start[i] = self.start[i]
                    start[i - 1] += self.step[i - 1]
            if start[0] >= self.stop[0]:
                return


def __getattr__(attr):
    from numpy import _missing
    if attr == "emath":
        raise AttributeError("numpy.lib.emath was an alias for emath module that was removed in NumPy 2.0. Replace usages of "
                             "numpy.lib.emath with numpy.emath.", name=None)
    if attr in ("histograms", "type_check", "nanfunctions", "function_base", "arraypad", "arraysetops", "ufunclike", "utils",
                "twodim_base", "shape_base", "polynomial", "index_tricks"):
        raise AttributeError(f"numpy.lib.{attr} is now private. If you are using a public function, it should be available in "
                             "the main numpy namespace, otherwise check the NumPy 2.0 migration guide.", name=None)
    if attr == "arrayterator":
        raise AttributeError("numpy.lib.arrayterator submodule is now private. To access Arrayterator class use "
                             "numpy.lib.Arrayterator.", name=None)
    raise _missing(f"module 'numpy.lib' has no attribute {attr!r}", attr, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
