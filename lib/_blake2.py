"""_blake2b provides BLAKE2b for hashlib
"""
# (CPython 3.14's _blake2 C module (Modules/blake2module.c) by its names: hashlib's blake2b and blake2s, the same
# objects (lib/hashlib.py, whose types already say __module__ "_blake2"), and the module's size constants)

from hashlib import blake2b, blake2s

BLAKE2B_SALT_SIZE = blake2b.SALT_SIZE
BLAKE2B_PERSON_SIZE = blake2b.PERSON_SIZE
BLAKE2B_MAX_KEY_SIZE = blake2b.MAX_KEY_SIZE
BLAKE2B_MAX_DIGEST_SIZE = blake2b.MAX_DIGEST_SIZE

BLAKE2S_SALT_SIZE = blake2s.SALT_SIZE
BLAKE2S_PERSON_SIZE = blake2s.PERSON_SIZE
BLAKE2S_MAX_KEY_SIZE = blake2s.MAX_KEY_SIZE
BLAKE2S_MAX_DIGEST_SIZE = blake2s.MAX_DIGEST_SIZE

# (the C module's threshold for releasing the GIL while hashing; one thread runs here, so it is only the value)
_GIL_MINSIZE = 2048

# (a C module: no __file__, and no __builtins__ in its namespace)
del __file__, __builtins__
