"""_io: the module CPython's C io classes live in.  (Sagebrush: io's own
classes, under the name their __module__ gives, "_io" for _io_text's four,
so pickle finds a class by it and __import__(T.__module__) has T, as
CPython's; and a CPython pickle of one, "c_io\\nBufferedReader", loads.)"""

from io import (BytesIO, StringIO, DEFAULT_BUFFER_SIZE, UnsupportedOperation,
                open, text_encoding)
from _io_text import (BufferedReader, BufferedWriter, IncrementalNewlineDecoder,
                      TextIOWrapper)

BlockingIOError = BlockingIOError
