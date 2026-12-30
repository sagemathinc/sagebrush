"""MATLAB in a LaTeX document (the LaTeX build's runs: web/latex): the lines of what is refused there, the start of a
run, and the text of an inline \\matlab{expr}.  lib/_matlab.py fetches this file when a run begins."""

import _matlab as _m

# the writers' lines in a LaTeX run (the agreed texts; each writer pinned working in a .m program and in a notebook
# cell, test/matlab-latex.test.ts)
_LATEX_WRITERS = {
    "save": "save writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.",
    "mkdir": "mkdir makes a folder, and code in a LaTeX document can't change files or folders. It works in a .m file or a notebook.",
    "rmdir": "rmdir removes a folder, and code in a LaTeX document can't change files or folders. It works in a .m file or a notebook.",
    "delete": "delete removes a file, and code in a LaTeX document can't change files or folders. It works in a .m file or a notebook.",
    "writematrix": "writematrix writes a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.",
    # (diary keeps no log in Sagebrush, in any run: its line says what it does in MATLAB, and promises nothing more)
    "diary": "diary keeps a log file in MATLAB, and code in a LaTeX document can't write files.",
    # (print, saveas and exportgraphics write a figure to a file: the line names the one called)
    "print": "print writes a figure to a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.",
    "saveas": "saveas writes a figure to a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.",
    "exportgraphics": "exportgraphics writes a figure to a file, and code in a LaTeX document can't write files. It works in a .m file or a notebook.",
    "cd": "cd changes the current folder, and code in a LaTeX document always runs in the document's folder: use paths "
          "relative to it.",
}
_LATEX_FOPEN = ("fopen with '%s' opens a file for writing, and code in a LaTeX document can't write files. fopen with "
                "'r' still reads.")
_LATEX_INLINE = {
    "cell": "\\matlab{…} can't show a cell array: it shows a number, a logical value or text.",
    "struct": "\\matlab{…} can't show a struct: it shows a number, a logical value or text.",
    "object": "\\matlab{…} can't show an object: it shows a number, a logical value or text.",
    "char": "\\matlab{…} can't show a char matrix with more than one row: it shows one line of text.",
    "empty": "\\matlab{…} can't show an empty value: it shows a number, a logical value or text.",
    "array": "\\matlab{…} can't show an array of more than one element: it shows a number, a logical value or text.",
}


def latex_run():
    """A LaTeX build's MATLAB run begins: a new session's state (as fresh_session(), and no open files, timers,
    figures or cached paths), the session's errors kept for cell_error() (host_shows_errors()), and the LaTeX switch
    on: the writers (save, writematrix, fopen in any mode but reading, mkdir, rmdir, delete, diary, cd, and print,
    saveas and exportgraphics) refused with their lines, an item's
    error framed with its name and line (report_cell), and each figure an item would show replaced by
    LATEX_FIGURE."""
    _m.fresh_session()
    _m._rng_seed[0] = 0.0
    _m._warn_modes.update({"backtrace": "on", "verbose": "off"})
    for f in list(_m._files.values()):
        try:
            f.fh.close()
        except Exception:
            pass
    _m._files.clear()
    _m._next_fid[0] = 3
    _m._tic[0] = None
    _m._path_cache.clear()
    mod = _m._sys.modules.get("_matlab_plot")
    if mod is not None:
        mod._state["figs"] = []
        mod._state["fig"] = None
    _m._latex[0] = True
    _m.host_shows_errors()


def latex_inline(ns):
    """The text of an inline \\matlab{expr}, evaluated into LATEX_INLINE_VAR in the item's namespace ns: the variable
    is removed (later items and `who` never see it), and its value given as disp shows it, without disp's padding: a
    number, a logical value or text (\'\' is empty text).  Anything else raises ValueError with its line."""
    if _m.LATEX_INLINE_VAR not in ns:
        raise ValueError("no inline value")
    v = ns.pop(_m.LATEX_INLINE_VAR)
    c = _m.class_(v)
    if c in ("cell", "struct"):
        raise ValueError(_LATEX_INLINE[c])
    if c not in ("double", "single", "logical", "char", "string") and not c.startswith(("int", "uint")):
        raise ValueError(_LATEX_INLINE["object"])
    if c == "char":
        if v.a.size == 0:
            return ""
        rows = v.rows()
        if len(rows) > 1:
            raise ValueError(_LATEX_INLINE["char"])
        return rows[0]
    if _m._numel(v) == 0:
        raise ValueError(_LATEX_INLINE["empty"])
    if _m._numel(v) > 1:
        raise ValueError(_LATEX_INLINE["array"])
    return _m._strip_links(_m._disp_text(v)).strip()


def latex_statement_message(src):
    """The line for a statement given inline (\\matlab{x = 3}), which fails to translate as an expression: naming
    the statement and its variable when it assigns one variable."""
    import re
    m = re.match(r"^\s*([A-Za-z]\w*)\s*=(?!=)\s*(.+?)\s*;?\s*$", src)
    if m:
        stmt = "%s = %s" % (m.group(1), m.group(2))
        return ("\\matlab{…} shows the value of an expression, not a statement: put %s in a block before it, and "
                "write \\matlab{%s}." % (stmt, m.group(1)))
    return "\\matlab{…} shows the value of an expression, not a statement: put the statement in a block before it."
