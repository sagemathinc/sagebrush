"""Decimal field indices and sign-aware zero padding, checked against CPython."""
import json
import logging


def record(label, run):
    try:
        result = ["value", run()]
    except Exception as exc:
        result = [type(exc).__name__, str(exc)]
    print(json.dumps([label, result]))


values = {0: "zero", 1: "one", 9007199254740992: "large", 9223372036854775807: "last",
          "٠": "wrong", "१": "wrong", "１": "wrong", "𑁦": "wrong", "x": "text"}
for key in ["0", "٠", "१", "１", "𑁦", "٠1", "9007199254740992", "9223372036854775807",
            "9223372036854775808", "9223372036854775808x", "-1", "x", "0" * 2048 + "1"]:
    template = "{v[" + key + "]}"
    record("key " + key[:30], lambda: template.format(v=values))
for key in ["0", "٠", "१", "１", "𑁦", "9007199254740992", "9223372036854775808"]:
    record("position " + key, lambda: ("{" + key + "}").format("zero", "one"))
record("mixed numbering", lambda: "{} {٠}".format("zero"))
record("overflow before mixed numbering", lambda: "{} {9223372036854775808}".format("zero"))

for value in [0, 1, -1, 1234, -1234, 0.0, 1.25, -1234.5]:
    for spec in ["0=4,", "0=8,", "0=+12,", "0=12_", "0=12_x", "0=12,.1f", "0=12_.2f",
                 "08,", "0>8,", " =8,", "*=8,"]:
        record([value, spec], lambda: format(value, spec))

# The logging brace style reaches exactly the same field lookup and numeric formatter.
r = logging.makeLogRecord({"msg": "x", "v": values})
record("logging decimal", lambda: logging.Formatter("{v[٠]}", style="{").format(r))
r.v = 1234
record("logging padding", lambda: logging.Formatter("{v:0=8,d}", style="{").format(r))
