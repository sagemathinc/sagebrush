"""Sagebrush: hashlib, CPython's interface to secure hashes and message
digests, for md5, sha1, sha224, sha256, sha384, sha512, blake2b and blake2s.

The hashes are written in Python here (CPython's come from OpenSSL or HACL*):
the same digests, for any data, but slow (megabytes take seconds) and NOT
hardened: no constant-time guarantee, no protection against timing or other
side channels.  They are for compatibility and non-security uses: reproducing
a digest another program computes, a content checksum, uuid3/uuid5.  Don't
use them where an attacker can measure them or choose the input to defeat
them: MD5 and SHA-1 are broken for collision resistance (two different inputs
with the same digest can be made), so neither may authenticate or sign
anything.  usedforsecurity is accepted, as CPython's, and changes nothing
here: every algorithm is available either way, and none is hardened.
blake2b and blake2s (RFC 7693) take CPython's parameters (digest_size, key, salt, person
and the tree hashing ones) with its checks and messages; their type is _blake2's.
sha3, shake, pbkdf2_hmac, scrypt and file_digest are not here yet.

The interface is CPython 3.14's: new(name, data=b"") and the named
constructors (data=b"", *, usedforsecurity=True, string=None), each hash
object's update, digest, hexdigest, copy, name, digest_size and block_size,
and CPython's errors (str data: "Strings must be encoded before hashing").
"""

__all__ = ("md5", "sha1", "sha224", "sha256", "sha384", "sha512", "blake2b", "blake2s",
           "new", "algorithms_guaranteed", "algorithms_available")

_NAMES = ("md5", "sha1", "sha224", "sha256", "sha384", "sha512", "blake2b", "blake2s")
algorithms_guaranteed = frozenset(_NAMES)
algorithms_available = frozenset(_NAMES)

from operator import index as _index
import _pyjs_types

_M32 = 0xFFFFFFFF
_M64 = 0xFFFFFFFFFFFFFFFF


def _bytes_of(data):
    # (a hash reads a buffer's bytes; a str must be encoded first)
    if isinstance(data, str):
        raise TypeError("Strings must be encoded before hashing")
    if type(data) is bytes:
        return data
    if not isinstance(data, memoryview):
        try:
            data = memoryview(data)
        except TypeError:
            raise TypeError("object supporting the buffer API required") from None
    if not data.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    return data.tobytes()


_MD5_K = (
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a,
    0xa8304613, 0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be,
    0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340,
    0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8,
    0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c,
    0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
    0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92,
    0xffeff47d, 0x85845dd1, 0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1,
    0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
)

_SHA256_K = (
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
)

_SHA512_K = (
    0x428a2f98d728ae22, 0x7137449123ef65cd, 0xb5c0fbcfec4d3b2f, 0xe9b5dba58189dbbc,
    0x3956c25bf348b538, 0x59f111f1b605d019, 0x923f82a4af194f9b, 0xab1c5ed5da6d8118,
    0xd807aa98a3030242, 0x12835b0145706fbe, 0x243185be4ee4b28c, 0x550c7dc3d5ffb4e2,
    0x72be5d74f27b896f, 0x80deb1fe3b1696b1, 0x9bdc06a725c71235, 0xc19bf174cf692694,
    0xe49b69c19ef14ad2, 0xefbe4786384f25e3, 0x0fc19dc68b8cd5b5, 0x240ca1cc77ac9c65,
    0x2de92c6f592b0275, 0x4a7484aa6ea6e483, 0x5cb0a9dcbd41fbd4, 0x76f988da831153b5,
    0x983e5152ee66dfab, 0xa831c66d2db43210, 0xb00327c898fb213f, 0xbf597fc7beef0ee4,
    0xc6e00bf33da88fc2, 0xd5a79147930aa725, 0x06ca6351e003826f, 0x142929670a0e6e70,
    0x27b70a8546d22ffc, 0x2e1b21385c26c926, 0x4d2c6dfc5ac42aed, 0x53380d139d95b3df,
    0x650a73548baf63de, 0x766a0abb3c77b2a8, 0x81c2c92e47edaee6, 0x92722c851482353b,
    0xa2bfe8a14cf10364, 0xa81a664bbc423001, 0xc24b8b70d0f89791, 0xc76c51a30654be30,
    0xd192e819d6ef5218, 0xd69906245565a910, 0xf40e35855771202a, 0x106aa07032bbd1b8,
    0x19a4c116b8d2d0c8, 0x1e376c085141ab53, 0x2748774cdf8eeb99, 0x34b0bcb5e19b48a8,
    0x391c0cb3c5c95a63, 0x4ed8aa4ae3418acb, 0x5b9cca4f7763e373, 0x682e6ff3d6b2b8a3,
    0x748f82ee5defb2fc, 0x78a5636f43172f60, 0x84c87814a1f0ab72, 0x8cc702081a6439ec,
    0x90befffa23631e28, 0xa4506cebde82bde9, 0xbef9a3f7b2c67915, 0xc67178f2e372532b,
    0xca273eceea26619c, 0xd186b8c721c0c207, 0xeada7dd6cde0eb1e, 0xf57d4f7fee6ed178,
    0x06f067aa72176fba, 0x0a637dc5a2c898a6, 0x113f9804bef90dae, 0x1b710b35131c471b,
    0x28db77f523047d84, 0x32caab7b40c72493, 0x3c9ebe0a15c9bebc, 0x431d67c49c100d4c,
    0x4cc5d4becb3e42b6, 0x597f299cfc657e2a, 0x5fcb6fab3ad6faec, 0x6c44198c4a475817,
)

_SHA224_H = (
    0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511,
    0x64f98fa7, 0xbefa4fa4,
)

_SHA256_H = (
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
)

_SHA384_H = (
    0xcbbb9d5dc1059ed8, 0x629a292a367cd507, 0x9159015a3070dd17, 0x152fecd8f70e5939,
    0x67332667ffc00b31, 0x8eb44a8768581511, 0xdb0c2e0d64f98fa7, 0x47b5481dbefa4fa4,
)

_SHA512_H = (
    0x6a09e667f3bcc908, 0xbb67ae8584caa73b, 0x3c6ef372fe94f82b, 0xa54ff53a5f1d36f1,
    0x510e527fade682d1, 0x9b05688c2b3e6c1f, 0x1f83d9abfb41bd6b, 0x5be0cd19137e2179,
)


def _rotl32(x, n):
    return ((x << n) | (x >> (32 - n))) & _M32


def _rotr32(x, n):
    return ((x >> n) | (x << (32 - n))) & _M32


def _rotr64(x, n):
    return ((x >> n) | (x << (64 - n))) & _M64


_MD5_S = (7, 12, 17, 22) * 4 + (5, 9, 14, 20) * 4 + (4, 11, 16, 23) * 4 + (6, 10, 15, 21) * 4


def _md5_compress(h, block):
    x = [int.from_bytes(block[i:i + 4], "little") for i in range(0, 64, 4)]
    a, b, c, d = h
    for i in range(64):
        if i < 16:
            f = (b & c) | (~b & d)
            g = i
        elif i < 32:
            f = (d & b) | (~d & c)
            g = (5 * i + 1) % 16
        elif i < 48:
            f = b ^ c ^ d
            g = (3 * i + 5) % 16
        else:
            f = c ^ (b | (~d & _M32))
            g = (7 * i) % 16
        f = (f + a + _MD5_K[i] + x[g]) & _M32
        a, d, c = d, c, b
        b = (b + _rotl32(f, _MD5_S[i])) & _M32
    return [(u + v) & _M32 for u, v in zip(h, (a, b, c, d))]


def _sha1_compress(h, block):
    w = [int.from_bytes(block[i:i + 4], "big") for i in range(0, 64, 4)]
    for t in range(16, 80):
        w.append(_rotl32(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1))
    a, b, c, d, e = h
    for t in range(80):
        if t < 20:
            f, k = (b & c) | (~b & d), 0x5A827999
        elif t < 40:
            f, k = b ^ c ^ d, 0x6ED9EBA1
        elif t < 60:
            f, k = (b & c) | (b & d) | (c & d), 0x8F1BBCDC
        else:
            f, k = b ^ c ^ d, 0xCA62C1D6
        a, b, c, d, e = (_rotl32(a, 5) + (f & _M32) + e + k + w[t]) & _M32, a, _rotl32(b, 30), c, d
    return [(u + v) & _M32 for u, v in zip(h, (a, b, c, d, e))]


def _sha256_compress(h, block):
    w = [int.from_bytes(block[i:i + 4], "big") for i in range(0, 64, 4)]
    for t in range(16, 64):
        s0 = _rotr32(w[t - 15], 7) ^ _rotr32(w[t - 15], 18) ^ (w[t - 15] >> 3)
        s1 = _rotr32(w[t - 2], 17) ^ _rotr32(w[t - 2], 19) ^ (w[t - 2] >> 10)
        w.append((w[t - 16] + s0 + w[t - 7] + s1) & _M32)
    a, b, c, d, e, f, g, hh = h
    for t in range(64):
        t1 = (hh + (_rotr32(e, 6) ^ _rotr32(e, 11) ^ _rotr32(e, 25)) + ((e & f) ^ (~e & g)) + _SHA256_K[t] + w[t]) & _M32
        t2 = ((_rotr32(a, 2) ^ _rotr32(a, 13) ^ _rotr32(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) & _M32
        a, b, c, d, e, f, g, hh = (t1 + t2) & _M32, a, b, c, (d + t1) & _M32, e, f, g
    return [(u + v) & _M32 for u, v in zip(h, (a, b, c, d, e, f, g, hh))]


def _sha512_compress(h, block):
    w = [int.from_bytes(block[i:i + 8], "big") for i in range(0, 128, 8)]
    for t in range(16, 80):
        s0 = _rotr64(w[t - 15], 1) ^ _rotr64(w[t - 15], 8) ^ (w[t - 15] >> 7)
        s1 = _rotr64(w[t - 2], 19) ^ _rotr64(w[t - 2], 61) ^ (w[t - 2] >> 6)
        w.append((w[t - 16] + s0 + w[t - 7] + s1) & _M64)
    a, b, c, d, e, f, g, hh = h
    for t in range(80):
        t1 = (hh + (_rotr64(e, 14) ^ _rotr64(e, 18) ^ _rotr64(e, 41)) + ((e & f) ^ (~e & g)) + _SHA512_K[t] + w[t]) & _M64
        t2 = ((_rotr64(a, 28) ^ _rotr64(a, 34) ^ _rotr64(a, 39)) + ((a & b) ^ (a & c) ^ (b & c))) & _M64
        a, b, c, d, e, f, g, hh = (t1 + t2) & _M64, a, b, c, (d + t1) & _M64, e, f, g
    return [(u + v) & _M64 for u, v in zip(h, (a, b, c, d, e, f, g, hh))]


# name: (initial state, compress, block size, word bytes, byte order, digest size, length field bytes)
_ALGORITHMS = {
    "md5": ((0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476), _md5_compress, 64, 4, "little", 16, 8),
    "sha1": ((0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0), _sha1_compress, 64, 4, "big", 20, 8),
    "sha224": (_SHA224_H, _sha256_compress, 64, 4, "big", 28, 8),
    "sha256": (_SHA256_H, _sha256_compress, 64, 4, "big", 32, 8),
    "sha384": (_SHA384_H, _sha512_compress, 128, 8, "big", 48, 16),
    "sha512": (_SHA512_H, _sha512_compress, 128, 8, "big", 64, 16),
}


class HASH:
    """A hash object: update(data) adds bytes, digest() and hexdigest() give
    the digest of everything added so far, copy() a copy."""

    __slots__ = ("_name", "_state")

    def __new__(cls, *args, **kwargs):
        raise TypeError("cannot create '_hashlib.HASH' instances")

    def _read_only(attr):
        def refuse(self, value):
            raise AttributeError("attribute '%s' of '_hashlib.HASH' objects is not writable" % attr)
        return refuse

    name = property(lambda self: self._name, _read_only("name"))
    digest_size = property(lambda self: _ALGORITHMS[self._name][5], _read_only("digest_size"))
    block_size = property(lambda self: _ALGORITHMS[self._name][2], _read_only("block_size"))
    del _read_only

    def update(self, obj, /):
        """Update this hash object's state with the provided string."""
        data = _bytes_of(obj)
        _, compress, bs = _ALGORITHMS[self._name][:3]
        h, buf, count = self._state
        buf += data
        n = len(buf) - len(buf) % bs
        for i in range(0, n, bs):
            h = compress(h, buf[i:i + bs])
        # (the new state is published in one store, after every block: an
        # exception or an interrupt in the loop leaves the old state whole)
        self._state = (h, buf[n:], count + len(data))

    def digest(self):
        """Return the digest value as a bytes object."""
        _, compress, bs, wb, order, size, lb = _ALGORITHMS[self._name]
        h, buf, count = self._state
        bits = (count * 8).to_bytes(lb, order)
        pad = b"\x80" + b"\x00" * ((bs - lb - 1 - len(buf)) % bs)
        tail = buf + pad + bits
        for i in range(0, len(tail), bs):
            h = compress(h, tail[i:i + bs])
        return b"".join(v.to_bytes(wb, order) for v in h)[:size]

    def hexdigest(self):
        """Return the digest value as a string of hexadecimal digits."""
        return self.digest().hex()

    def copy(self):
        """Return a copy of the hash object."""
        return _make(self._name, *self._state)

    def __repr__(self):
        return "<%s _hashlib.HASH object @ %#x>" % (self._name, id(self))


HASH.__module__ = "_hashlib"
_HASH = HASH  # (CPython's hashlib has no public name for it)
del HASH


def _make(name, h, buf, count):
    obj = object.__new__(_HASH)
    obj._name = name
    obj._state = (tuple(h), buf, count)
    return obj


class _Absent:
    # (a default that says it wasn't given: CPython tells data=b"" and
    # string=None given from not given; its repr is CPython's default's)
    __slots__ = ("_r",)

    def __init__(self, r):
        self._r = r

    def __repr__(self):
        return self._r


_NO_DATA = _Absent("b''")
_NO_STRING = _Absent("None")


def _constructor(name):
    def construct(data=_NO_DATA, *, usedforsecurity=True, string=_NO_STRING):
        if string is not _NO_STRING:
            if data is not _NO_DATA:
                raise TypeError("'data' and 'string' are mutually exclusive and support for "
                                "'string' keyword parameter is slated for removal in a future version.")
            data = string
        obj = _make(name, _ALGORITHMS[name][0], b"", 0)
        if data is not _NO_DATA:
            obj.update(data)
        return obj
    construct.__name__ = construct.__qualname__ = name
    construct.__doc__ = "Returns a %s hash object; optionally initialized with a string" % name
    # (a built-in function, as CPython's, which binds to nothing as a class attribute: `_hasher = hashlib.sha1`)
    construct.__name__ = "openssl_" + name
    return _pyjs_types.as_builtin(construct, "_hashlib", "($module, /, data=b'', *, usedforsecurity=True, string=None)")


md5 = _constructor("md5")
sha1 = _constructor("sha1")
sha224 = _constructor("sha224")
sha256 = _constructor("sha256")
sha384 = _constructor("sha384")
sha512 = _constructor("sha512")


# BLAKE2 (RFC 7693): name -> (word bits, rounds, rotations, block bytes, max digest/key bytes, salt/person bytes,
# node_offset bytes, IV)
_SIGMA = (
    (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15),
    (14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3),
    (11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4),
    (7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8),
    (9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13),
    (2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9),
    (12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11),
    (13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10),
    (6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5),
    (10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0),
)
_BLAKE2 = {
    "blake2b": (64, 12, (32, 24, 16, 63), 128, 64, 16, 8, (
        0x6a09e667f3bcc908, 0xbb67ae8584caa73b, 0x3c6ef372fe94f82b, 0xa54ff53a5f1d36f1,
        0x510e527fade682d1, 0x9b05688c2b3e6c1f, 0x1f83d9abfb41bd6b, 0x5be0cd19137e2179)),
    "blake2s": (32, 10, (16, 12, 8, 7), 64, 32, 8, 6, (
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19)),
}


def _blake2_compress(alg, h, block, t, last, last_node):
    w, rounds, (r1, r2, r3, r4), bs, _, _, _, iv = _BLAKE2[alg]
    mask = (1 << w) - 1
    wb = w // 8
    m = [int.from_bytes(block[i:i + wb], "little") for i in range(0, bs, wb)]
    v = list(h) + list(iv)
    v[12] ^= t & mask
    v[13] ^= (t >> w) & mask
    if last:
        v[14] ^= mask
    if last_node:
        v[15] ^= mask

    def g(a, b, c, d, x, y):
        v[a] = (v[a] + v[b] + x) & mask
        z = v[d] ^ v[a]
        v[d] = ((z >> r1) | (z << (w - r1))) & mask
        v[c] = (v[c] + v[d]) & mask
        z = v[b] ^ v[c]
        v[b] = ((z >> r2) | (z << (w - r2))) & mask
        v[a] = (v[a] + v[b] + y) & mask
        z = v[d] ^ v[a]
        v[d] = ((z >> r3) | (z << (w - r3))) & mask
        v[c] = (v[c] + v[d]) & mask
        z = v[b] ^ v[c]
        v[b] = ((z >> r4) | (z << (w - r4))) & mask

    for r in range(rounds):
        s = _SIGMA[r % 10]
        g(0, 4, 8, 12, m[s[0]], m[s[1]])
        g(1, 5, 9, 13, m[s[2]], m[s[3]])
        g(2, 6, 10, 14, m[s[4]], m[s[5]])
        g(3, 7, 11, 15, m[s[6]], m[s[7]])
        g(0, 5, 10, 15, m[s[8]], m[s[9]])
        g(1, 6, 11, 12, m[s[10]], m[s[11]])
        g(2, 7, 8, 13, m[s[12]], m[s[13]])
        g(3, 4, 9, 14, m[s[14]], m[s[15]])
    return tuple(h[i] ^ v[i] ^ v[i + 8] for i in range(8))


def _buffer(value):
    # (a key, salt or person: a buffer's bytes, as the C argument converter's y*)
    try:
        view = memoryview(value)
    except TypeError:
        raise TypeError(f"a bytes-like object is required, not '{type(value).__name__}'") from None
    if not view.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    return view.tobytes()


def _c_int(value):
    # (the C argument converter i: an int by __index__, within a C int)
    value = _index(value)
    if not -2 ** 31 <= value < 2 ** 31:
        raise OverflowError("Python int too large to convert to C int")
    return value


def _c_unsigned(value, bits, ctype):
    # (the C module's unsigned converters: an int by __index__, not negative, within the C type)
    value = _index(value)
    if value < 0:
        raise ValueError("Cannot convert negative int")
    if value >> bits:
        raise OverflowError(f"Python int too large for C {ctype}")
    return value


_BLAKE2_ARGS = ("data", "digest_size", "key", "salt", "person", "fanout", "depth", "leaf_size", "node_offset",
                "node_depth", "inner_size", "last_node", "usedforsecurity", "string")


def _suggestion_distance(a, b):
    # (Levenshtein distance over UTF-8 bytes with CPython's "Did you mean" costs: an insertion, deletion or
    # substitution 2, a change of ASCII case only 1)
    row = list(range(0, 2 * len(b) + 1, 2))
    for i, x in enumerate(a):
        prev, row[0] = row[0], 2 * (i + 1)
        for j, y in enumerate(b):
            cost = 0 if x == y else 1 if x | 32 == y | 32 and 97 <= x | 32 <= 122 else 2
            prev, row[j + 1] = row[j + 1], min(row[j + 1] + 2, row[j] + 2, prev + cost)
    return row[-1]


def _suggestion(name, names):
    # (the closest name within (len(name) + len(candidate) + 3) // 3, the first of the closest, all in UTF-8 bytes,
    # as CPython measures them: 'kéy' is 4 bytes, 4 from 'key'; none past 40 bytes, nor for a name UTF-8 can't encode)
    best, best_distance = None, None
    try:
        name = str.encode(name, "utf-8")
    except UnicodeEncodeError:
        name = b"x" * 41
    if len(name) <= 40:
        for candidate in names:
            limit = (len(name) + len(candidate) + 3) // 3
            if best_distance is not None:
                limit = min(limit, best_distance - 1)
            distance = _suggestion_distance(name, candidate.encode())
            if distance <= limit:
                best, best_distance = candidate, distance
    return f". Did you mean '{best}'?" if best is not None else ""


def _blake2_args(alg, base, args, kwargs, defaults):
    # (the C constructor's argument parsing, as its own messages say it: the type first, then the counts, then a
    # name given twice, then the first unknown name; the values in _BLAKE2_ARGS's order, with their defaults)
    if not args:
        raise TypeError(f"_blake2.{alg}.__new__(): not enough arguments")
    cls, args = args[0], args[1:]
    # (PyType_Check: the object's own type, whatever its __class__ says; the types by their tp_name)
    if not issubclass(type(cls), type):
        raise TypeError(f"_blake2.{alg}.__new__(X): X is not a type object ({_pyjs_types.tp_name(type(cls))})")
    if base not in cls.__mro__:
        name = _pyjs_types.tp_name(cls)
        raise TypeError(f"_blake2.{alg}.__new__({name}): {name} is not a subtype of _blake2.{alg}")
    nargs, total = len(args), len(args) + len(kwargs)
    if total > len(_BLAKE2_ARGS):
        raise TypeError(f"{alg}() takes at most {len(_BLAKE2_ARGS)} {'' if nargs else 'keyword '}arguments "
                        f"({total} given)")
    if nargs > 1:
        raise TypeError(f"{alg}() takes at most 1 positional argument ({nargs} given)")
    if args and "data" in kwargs:
        raise TypeError(f"argument for {alg}() given by name ('data') and position (1)")
    for name in kwargs:
        if name not in _BLAKE2_ARGS:
            raise TypeError(f"{alg}() got an unexpected keyword argument '{str(name)}'"
                            f"{_suggestion(name, _BLAKE2_ARGS)}")
    values = dict(zip(_BLAKE2_ARGS, defaults), **kwargs)
    if args:
        values["data"] = args[0]
    return cls, [values[name] for name in _BLAKE2_ARGS]


def _blake2_type(alg):
    w, _, _, bs, max_size, salt_size, offset_bytes, iv = _BLAKE2[alg]
    title = "Blake2" + alg[-1]
    defaults = (_NO_DATA, max_size, b"", b"", b"", 1, 1, 0, 0, 0, 0, False, True, _NO_STRING)

    class blake2:
        __slots__ = ("_state",)
        SALT_SIZE = salt_size
        PERSON_SIZE = salt_size
        MAX_KEY_SIZE = max_size
        MAX_DIGEST_SIZE = max_size

        def __new__(*args, **kwargs):
            cls, (data, digest_size, key, salt, person, fanout, depth, leaf_size, node_offset, node_depth, inner_size,
                  last_node, usedforsecurity, string) = _blake2_args(alg, blake2, args, kwargs, defaults)
            # (the C module's argument parsing converts every argument first, in order (an int's or a buffer's
            # TypeError, OverflowError or BufferError, a flag's __bool__); its body then checks the values)
            digest_size = _c_int(digest_size)
            key, salt, person = _buffer(key), _buffer(salt), _buffer(person)
            fanout, depth = _c_int(fanout), _c_int(depth)
            leaf_size = _c_unsigned(leaf_size, 64, "unsigned long")
            node_offset = _c_unsigned(node_offset, 64, "unsigned long long")
            node_depth, inner_size = _c_int(node_depth), _c_int(inner_size)
            last_node = bool(last_node)
            bool(usedforsecurity)
            if string is not _NO_STRING:
                if data is not _NO_DATA:
                    raise TypeError("'data' and 'string' are mutually exclusive and support for "
                                    "'string' keyword parameter is slated for removal in a future version.")
                data = string
            if not 1 <= digest_size <= max_size:
                raise ValueError(f"digest_size for {title} must be between 1 and {max_size} bytes, "
                                 f"here it is {digest_size}")
            if len(salt) > salt_size:
                raise ValueError(f"maximum salt length is {salt_size} bytes")
            if len(person) > salt_size:
                raise ValueError(f"maximum person length is {salt_size} bytes")
            if not 0 <= fanout <= 255:
                raise ValueError("fanout must be between 0 and 255")
            if not 1 <= depth <= 255:
                raise ValueError("depth must be between 1 and 255")
            if leaf_size > 0xFFFFFFFF:
                raise OverflowError("leaf_size is too large")
            if node_offset >> (8 * offset_bytes):
                raise OverflowError("node_offset is too large")
            if not 0 <= node_depth <= 255:
                raise ValueError("node_depth must be between 0 and 255")
            if not 0 <= inner_size <= max_size:
                raise ValueError(f"inner_size must be between 0 and is {max_size}")
            if len(key) > max_size:
                raise ValueError(f"maximum key length is {max_size} bytes")
            # (the parameter block, RFC 7693 2.5 and the BLAKE2 paper's tree fields, xored into the IV)
            params = (bytes((digest_size, len(key), fanout, depth)) + leaf_size.to_bytes(4, "little")
                      + node_offset.to_bytes(offset_bytes, "little") + bytes((node_depth, inner_size)))
            params += bytes(bs // 2 - len(params) - 2 * salt_size)
            params += salt.ljust(salt_size, b"\0") + person.ljust(salt_size, b"\0")
            wb = w // 8
            h = tuple(x ^ int.from_bytes(params[i * wb:(i + 1) * wb], "little") for i, x in enumerate(iv))
            self = object.__new__(cls)
            self._state = (h, key.ljust(bs, b"\0") if key else b"", 0, digest_size, last_node)
            if data is not _NO_DATA:
                self.update(data)
            return self

        def _read_only(attr):
            def refuse(self, value):
                raise AttributeError(f"attribute '{attr}' of '_blake2.{alg}' objects is not writable")
            return refuse

        name = property(lambda self: alg, _read_only("name"))
        digest_size = property(lambda self: self._state[3], _read_only("digest_size"))
        block_size = property(lambda self: bs, _read_only("block_size"))
        del _read_only

        def update(self, data, /):
            """Update this hash object's state with the provided bytes-like object."""
            data = _bytes_of(data)
            h, buf, t, size, last_node = self._state
            buf += data
            # (the last block, even a full one, waits for digest(): it is compressed as the final one)
            n = (len(buf) - 1) // bs * bs if buf else 0
            for i in range(0, n, bs):
                t += bs
                h = _blake2_compress(alg, h, buf[i:i + bs], t, False, False)
            self._state = (h, buf[n:], t, size, last_node)

        def digest(self):
            """Return the digest value as a bytes object."""
            h, buf, t, size, last_node = self._state
            h = _blake2_compress(alg, h, buf.ljust(bs, b"\0"), t + len(buf), True, last_node)
            return b"".join(x.to_bytes(w // 8, "little") for x in h)[:size]

        def hexdigest(self):
            """Return the digest value as a string of hexadecimal digits."""
            return self.digest().hex()

        def copy(self):
            """Return a copy of the hash object."""
            other = object.__new__(type(self))
            other._state = self._state
            return other

        # (the C type's state is not picklable, nor copyable by copy's protocol: object's refusals, the type's
        # full name from protocol 2, its name through copyreg below it; the key stays out of any pickle. As object's
        # __reduce_ex__, a subclass's own __reduce__ is used at every protocol)
        def __reduce_ex__(self, protocol):
            if protocol < 2 or type(self).__reduce__ is not blake2.__reduce__:
                return self.__reduce__()
            raise TypeError(f"cannot pickle '_blake2.{alg}' object")

        def __reduce__(self):
            raise TypeError(f"cannot pickle '{alg}' object")

    blake2.__name__ = blake2.__qualname__ = alg
    blake2.__module__ = "_blake2"
    # (the C type is final, and named _blake2.blake2b; its __new__ is a builtin taking (*args, **kwargs), as the C
    # type's tp_new, and inspect.signature finds the C signature in the type's __text_signature__, as CPython's)
    _pyjs_types.final(blake2)
    _pyjs_types.c_name(blake2, "_blake2." + alg)
    blake2.__new__ = _pyjs_types.as_builtin(blake2.__new__, "_blake2", "($type, *args, **kwargs)")
    blake2.__text_signature__ = (f"(data={defaults[0]!r}, *, "
                                 + ", ".join(f"{name}={value!r}" for name, value in zip(_BLAKE2_ARGS[1:], defaults[1:]))
                                 + ")")
    blake2.__doc__ = f"Return a new {title} hash object."
    return blake2


blake2b = _blake2_type("blake2b")
blake2s = _blake2_type("blake2s")


def new(name, *args, **kwargs):
    """new(name, data=b'') - Return a new hashing object using the named algorithm;
    optionally initialized with data (which must be a bytes-like object).
    """
    if not isinstance(name, str):
        raise TypeError("new() argument 'name' must be str, not %s" % type(name).__name__)
    name = str.__str__(name)  # (its own characters, whatever a subclass's methods say)
    # (blake2b and blake2s by their own names only, as CPython's builtin constructors)
    if name in _BLAKE2:
        return globals()[name](*args, **kwargs)
    key = str.lower(name)
    if key not in _ALGORITHMS:
        raise ValueError("unsupported hash type " + name)
    return globals()[key](*args, **kwargs)
