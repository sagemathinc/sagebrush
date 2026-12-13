"""A failed strict text write leaves subsequent direct and logging writes usable."""
import json
import logging
import os
import tempfile


def direct(path, encoding, bad, mode):
    with open(path, "wb") as stream:
        stream.write(b"old\n")
    stream = open(path, mode, encoding=encoding, errors="strict")
    if mode == "r+":
        stream.seek(0, 2)
    stream.write("before\n")
    position = stream.tell()
    error = None
    try:
        stream.write(bad)
    except UnicodeEncodeError as exc:
        error = type(exc).__name__
    unchanged = stream.tell() == position
    stream.write("after\n")
    stream.flush()
    stream.close()
    with open(path, "rb") as saved:
        data = saved.read().hex()
    return encoding, mode, error, unchanged, data


with tempfile.TemporaryDirectory() as folder:
    path = os.path.join(folder, "records.txt")
    for encoding, bad in [("ascii", "é"), ("latin-1", "€"), ("utf-8", "\ud800")]:
        for mode in ["w", "a", "r+"]:
            print(json.dumps(direct(path, encoding, bad, mode)))

    with open(path, "wb") as stream:
        stream.write(b"old\n")
    logging.raiseExceptions = False
    logging.basicConfig(filename=path, encoding="ascii", errors="strict",
                        format="%(message)s", force=True)
    for message in ["before", "é", "after"]:
        logging.warning(message)
    logging.getLogger().handlers[0].flush()
    with open(path, "rb") as saved:
        print(json.dumps(["logging", saved.read().decode("ascii")]))
    logging.shutdown()

    class Text(str):
        def encode(self, *args, **kwargs):
            raise AssertionError("a text write must not call a str subclass override")

    with open(path, "w", encoding="ascii", errors="strict") as stream:
        print(json.dumps(["subclass", stream.write(Text("ok"))]))
    with open(path, "rb") as saved:
        print(json.dumps(["subclass bytes", saved.read().hex()]))

    # The writable/closed checks still precede encoding a bad string.
    for mode in ["r", "w"]:
        stream = open(path, mode, encoding="ascii")
        if mode == "w":
            stream.close()
        try:
            stream.write("é")
        except Exception as exc:
            print(json.dumps(["precedence", mode, type(exc).__name__, str(exc)]))
        stream.close()
