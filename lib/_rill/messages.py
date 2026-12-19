"""message(), as R 4.5.3 gives it (black-box: R's documentation and the oracle's outputs only). A first-use module:
Rill's start doesn't carry it (base._lazy).
- Its arguments are made text as as.character() makes them (a factor's labels, NA as "NA", numbers to 15
  significant digits), every element of every one joined with nothing between, and written to stderr with a final
  newline unless appendLF is FALSE: message("a", 1:3) is "a123". No argument, or NULL, is an empty line.
- The value is NULL, invisible. domain is accepted and has no effect here.
Refused: lists and other values as.character() isn't written for here, and an appendLF that is not TRUE or FALSE.
A message isn't a condition here: suppressMessages() and tryCatch(message =) aren't Rill's yet."""
from . import mem
from .eval import NotSupported
from .strings import CHAR_BYTES, _as_chars, _text_held
from .values import NULL, RVector


@_text_held(controls=("domain", "appendLF"))
def message(sess, call, args):
    lf = True
    pieces = []
    for name, v in args:
        if name == "domain":
            continue
        if name == "appendLF":
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("message(appendLF =) other than TRUE or FALSE")
            lf = v.data[0]
            continue
        pieces.extend("NA" if s is None else s for s in _as_chars(v, "message()"))
    with mem.reserve(1, "character", extra_bytes=CHAR_BYTES * (sum(len(s) for s in pieces) + 1)):
        text = "".join(pieces) + ("\n" if lf else "")
    sess.write_err(text)
    sess.visible = False
    return NULL


ENTRIES = {"message": message}
