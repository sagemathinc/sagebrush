# read_csv's tokenizer, as pandas 3.1.0's tokenizer.c makes records (review
# B89): doubled quotes at a line end, line ends inside quoted fields across
# reads, a lone \r as a line end (a sep after it), rows past nrows and skipped
# rows never tokenized, sep the quote character, and the line its errors name.
import io
import pandas as pd
from _cases import case


class Reads(object):
    """A file object whose read() returns at most k characters."""

    def __init__(self, text, k):
        self.text = text
        self.pos = 0
        self.k = k

    def read(self, n=-1):
        out = self.text[self.pos:self.pos + self.k]
        self.pos += len(out)
        return out


def frame(df):
    return (df.shape, [str(t) for t in df.dtypes], list(df.columns),
            [df.iloc[:, j].tolist() for j in range(df.shape[1])], df.index.tolist())


def rc(text, **kw):
    return frame(pd.read_csv(io.StringIO(text), **kw))


def rk(text, k, **kw):
    return frame(pd.read_csv(Reads(text, k), **kw))


# 1. a doubled quote ending a line inside a quoted field: the field goes on
case("dq.line-end", lambda: rc('a\n"x""\ny"\n'))
case("dq.three-quotes", lambda: rc('a\n"""\n'))
case("dq.four-quotes", lambda: rc('a\n""""\n'))
case("dq.six-quotes", lambda: rc('a\n""""""\n'))
case("dq.closed-after-pair", lambda: rc('a\n"x"""\n'))
case("dq.closed-after-pair-then-line", lambda: rc('a\n"x"""\ny"\n'))
case("dq.inner-pair", lambda: rc('a\n"x""y"\n'))
case("dq.wrapped", lambda: rc('a\n"""x"""\n'))
case("dq.text-after-close", lambda: rc('a\n"x"y"\n'))
case("dq.pair-space-line-end", lambda: rc('a\n"x"" \ny"\n'))
case("dq.crlf", lambda: rc('a\n"x""\r\ny"\r\n'))
case("dq.cr", lambda: rc('a\n"x""\ry"\r'))
case("dq.first-field", lambda: rc('a,b\n"x""\ny",1\n'))
case("dq.last-field", lambda: rc('a,b\n1,"x""\ny"\n'))
for k in (1, 2, 3):
    case("dq.reads-%d" % k, lambda: rk('a\n"x""\ny"\n', k))

# 2. line ends inside a quoted field, whatever the reads
for k in (1, 2, 3, 7):
    case("qle.lf-cr-reads-%d" % k, lambda: rk('a\n"\n\r"\n', k))
    case("qle.cr-crlf-reads-%d" % k, lambda: rk('a\n"\r\r\n"\n', k))
    case("qle.crlf-cr-reads-%d" % k, lambda: rk('a\n"\r\n\r"\n', k))
case("qle.lf-cr", lambda: rc('a\n"\n\r"\n'))
case("qle.crlf-file", lambda: rc('a\r\n"x\r\ny"\r\n1\r\n'))
case("qle.cr-file", lambda: rc('a\r"x\ry"\r1\r'))
for k in (1, 2):
    case("qle.crlf-lines-reads-%d" % k, lambda: rk('a\r\n1\r\n2\r\n', k))
    case("qle.cr-lines-reads-%d" % k, lambda: rk('a\r1\r2\r', k))
# (a quoted field across the 64 KiB a read takes here, a \r on either side of it)
for pad in (65533, 65534, 65535, 65536):
    case("qle.block-%d" % pad, lambda: (lambda df: (df.shape, df["a"].tolist()[-2:]))(
        pd.read_csv(io.StringIO("a\n" + "0\n" * ((pad - 2) // 2) + "x" * (pad % 2) + '\n"\r\n\r"\n'))))

# 4. a lone \r ends a line; a sep after it is eaten after a blank line, and
# begins the next record (at a field, unskippable) after a record
case("cr.blank-then-sep", lambda: rc('a,b\n\r,1\n'))
case("cr.record-then-sep", lambda: rc('a,b\r,1\n'))
case("cr.record-then-sep-later", lambda: rc('a,b\n1,2\r,3\n'))
case("cr.record-then-sep-too-wide", lambda: rc('a\n1\r,\n2\n'))
case("cr.two-blanks-then-sep", lambda: rc('a,b\n1,2\r\r,3\n'))
case("cr.cr-crlf", lambda: rc('a\n1\r\r\n2\n'))
case("cr.blank-sep-blank", lambda: rc('a,b\n\r,\n1,2\n'))
case("cr.whitespace-line-then-sep", lambda: rc('a\n \r,1\n'))
case("cr.quoted-then-sep", lambda: rc('a\n"x"\r,\n'))
case("cr.skip-blank-then-sep", lambda: rc('a,b\n\r,1\n', skiprows=[1]))
case("cr.skip-after-sep", lambda: rc('a,b\n\r,1\n2,3\n', skiprows=[2]))
case("cr.unskippable", lambda: rc('a,b\n1,2\r,3\n', skiprows=[2]))
case("cr.skip-record-before-sep", lambda: rc('a,b\n1,2\r,3\n', skiprows=[1]))
case("cr.skip-line-starting-cr", lambda: rc('a\n\r1\n2\n', skiprows=[1]))
case("cr.skip-line-starting-crlf", lambda: rc('a\n\r\n1\n2\n', skiprows=[1]))
for k in (1, 2, 3):
    case("cr.blank-then-sep-reads-%d" % k, lambda: rk('a,b\n\r,1\n', k))
case("cr.blank-then-sep-crlf-reads-1", lambda: rk('a,b\r\n\r,1\r\n', 1))

# blanks leading a line: tokenizer.c backs up to the line's start, not past
# the read it is in (its reads are of 256 KiB)
for k in (1, 2, 7):
    case("ws.leading-reads-%d" % k, lambda: rk('a\n  1\n', k))
case("ws.tab-reads-1", lambda: rk('a\n\t1\n', 1))


def lines(n):
    # (n characters of short lines)
    return "x\n" * (n // 2) if n % 2 == 0 else "xx\n" + "x\n" * ((n - 3) // 2)


for off in (0, 1, 2, 3):
    case("ws.read-start-%d" % off, lambda: (lambda df: (df.shape, df["a"].tolist()[-2:]))(
        pd.read_csv(io.StringIO("a\n" + lines(262144 - off - 2) + "   1\n2\n"))))

# 21. rows past nrows, and skipped rows, are never tokenized
case("lazy.nrows", lambda: rc('a\n1\n"\n', nrows=1))
case("lazy.nrows-after-blank", lambda: rc('a\n1\n\n"\n', nrows=1))
case("lazy.nrows-two", lambda: rc('a\n1\n"\n', nrows=2))
case("lazy.nrows-zero", lambda: rc('a\n1\n"\n', nrows=0))
case("lazy.nrows-zero-next-row", lambda: rc('a\n"\n', nrows=0))
case("lazy.nrows-one-next-row", lambda: rc('a\n"\n', nrows=1))
case("lazy.nrows-zero-no-header", lambda: rc('"\n', header=None, nrows=0))
case("lazy.nrows-zero-names", lambda: rc('a\n"\n', names=["x"], nrows=0))
case("lazy.nrows-before-wide", lambda: rc('a\n1\n2,3\n', nrows=1))
case("lazy.skipped", lambda: rc('a\n"\n', skiprows=[1]))
case("lazy.skipped-later", lambda: rc('a\n1\n"\n', skiprows=[2]))
case("lazy.skipped-quote-spans", lambda: rc('a\n1\n"x\n', skiprows=[2], nrows=5))
case("lazy.skipped-quoted-record", lambda: rc('a\n1\n"x\ny"\n', skiprows=[2]))
case("lazy.skip-counts-records", lambda: rc('a\n"x\ny"\n1\n', skiprows=[2]))
case("lazy.skip-n-counts-records", lambda: rc('a\n"x\ny"\n1\n2\n', skiprows=2))

# 29. sep the quote character (a quote at a field's start opens a quoted field)
case("same.sep-quote", lambda: rc('a"b\n1"2\n', sep='"'))
case("same.sep-quote-quoted", lambda: rc('a"b\n"1"2"\n', sep='"'))
case("same.sep-quote-pair", lambda: rc('a"b\n1""2\n', sep='"'))
case("same.sep-quote-open", lambda: rc('a"b\n"1"""2\n', sep='"'))
case("same.sep-quote-trailing", lambda: rc('a"b\n1"\n', sep='"'))
case("same.sep-quote-cr", lambda: rc('a"b\r1"2\r"x\ry"\r', sep='"'))
case("same.quotechar-comma", lambda: rc("a\n1\n", quotechar=","))
case("same.sep-del", lambda: rc("a\x7fb\n1\x7f2\n", sep="\x7f"))

# 33. the line errors name counts records (and blank and skipped lines), not
# the line ends inside quoted fields
case("line.after-quoted", lambda: rc('a\n"x\ny"\n1,2\n'))
case("line.after-two-quoted", lambda: rc('a\n"x\ny"\n\n"z\nw"\n1,2\n'))
case("line.after-blank-and-quoted", lambda: rc('a\n\n"x\ny"\n1,2\n'))
case("line.crlf", lambda: rc('a\n"x\r\ny"\r\n1,2\r\n'))
case("line.cr", lambda: rc('a\n"x\ry"\r1,2\r'))
case("line.eof-row", lambda: rc('a\n"x\ny"\n"\n'))
case("line.eof-row-after-blank", lambda: rc('a\n\n"\n'))
case("line.eof-row-unclosed", lambda: rc('a\n"x\n'))

# a skipped line has no blank-line rule, and its first character (sep too) is in a field, so a quote after it opens
# nothing: its line end ends a line, and a BOM starting a read after it is kept; with sep the quote character, a field's
# start checks the quote first
for k in (1, 2):
    case("skip.blank-quote-bom-reads-%d" % k, lambda: rk(' "a\r﻿x\nb\n', k, skiprows=[0], dtype="str"))
    case("skip.blank-quote-bom-implicit-reads-%d" % k, lambda: rk(' "a\r﻿\n1,2\n', k, skiprows=[0], dtype="str"))
case("skip.sep-quote", lambda: rc(',", ,"\n,"a ,\n\nb\na1', skiprows=[0]))
case("skip.sep-quote-reads-1", lambda: rk(',", ,"\n,"a ,\n\nb\na1', 1, skiprows=[0]))
case("skip.sep-quote-open", lambda: rc('.5,\n,",",\n,1.5\n', skiprows=2))
case("skip.sep-quote-bom-reads-3", lambda: rk(',"﻿,\n,x11\na\r﻿ \ta', 3, skiprows=1))
case("same.bom-reads-1", lambda: rk(',\n,﻿x\n', 1, sep=",", quotechar=",", dtype="str"))
case("same.bom-skipped-reads-1", lambda: rk('\t,\n﻿b,b,"\n', 1, skiprows=[1], sep=",", quotechar=","))
