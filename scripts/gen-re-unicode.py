"""Generate the pinned character sets used by re.ts from CPython 3.14."""
from collections import defaultdict
import ctypes
from itertools import groupby
import json
import re
import sys
import unicodedata

assert sys.version_info[:2] == (3, 14) and unicodedata.unidata_version == "16.0.0"


def ranges(predicate):
    points = (i for i in range(sys.maxunicode + 1) if predicate(chr(i)))
    result = []
    for _, group in groupby(enumerate(points), lambda pair: pair[1] - pair[0]):
        run = [point for _, point in group]
        first, last = (rf"\u{{{point:x}}}" for point in (run[0], run[-1]))
        result.append(first if first == last else f"{first}-{last}")
    return "".join(result)


def cases():
    candidates = defaultdict(list)
    for point in range(sys.maxunicode + 1):
        ch = chr(point)
        if ch.lower() != ch or ch.upper() != ch or ch.casefold() != ch:
            key = "i" if ch in "İı" else ch.casefold()
            candidates[key].append(ch)

    groups = set()
    for chars in candidates.values():
        for ch in chars:
            matches = "".join(other for other in chars if re.fullmatch(re.escape(ch), other, re.I))
            if len(matches) > 1:
                groups.add(matches)
    return "|".join(sorted(groups))


def name_aliases():
    # CPython's Unicode name C API (pycore_ucnhash.h) exposes aliases as
    # consecutive private-use indices. Resolve each alias with lookup().
    pointer = ctypes.pythonapi.PyCapsule_GetPointer
    pointer.argtypes = (ctypes.py_object, ctypes.c_char_p)
    pointer.restype = ctypes.c_void_p
    api = pointer(unicodedata._ucnhash_CAPI, b"unicodedata._ucnhash_CAPI")
    address = ctypes.cast(api, ctypes.POINTER(ctypes.c_void_p))[0]
    getname = ctypes.PYFUNCTYPE(ctypes.c_int, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_int, ctypes.c_int)(address)
    buffer = ctypes.create_string_buffer(512)
    aliases = []
    point = 0xF0000
    while getname(point, buffer, len(buffer), 1):
        name = buffer.value.decode("ascii")
        aliases.append(f"{name};{ord(unicodedata.lookup(name)):x}")
        point += 1
    return "|".join(aliases)


def algorithmic_names():
    # Validate algorithmic names by lookup, including Tangut names that
    # CPython's name() does not return.
    prefixes = {"TANGUT IDEOGRAPH-"}
    for point in range(sys.maxunicode + 1):
        name = unicodedata.name(chr(point), "")
        if name.endswith(f"-{point:04X}"):
            prefixes.add(name[:name.rindex("-") + 1])

    def exists(ch, prefix):
        try:
            return unicodedata.lookup(f"{prefix}{ord(ch):04X}") == ch
        except KeyError:
            return False

    return {prefix: ranges(lambda ch: exists(ch, prefix)) for prefix in sorted(prefixes)}


print("// CPython 3.14 regular expression character sets (Unicode 16.0.0).")
print("// Regenerate with python3.14 scripts/gen-re-unicode.py.")
for name, data in [
    ("WORD", ranges(lambda ch: ch.isalnum() or ch == "_")),
    ("DIGIT", ranges(str.isdecimal)),
    ("NAME_START", ranges(str.isidentifier)),
    ("NAME_CONTINUE", ranges(lambda ch: ("x" + ch).isidentifier() and not ch.isidentifier())),
    ("NAME_ALIASES", name_aliases()),
    ("ALGORITHMIC_NAMES", algorithmic_names()),
    ("CASE_GROUPS", cases()),
]:
    print(f"export const {name} = {json.dumps(data, ensure_ascii=True)};")
