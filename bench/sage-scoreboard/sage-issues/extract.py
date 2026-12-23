"""Classify the cached sagemath/sage bug issues by area and extract self-contained cases.

    python3 extract.py          # writes cases.json (cache) and index.json (here: numbers, areas, verdicts only)

A case is one `sage:` session from an issue body: setup prompts, then ONE final one-line expression whose output the
issue reports. Kept only if it is self-contained and deterministic:
- no files, network, timing, randomness, magics or display (plot/show/view);
- the final prompt is an expression (not an assignment, def, loop or import);
- the issue isn't mostly source code (diffs, several def/class lines outside the prompts).

Clean room: only the user-visible input (the `sage:` lines) and the reported behaviour are used. A reported traceback
is reduced to its exception type: traceback lines quote Sage's source, which is never read or stored. Linked PRs,
comments and diffs are never fetched (see fetch.py).
"""
import ast, builtins, io, json, os, re, sys, tokenize

if sys.version_info < (3, 12):
    # (code_lines relies on the tokenizer's f-string rules, which changed in Python 3.12)
    sys.exit("extract.py needs Python 3.12 or newer")
CACHE = os.environ.get("SAGE_ISSUES_CACHE", os.path.expanduser("~/.cache/sagebrush-sage-issues"))
HERE = os.path.dirname(os.path.abspath(__file__))

AREAS = {  # component label -> area
    "c: coercion": "coercion", "c: categories": "coercion", "c: basic arithmetic": "coercion",
    "c: commutative algebra": "polynomials", "c: algebra": "polynomials",
    "c: linear algebra": "linalg",
    "c: number theory": "numtheory", "c: number fields": "numtheory", "c: padics": "numtheory",
    "c: finite rings": "numtheory", "c: modular forms": "numtheory", "c: cryptography": "numtheory",
    "c: elliptic curves": "ellcurves", "c: algebraic geometry": "ellcurves",
    "c: symbolics": "symbolic", "c: calculus": "symbolic", "c: asymptotic expansions": "symbolic",
    "c: numerical": "symbolic",
    "c: group theory": "groups",
    "c: combinatorics": "combinatorics", "c: graph theory": "combinatorics",
    "c: graphics": "plotting",
}
KEYWORDS = [  # (title regex, area), when no component label decides
    (r"polynomial|ideal|groebner|gröbner|resultant|factor", "polynomials"),
    (r"matri|vector|determinant|eigen|kernel|rank\b", "linalg"),
    (r"elliptic|curve|isogen", "ellcurves"),
    (r"prime|number field|p-adic|padic|modular|mod\(|gcd|lcm|quadratic form|class group", "numtheory"),
    (r"integra|limit|deriv|diff\(|series|simplif|solve|symbolic|expand|sqrt|exp\(|log\(|sin|cos", "symbolic"),
    (r"coerc|parent|convert|conversion", "coercion"),
    (r"group|permutation", "groups"),
    (r"partition|tableau|graph|poset|combinat|word", "combinatorics"),
    (r"plot|graphics|show\(", "plotting"),
]
UNSAFE = re.compile(r"\w*random\w*|\brand(int|range|om)\b|\b(shuffle|sample|choice|choices)\(|current_randstate|"
                    r"\b(load|attach|open|save|loads|dumps|randint|set_random_seed|walltime|cputime|timeit|"
                    r"time\.|sleep|plot|plot3d|show|view|animate|browse|urlopen|requests|os\.|sys\.|subprocess|"
                    r"tmp_filename|tmp_dir|interact|alarm|cython|lazy_import|get_memory_usage|hash|test_executable|"
                    r"cmdline|install_package|installed_packages|is_package_installed|optional_packages|"
                    r"set_verbose|get_verbose|sage_getsource|sage_getfile|edit|search_src|search_def|"
                    # (external programs: not self-contained)
                    r"maxima|mathematica|maple|magma|macaulay2|octave|giac|gp|gap|gap3|version|banner|copying|license|kash|lie|matlab|mupad|qepcad|"
                    r"scilab|singular|polymake|frobby|four_ti_2|latte|qsieve|ecm|maxima_calculus|axiom|fricas)\b|"
                    r"^\s*%|\?\s*$|\bid\(|__import__|\b(exec|eval|compile)\b(?!\s*=[^=])|"
                    r"\blibgap\.eval\b|\bsage_eval\b|\bgetattr\b|__getattribute__|"
                    r"\bpreparse\b|"
                    r"\._")
NOT_EXPR = re.compile(r"^(\w[\w\.]*(\[[^\]]*\])?\s*(,\s*\w+\s*)*=[^=]|def |class |for |while |if |with |try:|import |"
                      r"from |del |print\b|assert |return |@)")
EXC = re.compile(r"^(\w*(?:Error|Exception|Warning)|KeyboardInterrupt|StopIteration)\b")


def area_of(issue):
    for l in issue["labels"]:
        if l in AREAS:
            return AREAS[l]
    t = issue["title"].lower()
    for rx, area in KEYWORDS:
        if re.search(rx, t):
            return area
    return "other"


def mostly_source(body):
    if re.search(r"^(diff --git|@@ -\d|\+\+\+ b/|--- a/)", body, re.M):
        return True
    outside = [l for l in body.splitlines() if not re.match(r"\s*(sage:|\.\.\.\.:)", l)]
    return sum(1 for l in outside if re.match(r"\s*(c?p?def |class )", l)) >= 2


def sessions(body):
    """[steps] per session, each step [prompt, output lines]: a fenced code block, or a run of prompt/output lines
    outside fences.
    Continuation lines (....:) join their prompt. The session's case ends at its LAST prompt that shows output."""
    blocks, cur, fenced = [], [], False
    for line in body.replace("\r\n", "\n").split("\n"):
        if FENCE.match(line) or line.strip() in ("{{{", "}}}"):
            if cur:
                blocks.append(cur)
            cur, fenced = [], not fenced
        elif re.match(r"\s*(In \[\d*\]:|>>>)", line):
            # (an IPython or Python prompt: another session; the sage: block before it ends here)
            if cur:
                blocks.append(cur)
            cur = []
        elif not fenced and not line.strip():
            if cur:
                blocks.append(cur)
            cur = []
        else:
            cur.append(line)
    if cur:
        blocks.append(cur)
    out = []
    for block in blocks:
        steps = []  # [prompt, [output lines]]
        for line in block:
            m = re.match(r"\s*sage:\s?(.*)$", line)
            c = re.match(r"\s*\.\.\.\.:\s?(.*)$", line)
            if m:
                steps.append([m.group(1), []])
            elif c and steps:
                steps[-1][0] += "\n" + c.group(1)
            elif steps:
                steps[-1][1].append(line.rstrip())
        last = max((i for i, (_, o) in enumerate(steps) if any(l.strip() for l in o)), default=None)
        if last is not None:
            out.append(steps[:last + 1])
    return out


def names_in(prompt):
    """The names whose lone appearance as output is the prompt's value, not an exception: the prompt is that bare
    name, or declares it with var() (var('Error') prints Error). A name inside a guard, a call's arguments or a string
    elsewhere doesn't count.
    With calls chained after the declaration the value may still be the name (var('Error').real_part()), or the call
    may raise (var('TypeError').n()): the name counts unless it is one of Python's own exceptions."""
    code = split_code_comment(prompt.strip())[0].strip()
    if re.fullmatch(r"\w+", code):
        return {code}
    try:
        body = ast.parse(code).body
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return set()
    node = body[0].value if len(body) == 1 and isinstance(body[0], (ast.Expr, ast.Assign)) else None
    chained = False
    # (a loop over node types, never a recursive rendering: an expression can be thousands of nodes deep)
    while isinstance(node, ast.Call):
        f = node.func
        if isinstance(f, ast.Name):
            is_var = f.id == "var"
        else:
            is_var = (isinstance(f, ast.Attribute) and f.attr == "var" and isinstance(f.value, ast.Name)
                      and f.value.id == "SR")
        if is_var:
            name = node.args[0].value if node.args and isinstance(node.args[0], ast.Constant) else None
            if not (isinstance(name, str) and re.fullmatch(r"\w+", name)):
                return set()
            builtin = getattr(builtins, name, None)
            raises = isinstance(builtin, type) and issubclass(builtin, BaseException)
            return set() if chained and raises else {name}
        node, chained = (f.value if isinstance(f, ast.Attribute) else None), True
    return set()


def reported_value(rep, prompt=""):
    """The reported output of the final prompt: a traceback becomes '!<Type>' (its lines quote source: dropped). A
    lone word the prompt itself names (var('Error') prints Error) is a value, not an exception."""
    rep = [l for l in rep if l.strip()]
    if not rep:
        return None
    tail = EXC.match(rep[-1].strip())
    if tail and len(rep) == 1 and rep[0].strip() == tail.group(1) and tail.group(1) in names_in(prompt):
        tail = None
    if tail and (len(rep) > 1 or ":" in rep[-1] or rep[-1].strip() == tail.group(1)):
        # (a traceback, whole or snipped: only its exception type is kept; its other lines quote source)
        return "!" + tail.group(1)
    if any(l.lstrip().startswith("Traceback") or l.startswith("-----") for l in rep):
        for l in reversed(rep):
            m = EXC.match(l.strip())
            if m:
                return "!" + m.group(1)
        return None
    if len(rep) > 40 or all(re.fullmatch(r"\s*(\.\.\.|…)\s*", l) for l in rep):
        return None  # (too long, or elided: "...")
    text = "\n".join(rep)
    # (a crash dump, an IPython or tokenizer error, or a local path: not a value a row can compare)
    if re.search(r"^(ERROR:|;;;|\*\*\*)|/home/|/Users/|site-packages|Segmentation fault|Unhandled SIG", text, re.M):
        return None
    return "\n".join(l.rstrip() for l in rep)


def split_code_comment(line):
    """(code, comment) of one line, with the comment found by Python's tokenizer (it knows f-strings, where a "#"
    inside a replacement field is code); split_comment's quote scan when the line can't be tokenized."""
    try:
        for t in tokenize.generate_tokens(io.StringIO(line + "\n").readline):
            if t.type == tokenize.COMMENT:
                # (a multi-line prompt is never split: it keeps every line, and is refused as a final expression)
                if "\n" not in line:
                    return line[:t.start[1]].rstrip(), t.string[1:].strip()
                return line, ""
    except (tokenize.TokenError, SyntaxError):
        return split_comment(line)
    return line, ""


def split_comment(line):
    """(code, comment) of one line: the comment starts at the first # outside a string."""
    quote, i = None, 0
    while i < len(line):
        ch = line[i]
        if quote:
            if ch == "\\":
                i += 1
            elif line.startswith(quote, i):
                i += len(quote) - 1
                quote = None
        elif line[i:i + 3] in ('"""', "\'\'\'"):
            quote = line[i:i + 3]
            i += 2
        elif ch in "\"'":
            quote = ch
        elif ch == "#":
            return line[:i].rstrip(), line[i + 1:].strip()
        i += 1
    return line, ""


def code_lines(prompt):
    """The prompt's lines with comments removed, as Python's tokenizer finds them (it knows f-strings and every
    quoting rule), or None when it can't tokenize them. Strings and all other tokens are kept."""
    lines = prompt.split("\n")
    try:
        for t in tokenize.generate_tokens(io.StringIO(prompt + "\n").readline):
            if t.type == tokenize.ERRORTOKEN and t.string.strip():
                return None  # (e.g. IPython's "obj?" help syntax: not Python)
            if t.type == tokenize.COMMENT:
                row, col = t.start
                lines[row - 1] = lines[row - 1][:col]
    except (tokenize.TokenError, SyntaxError):
        return None
    return lines


# a fence: ``` or ~~~ at any indent (nested list fences are indented), except a Python 3.11+ traceback marker: a
# line of only ~ and ^ with at least one ^ ("    ~~~~^^^^"), which annotates the source line above it
FENCE = re.compile(r"^\s*```|^\s*~~~(?![~^]*\^[~^]*\s*$)")
def unsafe(prompt):
    """Whether a prompt is refused: it can't be tokenized, or its code (comments aside) matches UNSAFE. A line
    whose code holds an f-string, and which holds a "#", is matched whole, comment included."""
    lines = code_lines(prompt)
    if lines is None:
        return True
    toks = list(tokenize.generate_tokens(io.StringIO(prompt + "\n").readline))
    if not pari_ok(toks):
        return True
    fstring_rows = {t.start[0] for t in toks if t.type == tokenize.FSTRING_START}
    raw = prompt.split("\n")
    return any(UNSAFE.search(raw[i] if i + 1 in fstring_rows and "#" in raw[i] else l) for i, l in enumerate(lines))


def pari_ok(toks):
    """Whether every pari(...) call takes exactly one number token (optionally signed) and nothing else (anything else
    may be a string, which PARI evaluates as GP code), and no method is called on pari itself, however it is
    parenthesized or split over lines."""
    code = [t for t in toks if t.type not in (tokenize.NL, tokenize.NEWLINE, tokenize.COMMENT, tokenize.INDENT,
                                              tokenize.DEDENT, tokenize.ENDMARKER)]
    for i, t in enumerate(code):
        if t.type != tokenize.NAME or t.string != "pari":
            continue
        k = i + 1
        while k < len(code) and code[k].string == ")":
            k += 1
        after = [x.string for x in code[k:k + 3]]
        if after[:1] == ["."] and after[2:] == ["("] or k > i + 1 and after[:1] == ["("]:
            return False  # pari.method(, (pari).method(, (pari)(
        if after[:1] == ["("]:
            rest = code[i + 2:]
            if rest and rest[0].type == tokenize.OP and rest[0].string in "+-":
                rest = rest[1:]
            if not (len(rest) >= 2 and rest[0].type == tokenize.NUMBER and rest[1].string == ")"):
                return False
    return True


def raised(output, prompt=""):
    """Whether a step's reported output is an exception (fetch.py reduces a traceback to its type's name). A lone
    word the prompt itself names (var('Error') prints Error) is output, not an exception."""
    lines = [l.strip() for l in output if l.strip()]
    if not lines or not EXC.match(lines[-1]):
        return False
    name = EXC.match(lines[-1]).group(1)
    if lines[-1] == name:
        return not (len(lines) == 1 and name in names_in(prompt))
    return ":" in lines[-1]


def case_of(steps):
    """A row (setup lines, final expression, reported) or None if not self-contained.

    - A setup prompt the issue shows raising is dropped: in the REPL the session went on after it, so it must not
      stop the tested line from running (Codex #6).
    - Setup is canonical: blank and comment-only lines are dropped, as the scoreboard's parser drops them, so a row
      round-trips exactly (Codex #2). Backslash continuations and triple-quoted strings can't round-trip: refused."""
    prompts = [p for p, out in steps[:-1] if not raised(out, p)] + [steps[-1][0]]
    rep = steps[-1][1]
    if not prompts or len(prompts) > 25:
        return None
    final, comment = split_code_comment(prompts[-1].strip())
    if re.search(r"\b(correct|right|expected|works|fine|ok|good)\b", comment, re.I) and not re.search(
            r"\b(incorrect|wrong|not|bug|should)\b", comment, re.I):
        return None
    if "\n" in final or not final or NOT_EXPR.match(final) or final.endswith(";") or final.endswith(":"):
        return None
    if any(unsafe(p) for p in prompts):
        return None
    if any(l.rstrip().endswith("\\") or '"""' in l or "'''" in l for p in prompts for l in p.split("\n")):
        return None
    setup = []
    for p in prompts[:-1]:
        setup += [l for l in p.split("\n") if l.strip() and not l.lstrip().startswith("#")]
    if any(l[:1].isspace() for l in setup) and not all(
            re.match(r"(def |for |while |if |class |with |try)", p.strip()) or "\n" not in p for p in prompts[:-1]):
        return None
    value = reported_value(rep, steps[-1][0])
    if value is None:
        return None
    return {"setup": setup, "final": final, "reported": value}


def main():
    idir = os.path.join(CACHE, "issues")
    cases, index = [], []
    for name in sorted(os.listdir(idir), key=lambda n: int(n[:-5])):
        iss = json.load(open(os.path.join(idir, name)))
        area = area_of(iss)
        entry = {"number": iss["number"], "area": area, "updatedAt": iss["updatedAt"], "cases": 0}
        if mostly_source(iss["body"]):
            entry["skipped"] = "mostly source"
        else:
            k = 0
            for steps in sessions(iss["body"]):
                c = case_of(steps)
                if c:
                    k += 1
                    cases.append(dict(c, number=iss["number"], area=area, id="i%d_%d" % (iss["number"], k)))
            entry["cases"] = k
        index.append(entry)
    json.dump(cases, open(os.path.join(CACHE, "cases.json"), "w"), indent=0)
    json.dump(index, open(os.path.join(HERE, "index.json"), "w"), indent=0)
    by = {}
    for c in cases:
        by[c["area"]] = by.get(c["area"], 0) + 1
    print("%d issues, %d with cases, %d cases: %s" % (len(index), sum(1 for e in index if e["cases"]), len(cases),
                                                      ", ".join("%s %d" % kv for kv in sorted(by.items()))))


if __name__ == "__main__":
    main()
