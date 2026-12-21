"""MATLAB, Matrix Market and WAV files."""
from .matlab import loadmat, savemat, whosmat, MatReadError
from ._market import mmread, mmwrite, mminfo
from . import wavfile

__all__ = ["loadmat", "savemat", "whosmat", "MatReadError",
           "mmread", "mmwrite", "mminfo", "wavfile", "netcdf_file", "FortranFile", "hb_read", "readsav"]


def netcdf_file(*args, **kwargs):
    raise NotImplementedError("scipy.io.netcdf_file: NetCDF files")


def FortranFile(*args, **kwargs):
    raise NotImplementedError("scipy.io.FortranFile: Fortran unformatted files")


def hb_read(*args, **kwargs):
    raise NotImplementedError("scipy.io.hb_read: Harwell-Boeing files")


def readsav(*args, **kwargs):
    raise NotImplementedError("scipy.io.readsav: IDL save files")


__import__("_not_yet").install(__name__)
