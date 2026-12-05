"""Record Unicode 16.0.0 properties and normalization mappings from CPython."""
import json
import unicodedata as u

if u.unidata_version != "16.0.0":
    raise SystemExit("requires Unicode 16.0.0")


def packed(name, records):
    print(f"export const {name} =")
    line = ""
    for record in records:
        if len(line) + len(record) >= 110:
            print(f"  {json.dumps(line)} +")
            line = ""
        line += record + ";"
    print(f"  {json.dumps(line)};")


def ranges(property_of):
    prev = None
    for cp in range(0x110000):
        value = property_of(chr(cp))
        if value != prev:
            yield f"{cp:x}:{value}"
            prev = value


def hex_points(s):
    return ",".join(f"{ord(c):x}" for c in s)


print("""// Unicode 16.0.0 data from the public CPython unicodedata API.
// Regenerate: python3.14 scripts/gen-unicodedata.py""")
packed("CATEGORY", ranges(u.category))
packed("EAST_ASIAN_WIDTH", ranges(u.east_asian_width))
packed("COMBINING", (f"{cp:x}:{u.combining(chr(cp)):x}"
                      for cp in range(0x110000) if u.combining(chr(cp))))
nfd, nfkd, compose = [], [], []
for cp in range(0x110000):
    if 0xac00 <= cp < 0xd7a4:
        continue  # Hangul syllables use algorithmic decomposition and composition.
    ch = chr(cp)
    canonical, compatible = u.normalize("NFD", ch), u.normalize("NFKD", ch)
    if canonical != ch:
        nfd.append(f"{cp:x}:{hex_points(canonical)}")
    if compatible != canonical:
        nfkd.append(f"{cp:x}:{hex_points(compatible)}")
    direct = u.decomposition(ch)
    if direct and not direct.startswith("<"):
        points = [int(x, 16) for x in direct.split()]
        if len(points) == 2 and u.normalize("NFC", "".join(map(chr, points))) == ch:
            compose.append(f"{points[0]:x},{points[1]:x}:{cp:x}")
packed("NFD", nfd)
packed("NFKD", nfkd)
packed("COMPOSE", compose)
