"""RIFF WAVE PCM and IEEE floating-point sound files."""

import struct as _struct
import warnings as _warnings
import numpy as _np

__all__ = ["read", "write", "WavFileWarning"]


class WavFileWarning(UserWarning):
    """A recoverable problem encountered while reading a WAV file."""


def _chunk(name, payload):
    return name + _struct.pack("<I", len(payload)) + payload


def write(filename, rate, data):
    """Write a mono or multichannel array, with encoding and bit depth determined by its dtype."""
    if data.dtype.name not in ("uint8", "int16", "int32", "int64", "float32", "float64"):
        raise ValueError("Unsupported data type '%s'" % data.dtype)
    channels = 1 if data.ndim == 1 else data.shape[1]
    floating = data.dtype.kind == "f"
    block = channels * data.itemsize
    fmt = _struct.pack("<HHIIHH", 3 if floating else 1, channels, rate, rate * block, block, 8 * data.itemsize)
    if floating:
        fmt += b"\0\0"
    chunks = b"WAVE" + _chunk(b"fmt ", fmt)
    if floating:
        chunks += _chunk(b"fact", _struct.pack("<I", data.shape[0]))
    chunks += _chunk(b"data", data.tobytes())
    raw = _chunk(b"RIFF", chunks)
    if hasattr(filename, "write"):
        filename.write(raw)
        filename.seek(0)
    else:
        with open(filename, "wb") as f:
            f.write(raw)


def _format(raw, endian):
    if len(raw) < 16:
        raise ValueError("Binary structure of wave file is not compliant")
    tag, channels, rate, byte_rate, block, bits = _struct.unpack_from(endian + "HHIIHH", raw)
    if tag == 65534:  # WAVE_FORMAT_EXTENSIBLE: the subformat GUID starts at offset 24
        if len(raw) < 40 or _struct.unpack_from(endian + "H", raw, 16)[0] < 22:
            raise ValueError("Binary structure of wave file is not compliant")
        tag = _struct.unpack_from(endian + "I", raw, 24)[0]
    if tag not in (1, 3):
        names = {2: "ADPCM", 6: "ALAW", 7: "MULAW", 17: "DVI_ADPCM", 85: "MPEGLAYER3"}
        raise ValueError("Unknown wave file format: %s. Supported formats: PCM, IEEE_FLOAT"
                         % names.get(tag, hex(tag)))
    if tag == 1 and byte_rate != rate * block:
        raise ValueError("WAV header is invalid: nAvgBytesPerSec must equal product of nSamplesPerSec and "
                         "nBlockAlign, but file has nSamplesPerSec = %d, nBlockAlign = %d, and nAvgBytesPerSec = %d"
                         % (rate, block, byte_rate))
    if not channels or not block or block % channels:
        raise ValueError("Binary structure of wave file is not compliant")
    return tag, rate, channels, block // channels, bits


def _samples(raw, endian, fmt, stream):
    tag, rate, channels, width, bits = fmt
    if tag == 3 and bits not in (32, 64):
        raise ValueError("Unsupported bit depth: the WAV file has %d-bit floating-point data." % bits)
    if width == 3 and tag == 1:
        # Left-justify packed PCM in int32, including the sign bit.
        packed = _np.frombuffer(raw, dtype="uint8").reshape((-1, 3))
        buf = _np.zeros((packed.shape[0], 4), dtype="uint8")
        buf[:, 1:] = packed if endian == "<" else packed[:, ::-1]
        a = _np.frombuffer(buf.tobytes(), dtype="int32").copy()
    else:
        if width not in (1, 2, 4, 8):
            raise NotImplementedError("WAV sample width of %d bytes" % width)
        kind = "f" if tag == 3 else ("u" if bits <= 8 else "i")
        a = _np.frombuffer(raw, dtype=endian + kind + str(width))
        if not stream:
            a = a.copy()
    return rate, a.reshape((-1, channels)) if channels > 1 else a


def read(filename, mmap=False):
    """Return the sample rate and array of samples. Packed 24-bit PCM is left-justified in int32."""
    stream = hasattr(filename, "read")
    if stream:
        data = filename.read()
        filename.seek(0)
    else:
        if mmap:
            raise NotImplementedError("wavfile.read with mmap=True")
        with open(filename, "rb") as f:
            data = f.read()
    magic = data[:4]
    if magic == b"RF64":
        raise NotImplementedError("RF64 WAV files")
    if magic not in (b"RIFF", b"RIFX"):
        raise ValueError("File format %r not understood. Only 'RIFF', 'RIFX', and 'RF64' supported." % magic)
    endian = "<" if magic == b"RIFF" else ">"
    end = _struct.unpack(endian + "I", data[4:8])[0] + 8
    if data[8:12] != b"WAVE":
        raise ValueError("Not a WAV file. RIFF form type is %r." % data[8:12])
    fmt = result = None
    pos = 12
    while pos < end:
        chunk = data[pos:pos + 4]
        if not chunk:
            if result is None:
                raise ValueError("Unexpected end of file.")
            _warnings.warn("Reached EOF prematurely; finished at %d bytes, expected %d bytes from header."
                           % (pos, end), WavFileWarning)
            break
        if len(chunk) < 4:
            if result is None:
                raise ValueError("Incomplete chunk ID: %r" % chunk)
            _warnings.warn("Incomplete chunk ID: %r, ignoring it." % chunk, WavFileWarning)
        if chunk not in (b"fmt ", b"data", b"fact", b"LIST", b"JUNK"):
            _warnings.warn("Chunk (non-data) not understood, skipping it.", WavFileWarning)
        if pos + 8 > len(data):
            break
        size = _struct.unpack_from(endian + "I", data, pos + 4)[0]
        pos += 8
        if chunk == b"fmt ":
            fmt = _format(data[pos:pos + size], endian)
        elif chunk == b"data":
            if fmt is None:
                raise ValueError("No fmt chunk before data")
            result = _samples(data[pos:pos + size], endian, fmt, stream)
        pos = min(pos + size, len(data)) + size % 2
    if result is None:
        raise ValueError("Unexpected end of file.")
    return result


__import__("_not_yet").install(__name__)
