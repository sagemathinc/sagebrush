# MATLAB

*October 13, 2026.* Sagebrush runs MATLAB programs: `sagebrush --matlab
file.m`. A customer whose journals publish code with papers asked for
MATLAB language support. As with Magma (src/magma.ts),
the MATLAB source is translated to Python, which the usual pipeline compiles
and runs on a runtime library with MATLAB's semantics:

- **src/matlab.ts** parses MATLAB into a syntax tree and emits Python.
- **lib/_matlab.py** holds MATLAB's values, operators, indexing, display and
  built-in functions, over Sagebrush's numpy.
- **lib/_matlab_files.py** loads the files on the search path: function
  files and scripts (`name.m`, `+ns/name.m` for `ns.name`), found in the
  current folder, then the folders `addpath` added, then the program's
  folder. It holds the search path's built-ins (addpath, rmpath, genpath,
  path, import, which, run) and Octave's `pkg`, which loads nothing and
  says so. It is loaded lazily (stubs in lib/_matlab.py import it).
- More built-ins, registered in the same table:
  - **lib/_matlab_numeric.py**: special matrices, matrix functions,
    polynomials and interpolation, numgrid and delsq (numgrid's 'S' and
    'L' only: the other regions are described only in words, which do not
    fix their shapes on the grid, so they are refused);
  - **lib/_matlab_numeric_more.py**: rref, nextpow2, cumtrapz, unwrap, deg2rad,
    rad2deg, cart2pol and pol2cart, loaded lazily (stubs in lib/_matlab.py import it
    on the first call, so it is in the matlab-more chunk, not MATLAB mode's start);
  - **lib/_matlab_matfun.py**: sqrtm, logm and funm's work and expm's triangular
    case (the complex Schur form, the Bjorck-Hammarling square root, inverse scaling
    and squaring, Schur-Parlett), imported inside those built-ins' bodies on the first
    call, so it is in its own lazy chunk, matlab-matfun, not MATLAB mode's start;
  - **lib/_matlab_data.py** (lazy, its own chunk matlab-data: stubs in lib/_matlab.py
    import it on the first call): data analysis and signals (filter, conv2,
    xcorr, gradient, del2, detrend, cov, corrcoef, prctile, quantile and the
    moving statistics). The moving statistics' `'Endpoints'` value or
    `'fill'` supplies the nonexisting elements, which take part in each
    window's statistic, count and variance, as movmean's page says (with
    `'omitnan'`, filled NaNs are left out). For a vector and no `dim`,
    quantile and prctile return `p`'s orientation ("the same length as
    p"; only generated code follows the data's);
  - **lib/_matlab_ode.py** (lazy, its own chunk matlab-ode: stubs in lib/_matlab.py
    import it on the first call): odeset, odeget, ode45, ode23 and deval:
    the options, outputs, events' shapes and plots around the integration,
    which is **lib/_matlab_rk.py**'s, written from public sources: the two
    pairs of Shampine and Reichelt's "The MATLAB ODE Suite" (1997) with
    the coefficients, starting step and step factors of SciPy's rk.py and
    common.py (BSD, see NOTICE.md), and odeset's documented error test. The
    number and places of the steps are Sagebrush's, so a solution without
    requested times can have another number of rows than MATLAB's, while
    the values agree to the tolerances. Our own rules: ode45's
    interpolant is the fourth-order one with the least mean square
    fifth-order terms; the smallest step is the one at which the stages'
    times are still distinct numbers; less than two steps before the end,
    two equal ones are taken; an event is a change of sign in a step or
    arrival at 0 at its end, found to two spacings of t (a value of 0 at
    the start is none), and one that ends the integration is the last row of
    t and y only where tspan has two times; MinStep ends the integration
    where the tolerances ask for a shorter step, and must be less than
    MaxStep; a plot comes after (not during) the integration when there is
    no output. Mass and the DAE options are refused, and so are an
    AbsTol or RelTol that isn't positive, an AbsTol vector with NormControl and a
    NaN from an event function;
  - **lib/_matlab_funfun.py** (lazy, its own chunk matlab-funfun: stubs in lib/_matlab.py
    import it on the first call; the methods of quadrature, lib/_matlab_quadrature.py,
    of lsqnonneg, lib/_matlab_nnls.py, and of fzero, fminbnd and fminsearch,
    lib/_matlab_minimize.py, are the chunks matlab-quadrature, matlab-nnls and
    matlab-minimize, which only the functions that need them fetch): function functions: the optimization options
    (optimset, optimget, from their documentation pages: the eight
    documented options, each solver's documented defaults, a default that
    depends on the problem left empty for the solver to apply; and
    Algorithm, GradObj, Jacobian and TolCon, which fsolve, fminunc,
    lsqcurvefit and linprog read, a field only when they are set) and the
    solvers. fzero, fminbnd and fminsearch are the glue around
    **lib/_matlab_minimize.py**, written from public sources: Brent's
    procedures zero and localmin (Algorithms for Minimization Without
    Derivatives, 1973, chapters 4 and 5) and the Nelder-Mead method of
    Lagarias, Reeds, Wright and Wright (1998), in the steps of the
    documentation's "fminsearch Algorithm"; lsqnonneg is
    **lib/_matlab_nnls.py**'s, Lawson and Hanson's active-set method (1974)
    as a later paper restates it; quad, integral and quadgk are the glue
    around **lib/_matlab_quadrature.py**, written from public sources: quad's
    comparison of two Simpson values is from Gander and Gautschi (2000),
    integral's and quadgk's vectorized adaptive Gauss-Kronrod rule from
    Shampine (2008), with the (7, 15) pair computed from its definition;
    integral2, integral3 and quad2d have the kernels of
    lib/_packs/quadrature_quadgk.py, and iterate it where those can't be loaded;
  - **lib/_matlab_linalg.py** and **lib/_matlab_poly.py** (lazy, in the chunk
    matlab-numeric): the matrix factorizations, and the polynomial, interpolation
    and counting functions
  - **lib/_matlab_validate.py** (lazy, in the chunk matlab-more): the validation
    functions, mustBeNumeric to mustBeFolder
  - **lib/_matlab_eigs.py** (lazy, its own chunk matlab-eigs: a stub in lib/_matlab.py
    imports it on the first call): eigs, a direct (thick) Ritz-vector
    restarted Arnoldi method, the Lanczos form for a Hermitian operator,
    with the interface of its documentation page. The Arnoldi extension and
    the Ritz estimate follow Lehoucq and Sorensen (Rice CAAM TR94-13,
    sections 2-3); the restart is Sagebrush's own, which retains, under the
    stated hypotheses, the wanted range their exact-shift restart retains
    (no locking or deflation is claimed). Also Sagebrush's own: the
    convergence test (each wanted Ritz estimate, and its actual residual,
    at most Tolerance times max(|theta|, eps ||H||), or at rounding level),
    the start vector from a fixed stream of its own, a dense solution when
    the subspace would be the whole space (Cholesky-reduced for a symmetric
    A with a symmetric positive definite B), single precision computed in
    double, the order for a numeric sigma (nearest first), which the page
    leaves open, IsSymmetricDefinite required for a sparse B of more than
    2000 rows, and the messages;
  - **lib/_matlab_sets.py**, **lib/_matlab_random.py** (lazy, in the chunk matlab-arrays) and **lib/_matlab_str2num.py**
    (lazy, in matlab-text): the set functions, the random numbers and str2num
  - **lib/_matlab_more.py** (lazy, in the chunk matlab-text): split, join and replace, dec2bin, dec2hex, bin2dec
    and hex2dec, sub2ind and ind2sub, and mat2cell, from their
    documentation pages. Negative numbers in dec2bin and dec2hex are two's
    complement in the narrowest of 8, 16, 32 and 64 bits holding every
    element, as Octave does; the pages show 8 bits for -1 and -16. What
    the pages leave open is refused (Not yet);
  - lib/_matlab_sparse.py, lib/_matlab_mat.py and lib/_matlab_plot.py
    (below).

**Where new built-ins go (ruling, December 15, 2026).** MATLAB mode's start
(the matlab chunk, `engine/lib/matlab.pre`) holds only what starting needs.
A new family of MATLAB functions goes in its own lib module, which no start
module imports at module level: its built-ins import it on the first call.
The module gets its own lazy group in web/lib-chunks.mts (`matlab-<family>`,
as matlab-lu and matlab-matfun are), with rows in web/test-lib-chunks.mjs
(its files and only they, sources only, fetched by no start) and a test that
its built-ins import it on first use (as test/matlab-matfun-lazy.test.ts
does). Then using one family doesn't fetch the others, and growing one
doesn't spend matlab-more's or the start's size budget. Nothing new goes in
the start set, `_matlab.py` or matlab-more's existing modules unless starting
needs it.

## The translator

**Lexing.** MATLAB's syntax depends on context, and the lexer handles these
cases:

- A quote is a transpose right after a value (`a'`, `x(1)'`). Otherwise it
  starts a character vector. Inside brackets, a quote after a space starts
  one (`[a 'b']`).
- Inside `[ ]` and `{ }`, whitespace separates elements. `[1 -2]` is two
  elements and `[1 - 2]` is one, as are `[a' b']` and `[f (1)]` versus
  `[f(1)]`. A newline there separates rows.
- `...` continues a line. `%` starts a comment. `%{ ... %}` on lines of
  their own is a block comment, and block comments nest.
- **Command syntax:** `format long`, `hold on` and `disp hello` are calls
  with character-vector arguments. A statement is a command when its first
  word is followed by a space and a letter, digit or quote: a variable could
  never be followed by those. A `-` counts too for a few command names
  (`save f -ascii`).
- Octave's `endif`, `endfor`, `!=` and `#` comments are accepted.
- `assert(observed, expected[, tol])`, which MATLAB lacks, follows Octave 11.1
  (lib/_matlab_assert.py, loaded when that form is used): class, size, then each
  element, a negative `tol` relative; a mismatch is reported in an Octave-style
  table. A number or logical first with text second stays
  MATLAB's condition and message.

**Name resolution** is static where MATLAB's is.

- **In a function,** a name assigned earlier in the text, or anywhere in an
  enclosing loop, is a variable. Any other name is a function, found when
  the call runs: in the workspace, then among the built-ins, then as
  `name.m` on the path.
- **At the top level** (a script or a notebook cell), the workspace may
  already hold a variable the code never assigns. Such a name is looked up
  when it runs: `(x if "x" in globals() else _m.fn("x"))`. So is a name
  the code does assign, since `clear` may remove it again: `upper = 7;
  clear; upper('abc')` calls the function `upper`, as MATLAB does. (Only
  in a program whose text names `clear*`, `eval*`, `feval` or `run`: in
  any other, an assigned variable can't disappear, and its reads stay
  plain Python names.)
- **`clear` in a function** makes the names it lists (or, alone, all the
  function's variables) undefined again: they are Python locals, which
  `locals()` cannot delete, so the compiler assigns them `Undef`. Using one
  afterwards is "Unrecognized function or variable", as static resolution
  says; patterns (`clear ab*`) still go through the run-time path. `clear`
  followed by one of its ItemType words (`all`, `variables`, `functions`
  ...) clears a variable of that name if one holds a value at that point,
  as MATLAB's clear page says, and is the keyword otherwise; `clearvars`
  has no such words, so its arguments are always names.
- **A function named without arguments is called,** as MATLAB does
  (`rand`, `pi`). A handle is a value.
- **A global variable** is one value shared by every workspace that
  declares it (`_m.global_get`, `_m.global_set`). Each use reads it from
  that registry at that point, since any call, even earlier in the same
  expression, may have changed it; an anonymous function keeps the value
  it had when the function was made. An indexed, field or cell assignment
  evaluates its index and value first, then starts from the registry's
  value at that point; each assignment writes it back.

**Calls** pass `nargout`, as MATLAB does: the number of outputs the caller
wants. It is 0 for a statement, 1 in an expression, and n in
`[a, b] = f(...)`. An expression statement assigns `ans` when a value comes
back. `c{:}` and `s.f` in an argument or element list expand into their
values (comma-separated lists).

**Assignment** through a path (`s.a(2).b{3} = v`) rebuilds the path from
the outside in (`_m.assign`), growing arrays as MATLAB does. `x(i) = v` and
`x(i, j) = v` have direct fast paths (`_m.set1`, `_m.set2`). `end` in a
subscript is the size of what that subscript indexes: the part of the path
built so far.

**Functions** become `def f(_nargout, *_a)`:

- every local starts as an `Undef` that knows its name, so a missing output
  is reported by name;
- `varargin` and `varargout` are cells, and `nargin` and `nargout` are
  numbers;
- local functions anywhere in the file are defined before the script's
  statements run;
- `feval` of a local or nested function's name: its page says to use a handle
  for one "instead of the function name". So where another function has the
  name too, `feval('std', x)` calls that one, and a warning on stderr says so
  once for each name. No page says which of the two MATLAB calls. The other
  functions that take a name refuse a nested function's and ask for its handle;
- a handle to a built-in that takes a function's name as text (`f = @spfun`),
  made in a function file, looks the name up as that file's code does,
  wherever the handle is called (`in_file` in lib/_matlab_files.py);
- **nested functions** (in a file whose functions end with `end`) are Python
  closures, defined first in their parent's body. A variable a nested
  function uses is shared, as a `nonlocal`, when a function it is nested in
  has it: as an argument or output, by assigning it, or by reading a name a
  nested function assigns. Otherwise, as are its own arguments and outputs,
  it is the nested function's own, and so is `ans` (a parent's `ans` is
  unchanged by its nested functions' expression statements, and a nested
  function can't read its parent's, as MATLAB R2026b's rows show). Handles
  to nested functions keep the variables of the call that made them. A file
  is read with nesting first; if that fails, as a file whose functions don't
  end with `end`, where each `function` begins the next one.

**Anonymous functions** capture copies of the variables they use when they
are made (`@(x) x + a`), as MATLAB does. They print as MATLAB writes them
back (`@(x)x+a`).

**Newer syntax:**
- `f(x, Name=value)` (R2021a) is `f(x, "Name", value)`.
- `0x87u32` and `0b1011` (R2019b) are integers. Without a suffix, a literal
  is the smallest unsigned type that holds it.
- **`arguments` blocks** declare a function's arguments, and their checks
  run in order when it is called:
  - a default makes an argument optional, and is used when it is missing;
  - the declared class and size convert the value where they can (a char
    vector to a string, a column to a `(1,:)` row, a scalar expanded),
    and are an error otherwise;
  - the validation functions (`mustBeNumeric` and friends, with MATLAB's
    messages) run left to right;
  - name-value arguments (`opts.Name`) become a struct of the trailing
    name/value pairs, names matched case-insensitively;
  - `Output` blocks are ignored, and `Repeating` blocks are not supported.

**Errors** stop the program (unlike Magma, MATLAB does not go on to the next
statement). They are reported on stderr as MATLAB reports them: the message,
then `Error in name (line n)` for each function and for the script. The
emitted code keeps the current line in a local `_L`, since pyjs's tracebacks
carry no line numbers. `try`/`catch err` catches MATLAB errors and Python
ones, but not `KeyboardInterrupt` (Ctrl-C) or `SystemExit`.

## Values

- **Scalars:** a real double scalar is a Python `float`, a logical scalar a
  `bool`, and a complex scalar a `complex`. Loops over scalars then run at
  Python speed: each operator checks for two floats first.
- **Arrays:** every other numeric or logical array is a numpy ndarray stored
  with its axes reversed. MATLAB's m-by-n array has shape (n, m).
  - Numpy's C order is then MATLAB's column-major order, so linear indexing
    and `reshape` need no permutation.
  - Numpy's broadcasting, which aligns trailing axes, becomes MATLAB's
    implicit expansion, which aligns leading dimensions.
  - Arrays always have at least two axes, and no leading axis of length 1
    beyond those two, since MATLAB drops trailing singleton dimensions.
- **The transpose is taken at every boundary** where an array leaves MATLAB's
  semantics, and tests pin each one:
  - **display:** test_matlab_display (non-symmetric matrices), and
    `num2str`, `mat2str` and `sprintf` of a matrix in test_strings;
  - **linear algebra** (`_mat`/`_unmat`): `\`, `/`, `inv`, `eig`, `lu`,
    `qr` and `chol` on non-symmetric input, in test_linalg;
  - **later** `.mat` files and plotting, which are not done yet.
- **Sparse matrices** (lib/_matlab_sparse.py, lazy, its own chunk matlab-sparse: the first call that needs it
  imports it, and it then registers its built-ins over the start's) are stored as MATLAB stores
  them, in compressed sparse column form: m-by-n, column starts, row indices
  and the nonzeros (double, single or logical, real or complex). They are
  immutable, so never copied.
  - Construction, queries, display, indexing, assignment, concatenation,
    arithmetic, comparisons, the zero-preserving elementwise functions, the
    common reductions and shape functions, and every matrix product work on
    that storage. So large matrices are never expanded.
  - `S\b` with a large square matrix (n > 4000) is solved without the
    full matrix:
    - a diagonal one row by row;
    - one of small bandwidth by a banded LU, in LAPACK's band storage;
    - any other by a sparse LU (left-looking, partial pivoting that
      prefers the diagonal) of its columns in a fill-reducing order: an
      approximate minimum degree ordering of A'*A's structure, internal
      (lib/_matlab_colamd.py, from the published papers only; there is no
      public `colamd` or `symamd` yet).

    The LU has no size or work cap: memory is its only bound. It reserves
    the memory of each step before allocating it, and when the session's
    memory can't hold the factors it stops with Sagebrush's memory message
    (`MATLAB:nomem`), saying how much it needs. Stop interrupts it at any
    point. The opt-in limit `matlab.lu_work` (unlimited by default) bounds
    its work, for a context that wants one. `condest` and `eigs` (with a
    shift) of a large sparse matrix use the same LU.

    In the browser, for now, the session's JavaScript memory can't be
    measured (its capacity figure covers only the engine's), so there the
    LU is still the one before this change: no column ordering, refused with
    `MATLAB:nomem` past its fixed fill and work caps. That stays until the
    browser reports a figure for its JavaScript memory.

    With several GB of arrays in memory, Stop can lag about 0.1 s per GB:
    that is the JavaScript engine's own garbage collection, which can't be
    interrupted ("with several GB of arrays in memory, Stop can lag about
    0.1 s per GB", William, Oct 25 2026). Sagebrush's own code still checks
    for Stop at least every 250 ms; the exception covers only engine
    garbage-collection pauses longer than that.
  - Subscripts and many functions work on the stored elements, so that they
    take a matrix too large to be made full (lib/_matlab_sparse_large.py):
    a sparse logical subscript (`S(S < 0) = 0`), `isequal`, `max`, `min`,
    `prod`, `sort`, `unique`, `trace`, `dot`, `sum(S, 'omitnan')`,
    `circshift`, `rot90`, `permute`, `accumarray` with a sparse result, and
    elementwise functions that take 0 to 0 (`mod(S, 3)`, `max(S, 0)`,
    `round(S, 2)`, `single(S)`). An option these don't know goes to the full
    matrix's function, as everything below does.
  - Every other function sees the full matrix a sparse one stands for. The
    first sparse matrix a program makes wraps the built-ins for this, so
    programs without one pay nothing. Those MATLAB keeps sparse convert
    their results back.
  - Which results are sparse follows MATLAB:
    - `+` and `-` when both operands are sparse;
    - `.*` when either is;
    - `./` and `.^` when the numerator or base is;
    - `*` for sparse times sparse or a scalar;
    - comparisons always;
    - most elementwise functions, reductions and shape functions, and
      `diff`, `sortrows`, `mode`, `trapz`, `cumtrapz`, `bounds`, `cross`:
      by the matrix they compute on. A sparse size, dimension, order or
      spacing alone gives a full result;
    - `hypot` when both operands are sparse, and `bsxfun(f, S, T)` what `f`
      gives for them.
  - `erf`, `erfc`, `erfcx`, `erfinv` and `erfcinv` refuse a sparse argument,
    as their pages say ("x cannot be sparse").
  - Assignment, deletion and concatenation follow the full matrix's rules
    for sizes and classes.
- **Other classes:** `Char` stores its character codes the same way.
  - **A deliberate difference:** a character outside the 16-bit range (an
    emoji, U+1F600) is one character: it counts once in `length`, `size` and
    indexing, and `double` gives its one code, 128512. MATLAB stores two
    UTF-16 codes, 55357 and 56832. Sagebrush's strings hold such a character
    as one, so the positions that `strfind`, `regexp` and indexing use agree
    with each other (test/matlab-wide-characters.test.ts).
  `Cell`, `Struct` (one dict per element, fields in order) and `StrArr` keep
  their elements in column-major order. Function handles are `Anon`,
  `Handle`, `Function` and `Builtin`.
- **Value semantics without copy-on-write:** a value is never shared by two
  variables.
  - Assignment copies (`_m.cp`) a value read from a variable or a container,
    and so do putting a value into a container and an anonymous function's
    captures.
  - A function copies the arguments it assigns into (found statically).
  - No built-in returns an argument's own array.
  - So `x(i) = v` can change the array in place.
- **Growing a vector one element at a time** (`x(end+1) = v`) makes the
  vector a view of a buffer with room to spare, doubled when full. 10,000
  appends take 0.1 s instead of 1.4 s. Only buffers the runtime made are
  grown into, and values are never shared, so the room belongs to no other
  value.
- **Class rules:**
  - an integer combined with a double is the integer class, with values
    rounded half away from zero and saturated;
  - single with double is single;
  - the numerical functions follow the same rule where their pages state no class for the result:
    toeplitz, hankel (integers too), vander, polyder, polyvalm, mkpp, ppval, spline, pchip, cond, condest, normest,
    sqrtm, logm, funm and linsolve compute single input in double and round the result; the nearly singular warning
    of `\`, `/` and inv takes `eps('single')` for it. The rank of a rectangular single matrix in `\` and `/`: the QR
    leaves out a column whose distance from the span of the columns chosen before it is at most
    `eps('single')/2*(norm(a_k) + sum |c_j| norm(a_j))`, with c its combination of them. That is the most by which
    rounding its entries to single can move a dependent column (entries below `realmin('single')` count half their
    fixed spacing, `2^-150`), whatever the number of rows, so rounded dependent columns get coefficient 0 and long
    fits such as `single([ones(10000,1) x])\y` keep their intercept;
  - assigning into an array keeps the array's class, except an empty `[]`,
    which takes the class of the value;
  - concatenation takes the leftmost integer class, then char, then single;
  - `sum` and `prod` of integers are double unless `'native'` is given (as
    MATLAB's documentation says). In the integer class (`'native'`, `cumsum`,
    `cumprod`) every step saturates: `sum(int8([100 100 -100]), 'native')` is 27.
- **`colon`** (lib/_matlab_colon.py): element k of `a:d:b` is `a + k*d` in
  double arithmetic, the product rounded and then the sum, and the last one is
  b where the step lands on it. The documentation of `find` prints that no
  element of `0:0.1:1` equals 0.3, which this gives (0.30000000000000004); it
  gives no rule. So elements of some ordinary ranges can differ from MATLAB
  in the last digit, and `==` on them can differ too: element 4 of `0:0.1:0.5`
  is 0.30000000000000004 here and 0.3 in a recorded MATLAB. As the page of
  `find` advises, compare with a tolerance: `abs(y-0.3) < 0.001`.
  The number of elements is Sagebrush's own rule for steps that are not whole:
  if a, d and b are decimals of at most 15 digits, it is that of the
  decimals (proved in design/matlab-ranges.md). A computed end point close enough
  to the grid counts as on it, so `0:0.1:1-eps` has 11 elements. A NaN operand
  gives one element, NaN. **`linspace`** follows its
  documentation: the spacing (x2 - x1)/(n - 1), both ends included. Up to
  4096 points each is the exact point rounded once, computed in whole numbers; with a
  single and a double end it is rounded once to single, and neither end before that.
  From there on each is within one
  spacing of the doubles at the larger end, so a point near 0 between ends of
  either sign has fewer correct digits of its own. The points are symmetric for
  opposite ends and the same in reverse order for exchanged ones. With an
  infinite or NaN end (our rule) the inner points are the limit of
  (1 - t) x1 + t x2 (lib/_matlab_linspace.py).
  **`rand`** gives MATLAB's numbers: the Mersenne twister seeded
  with 5489, as `rng default` does. `randn`, `randi` and `randperm` draw from
  the same stream by published methods (lib/_matlab_randnum.py): a seed gives
  repeatable numbers, with the documented distributions, but not MATLAB's.
  (`sprand` and `sprandn` draw their places with replacement and keep each
  place once, so a matrix has somewhat fewer nonzeros than the density
  asks, as MATLAB documents; Octave's sample without replacement. Their
  exact places and values are not claimed to be MATLAB's.) The methods:
  - `randn`: the normal quantile of one uniform number each (Wichura's
    Algorithm AS 241, 1988); a uniform 0 is taken as 2^-54;
  - `randi`: Lemire's rejection method (2019), a 32-bit word for each attempt,
    two where the range has more than 2^32 values; no value is favored;
  - `randperm`: Durstenfeld's shuffle, stopped after k steps, in Ting's forms
    (2021), so `randperm(n, k)` needs memory for k numbers only.

- **Solving** `A\b` follows MATLAB's choices:
  - a square A by LU with partial pivoting. A nearly singular one gives
    MATLAB's warning ("close to singular ... RCOND = ...", for up to 500
    rows) and the LU's result. An exactly singular one gives "singular to
    working precision" and the result of going on past the zero pivot,
    with its Inf and NaN, as LAPACK does. (Octave gives a least-squares
    solution instead.)
  - a rectangular A by QR with column pivoting: the basic solution, its
    free variables 0, with "Rank deficient, rank = r, tol = ..." when the
    rank is short (Octave: the minimum-norm solution). The rank
    (lib/_matlab_rank.py) counts the diagonal entries of R above
    `max(m,n)*eps*abs(R(1,1))`, up to the first that isn't: Sagebrush's
    rule, which gives the three tolerances printed on MathWorks' pages. Its norms are
    scaled, as LAPACK's are, so entries near 1e154 or 1e-308 neither
    overflow nor underflow. The right-hand side is not scaled, so its small
    entries stay beside large ones: `[1 0;0 1;0 0]\[1e300;1e-100;0]` is
    `[1e300;1e-100]`. A NaN or Inf in A gives NaN throughout.
    Column norms within $10^{-12}$ relative of the largest count as tied,
    and the first is the pivot (LAPACK's first maximum), so columns of
    equal norm, such as `magic(8)`'s fifth and sixth after two steps, are
    not told apart by rounding: the published basic solution
    `[3 4 0 0 1 0]` does not depend on the last bits of `hypot`.
  - the warnings are the same whether A, b or both are complex.
  - `inv` of a singular matrix is Inf throughout, with the warning.

## Classes (classdef)

Value classes are supported; the rest of MATLAB's classes come in stages,
one PR each (value classes, object arrays, operator overloading, handle
classes, inheritance, indexing overloads, property methods and validation,
then enumerations, events and dynamic properties).

- **Files:** a class is a classdef file found as a function is: `Name.m` in
  the current folder or on the path, `@Name/Name.m` (whose other files are
  its methods), or `+pkg/Name.m` and `+pkg/@Name/Name.m` (`pkg.Name`, or
  through `import`). The translator (src/matlab.ts) turns the file into
  Python after a first line `#class`: its methods under their own names
  (never the file's local functions, so a method named like a built-in
  doesn't take its calls), and its properties' defaults as functions;
  lib/_matlab_classdef.py, loaded with the first class, defines the class.
- **Objects:** an object is `_m.Obj`, its class and its properties' values;
  an assignment copies it, as a struct is copied. Defaults are evaluated
  once per class, when it is first used; a property without one is `[]`.
- **Construction:** `Name(args)` makes an object with the defaults, then
  runs the constructor with its output already that object. Without a
  constructor, `Name()` gives the defaults and `Name(x)` is
  `MATLAB:TooManyInputs`.
- **Methods:** `obj.m(args)`, `m(obj, args)`, and `obj.m` (called with no
  arguments) all call a method; static methods are `Name.m(args)` or
  `obj.m(args)`, and `Constant` properties `Name.p`. A name that a loaded
  class defines as a method resolves (in `fn`) to a dispatcher: the method
  of the leftmost object among the arguments, the arguments in their order,
  or else what the name is otherwise. A generation number, raised as each
  class loads, makes function handles resolved before then resolve again.
- **Access:** `Access`, `GetAccess` and `SetAccess` are checked: the class's
  own methods are compiled with their class, and code elsewhere reading or
  setting a property it may not gets `MATLAB:class:GetProhibited` or
  `SetProhibited`.
- **Display, and the built-ins on objects** (`class`, `isa`, `isobject`,
  `isprop`, `properties`, `methods`, `fieldnames`, `struct`, `isequal`):
  as MATLAB R2026b's rows show them (test/matlab-classdef.test.ts).
- **A property and a method of one name:** the class file declaring both
  is MATLAB's `MATLAB:class:PropertyInUse`, when the class is first used; a
  method file of the @-folder may share the name (`obj.p` reads the
  property, `p(obj)` calls the file).
- **Refused when the class loads, with a clear error:** superclasses
  (handle classes and inheritance), events, enumerations, property
  validation, `Dependent` and `Abstract` members, property get and set
  methods, the method `subsindex`, and the class attributes
  `InferiorClasses` and `AllowedSubclasses`.
- **Arrays of objects** (`_m.ObjArr`, of one class; 1-by-1 is the object
  itself): made by concatenation, `repmat`, `repelem`, `reshape` and
  `Name.empty`, indexed, assigned and deleted as struct arrays are, and
  grown as MATLAB grows them, the gap filled with copies of one object the
  constructor makes with no arguments. `arr.p` is a comma-separated list,
  and a method called with an array gets the array. Concatenating an object
  with values of another class converts them with the leftmost object's
  class's constructor, and is refused (`MATLAB:UnableToConvert`) only when
  that constructor fails.
- **A class's own indexing:** where code outside the class indexes an
  object whose class has `subsref` or `subsasgn`, the method is called once,
  with the whole chain from the object on: `s.obj.a(3).b` calls
  `subsref(s.obj, S)` with a 1-by-3 `S`, method calls `obj.m(x)` included.
  - The emitted code nests, level by level, as for any value. An inner level
    (`field_b`, `mfield`, `brace_b`, `paren` with `nargout` True) of such an
    object gives an `_m.Pend`, the object and the levels so far; the
    outermost level calls the method. Other values take the same path as
    before, and nothing is emitted twice.
  - An assignment has its path already: `_asg` calls `subsasgn` at the first
    object of the path whose class has one, and stores its result. `x(i) =
    obj` for a new `x` calls it with `[]`.
  - The class's methods, the local functions of its file and the files of
    its @-folder index the built-in way (the context `Name` or `Name>`), and
    so does `builtin('subsref', ...)` or `builtin('subsasgn', ...)`, for the
    object it is given. A handle to `builtin`, or its name given to `feval`,
    has the access of the class whose code made the handle or named it.
  - A call of `builtin` passes on what the built-in functions read of the code
    that calls them (`nargin`, `mfilename`, `exist`, `who`, a function's name
    as text; `Emitter.builtinCall`). Through a handle that code isn't known,
    so those that need it are refused.
  - `end` in any index, of an array too, counts the values of each
    comma-separated list among the subscripts (`Emitter.argList`): in
    `x(a{:}, end)` with two values in `a` it is the third of three. Lists after
    the first `end` are evaluated before it.
  - `end` calls the class's method `end`, else takes the size. After part of
    a chain, `obj.a(end)`, the class's `subsref` is called for `obj.a` first.
  - Where the program doesn't say how many values it takes, `nargout` is the
    number of elements that a last name or braces select
    (`_matlab_classdef.count`).
  - **Refused,** since MathWorks' pages leave them open: a statement by
    itself (`obj.a`, `obj.m(x);`) when the method reads `nargout` or gives
    no value; a number of values that isn't clear; the method
    `numArgumentsFromSubscript`; one assignment to several values; an object
    assigned into an `x` that is `[]` already, or into a new field; `for`
    over such objects, and the built-ins that pick elements (`arrayfun`,
    `repmat`, `flip`, ...); such an object found inside the value that the
    functions `subsref` and `subsasgn` are given; `end` when the class has
    its own `size` or `numel` and no `end`; `[]` assigned to `()` through
    the function `subsasgn`.

## Display

The Command Window's format short with loose spacing, which is MATLAB's
default. These rules were measured on published MATLAB output: 1,071 HTML
files that MATLAB's `publish` wrote, found on GitHub (`pre.codeoutput`),
from versions 7.0 to 26.1.

- `x = 5` prints `\nx =\n\n     5\n\n`.
- **Doubles with integer values** are 6 wide below 1000 and 12 wide from
  1000 up to 9 digits.
- **Other doubles** are fixed with 4 decimals, 10 wide, for magnitudes in
  [0.001, 1000). Otherwise a matrix gets a common scale factor
  (`   1.0e+03 *`) and a scalar e-notation (`   1.0000e-05`).
- **Format long** is 15 decimals, 20 wide.
- **Columns:** a matrix wider than 79 characters is split into
  `  Columns 1 through 13` groups.
- **Logical arrays** are 4 wide, under a `  1×3 logical array` header.
  Integer classes are as wide as the longest number plus 3, under a header
  like `  2×2 uint8 matrix`.
- **Complex numbers:** the real part right-aligned in 9, then ` + `, then
  the imaginary part.
- **Character vectors** print in quotes. Cells print elements as `{[3]}`,
  `{'abc'}`, `{3×3 double}` and `{5×1 string}`. N-D cell and string
  arrays print page by page (`A(:,:,1) =`) under a `  3×3×2 cell array`
  header.
- **Structs** print `x = ` (with a space, as MATLAB writes objects), then
  `  struct with fields:` and the names right-aligned.
- **Formats:** `short`, `long` and `compact` work, and so do:
  - `shortG` and `longG`: `%.5g` in 13 columns, `%.15g` in 26;
  - `shortE` and `longE`: `%.4e` in 13, `%.15e` in 26;
  - `bank`: two decimals in 14, a complex number's real part alone;
  - `hex`: the value's bits, and an integer class's bytes;
  - `rat`: each element's continued fraction to within 1e-6 of itself,
    with the numerator right-aligned in 8 and the denominator left-aligned
    in 7.
  Integer-valued arrays keep format short's layout under G and E. A
  single shows 7 decimals under the long formats. `disp` prints the same
  body without the name.

## .mat files

`load` and `save` read and write Level 5 MAT-files, which is what MATLAB
writes up to `-v7`, in lib/_matlab_mat.py, following MathWorks' "MAT-File
Format":
- numeric, logical, char, cell and struct arrays, including N-D, complex and
  every integer class;
- sparse matrices, kept sparse with their nzmax (and a logical one also in
  the form Octave writes);
- compressed (`-v7`, the default) or not (`-v6`);
- `S = load(f)`, `load(f, 'x', 'y')`, `save(f, 'x', '-append')` and
  `save(f, '-struct', 's')`;
- `load` and `save` with `-regexp`, `save -fromstruct`, `-nocompression`;
- `-append` keeps the other variables' bytes as they are, so what Sagebrush
  does not hold (an object, say) survives, and so do global flags;
- Level 4 files (`-v4`), read in both byte orders;
- `-ascii` files both ways, in the columns `save`'s page shows (8 digits, or
  17 with `-double`).

MAT-files store arrays column-major, which is the C order of Sagebrush's
reversed-axes arrays, so this boundary needs no transpose. Tests pin it in
both directions:
- **test_matfile** loads a file Octave wrote (matlab-tests/data/octave.mat,
  from make_octave_mat.m);
- **test_matfile_sagebrush** reads data/sagebrush.mat, which Sagebrush writes
  during `--regen`, and its expected output is Octave's reading of the same
  file.

Not supported: MATLAB 7.3 (HDF5) files and objects (strings are saved as
char arrays, with a warning). Single sparse matrices are saved as double.

## JSON

`jsonencode` and `jsondecode` (lib/_matlab_json.py, loaded on their first
call) follow MATLAB's documentation of them and are checked against Octave
11.1's where the two agree (test_json):
- **Encoding:** a vector becomes a flat array; a matrix or N-d array nested
  arrays, its first dimension outermost. A cell array becomes a flat array in
  column-major order; a struct array an array of objects, nested as a numeric
  array is (Octave flattens it); a string array strings. Numbers are written
  as integers where they are, else as the shortest text that reads back as
  the double, as Octave writes them. `ConvertInfAndNaN` and `PrettyPrint`
  are supported. Complex and sparse values are refused, as MATLAB refuses them;
  so are object arrays, and MATLAB's tables, datetime, categorical,
  containers.Map and enumerations, which Sagebrush lacks.
- **Decoding:** arrays of numbers become column vectors (nulls NaN), arrays of
  numeric (or of logical) arrays of one size an array of one more dimension,
  arrays of objects with the same names in the same order struct arrays,
  anything else cell arrays. Names are made
  valid as `matlab.lang.makeValidName` makes them (Octave keeps a leading
  `_`).
- **Bounds:** the JSON text is untrusted input. Before it is parsed it is
  refused over 2^22 characters, with more than 2^18 values (which bounds what
  parsing builds), with a run of more than 1,000 consecutive digits, or
  nested more than 200 levels deep (string and regular-expression scans, then
  a loop over the brackets once their number is bounded). Integers are read as doubles, never as
  arbitrary-precision integers.

## Graphics

lib/_matlab_plot.py keeps MATLAB's graphics objects and draws them with
Sagebrush's matplotlib (lib/matplotlib, SVG):
- **The objects** are the root, figures, axes, and the plots in them (Line,
  Bar, Histogram, Image, Surface, Legend, Text and the rest). They are
  handles (`HandleObj` in lib/_matlab.py), with MATLAB's property names, so
  `h.LineWidth = 2`, `set(h, 'Color', 'r')`, `get(gca, 'XLim')`,
  `isgraphics` and handle arrays all work.
- **Numbers for objects:** `get`, `set`, `findobj`, `isgraphics` and the
  root's `CurrentFigure` take 0 for the root and n for the open figure whose
  `Number` is n. Figure numbers are on the pages of `figure`, `close` and
  `clf`. That 0 is the root is on no reference page we found; it comes from
  two threads of MathWorks' forum, MATLAB Answers
  [170419](https://www.mathworks.com/matlabcentral/answers/170419-i-did-not-find-in-the-documentation-what-is-the-meaning-of-set-0-what-does-0-signify)
  and [2122296](https://www.mathworks.com/matlabcentral/answers/2122296-making-use-of-figure-numbers-is-discouraged-what-are-your-workarounds).
- **When figures are drawn:** a figure is drawn when the program ends (or,
  in a notebook, the cell), if anything in it changed since it was last
  shown. `figure(n)`, `gcf`, `gca`, `clf`, `close`, `subplot`, `hold` and
  `tiledlayout`/`nexttile` keep MATLAB's current-figure and current-axes
  rules.
- **What is kept from MATLAB:**
  - hold is off by default, so a plotting function replaces the axes'
    contents, title, labels, limits and color order (MATLAB's `newplot`);
  - the color order (`lines`, `ColorOrder`) is the seven-color palette of
    MATLAB releases before R2025a, from [0 0.4470 0.7410]. Current MATLAB's
    default is the changed "gem" palette of R2025a (its colororder page
    gives the new triplets); Sagebrush deliberately keeps the older one;
  - LineSpec strings (`'r--o'`) work, and so do name-value properties;
  - titles are bold and subtitles normal, as the documented defaults of
    TitleFontWeight and SubtitleFontWeight; a title's own `FontWeight`
    is kept. The subtitle is a line under the title, as documented, in
    the title's size (Sagebrush's choice), and the axes gives up that
    line's height (the interactive 3-D view shows it the same way);
    `title(titletext, subtitletext)` sets both. A new plot with hold off
    resets the title, labels and grid to their defaults, as NextPlot
    'replace' resets the axes, and so does `cla reset`; plain `cla` deletes
    only the plotted objects (those with visible handles), as documented.
    `title(titletext, subtitletext, Name, Value)` gives both lines the
    properties, as the documented example's Color;
  - `plot(Y)` draws a line per column, and `imagesc(C)` shows C's first row
    at the top, with `YDir` reversed;
  - colormaps (lib/_matlab_colormaps.py): the default is `viridis`, a choice of
    Sagebrush's. MathWorks doesn't publish `parula`'s colors: the name, given to
    `colormap`, draws with viridis and gives a warning,
    so a script doesn't stop over colors, but the function `parula`, which returns
    numbers, is refused, and so is `colormap(parula)`, which calls it. `hot(8)`,
    `turbo(5)` and `autumn(5)` agree with the values printed in MathWorks'
    documentation. `hot`, `hsv` and `turbo` follow Sagebrush's own rules at other
    lengths; `jet`, `bone`, `pink`, `copper`, `gray`, `cool`, `spring`, `summer`,
    `autumn`, `winter` and `viridis` give matplotlib's values. Where MathWorks
    prints no values, the colors can differ from MATLAB's. matplotlib's
    documentation says that its maps "are derived from those of the same name
    provided with Matlab".
    The rules: `hot(m)` is the printed table's three ramps, red, then green, then
    blue, read at k/m for k = 1 to m; at lengths other than 8 this is our own
    rule, and nothing is claimed about MATLAB's values there. `hsv(m)` gives m
    hues evenly spaced round the color wheel, starting at red, so that no color
    comes twice. `turbo` is Google's published Turbo table, interpolated linearly
    for other sizes, and `turbo(1)` is its first color.
    A known difference: MathWorks' colormap page says that `bone` "starts at dark
    gray", and ours starts at black. `bone`, `pink` and `copper` have
    matplotlib's values, which may differ from MATLAB's most at small lengths; no
    page prints theirs (backlog #25698).
    A number of colors that isn't one real nonnegative whole number is refused,
    and 0 gives a 0-by-3 matrix. `colormap(M)` wants a row [r g b] for each
    color, of values from 0 to 1.
- **Automatic limits** are computed by the axes, and every axes is drawn
  with its own limits (not the shim's padded ones), so the picture agrees
  with `get(gca, 'XLim')`:
  - The tick step is a fifth of the span, rounded to 1, 2, 5 or 10 times a
    power of 10 at the geometric means (√2, √10, √50). The limits are the
    multiples of that step around the data. This is Sagebrush's rule; it
    agrees with Octave's limits for most spans, not all (Octave gives
    [−10 10] for data from −6.55 to 8.08, Sagebrush [−8 10]).
  - A 3-D axes' z axis uses a third of the span, which gives `surf(peaks)`
    MATLAB's [−10 10].
  - Images, contours, bars along their axis, and surfaces seen from above
    are tight to the data.
  - test_plot_limits pins the cases where they agree against Octave.
- **3-D** (`surf`, `mesh`, `plot3`, `scatter3`, `stem3`, `sphere`): an
  orthographic projection with MATLAB's view matrix for (az, el) (default
  (−37.5, 30)):
  - the box is a cube, or has the data's proportions with `axis equal`;
  - the back planes carry grid lines, and tick labels go on the front
    edges;
  - surfaces are depth-sorted quadrilaterals (the painter's algorithm), one
    SVG path each, colored by FaceColor/EdgeColor (`'flat'` takes the first
    corner's CData, `'interp'` averages the four);
  - `mesh` has white faces and height-colored edges;
  - `shading` sets both colors.
  - A legend lists lines, markers and stems as in 2-D, and a surface as a
    swatch of its FaceColor edged in its EdgeColor; a colormapped one
    (`'flat'`, `'interp'`) takes the colormap's color at the middle of
    CLim. MATLAB does not document its legend's surface icon; this is
    Octave's choice.
  - Seen from above (`view(2)`, `pcolor`), a surface is the same faces in
    data coordinates.
  - Hold off resets the view to 2-D (`newplot`); `surf` and `plot3` then
    turn it to 3-D.
  - `view` takes (az, el), [az el], [x y z] (the direction toward the
    camera, converted to the angles of a unit vector along it, as the
    documented example's), 2, 3 and an axes first; `[caz, cel] = view(...)`
    sets and returns the angles. One output (or `view` alone) is refused:
    the documentation gives only `[caz, cel]`.
- **The interactive 3-D view:** in the notebook and Jupyter, a figure with
  one 3-D axes is also sent as a scene (the 3-D mime type of Sage's
  `plot3d`, lib/sage_plot3d.py), and web/viewer3d.js shows it in WebGL
  over the SVG, so it can be dragged to rotate it, as a MATLAB figure can:
  - `figure_scene` gives the scene the axes' limits, box proportions, ticks
    and tick labels, (az, el) (the viewer's azimuth is measured from +x,
    MATLAB's from −y, so it is az − 90), the title and labels, and a
    colorbar if one is shown;
  - the scene asks for options that Sage's scenes do not use: an
    orthographic projection, the figure's background and text colors, and
    MATLAB's box (the back planes with their grid lines, and the axis edges
    nearest the viewer, chosen again as it turns), with the SVG's grid
    color;
  - surfaces are unlit quadrilaterals colored as in the SVG, under their
    edges (drawn with a polygon offset so they stay visible);
  - other figures are the SVG alone: several axes, a `sgtitle`, a legend,
    patches or other objects in the 3-D axes, or a scene too big: over
    250,000 vertices given, over a million drawn (counted as the viewer
    counts them: lines 1.4 wide and wider are tubes of 36 vertices a
    segment), or beyond the viewer's limits on text and ticks;
  - the viewer checks every scene before building anything from it (a
    saved document's scene is untrusted): its form, finite numbers,
    indices in range, and limits on what it would draw after expansion
    (web/viewer3d.js's `checkScene` and `LIMITS`). A scene it refuses
    stays the static picture, with a line saying why.
- **The figure's background** is its `Color`, behind the axes and the
  text, in the SVG too. Unless set it is white: Sagebrush's choice (MATLAB
  documents [0.94 0.94 0.94] as the default, and [0.9608 0.9608 0.9608]
  in the light theme from R2025a). Text and axis lines are the documented
  default axis color, [0.15 0.15 0.15], rather than the page's color: the
  SVG's root sets `color`, which the shim's `currentColor` paints take, so
  the text itself is never rewritten. Legends have a white box.
- **Text: TeX markup** (lib/_matlab_tex.py). Titles, subtitles, axis
  labels, legends, `text` and tick labels are drawn as their interpreter
  says (`Interpreter`, the axes' `TickLabelInterpreter`; 'tex' by
  default), in the SVG and in the interactive 3-D view:
  - 'tex' is the markup of the documentation's "TeX Markup" table: `^`
    and `_` (the next character, or the characters in braces), `\bf`,
    `\it`, `\sl`, `\rm`, `\fontname{}`, `\fontsize{}` (points),
    `\color{}` and `\color[rgb]{}`, the table's 102 special characters,
    and a backslash before `\ { } _ ^` for the character itself.
    Modifiers last to the end of the text or of the braces they are in
    (braces group as in TeX and in Octave; Octave keeps a space after a
    command, and so does Sagebrush);
  - anything else is an error when the text is set (`title`, `xlabel`,
    `text`, `legend`) or drawn, never drawn as typed: another command after
    a backslash (`C:\Users` too: write `\\`), a script with nothing to
    raise, unbalanced braces, and the `\color` names whose colors the
    documentation does not give (gray, darkGreen, orange, lightBlue: use
    `\color[rgb]`). A refused call changes nothing;
  - 'none' draws the text as typed; 'latex' is refused;
  - `$` is a dollar sign (the shim's matplotlib `$...$` math is not used
    for MATLAB's figures: the shim's `markup` option);
  - scripts are 0.7 of their base's size, raised 0.385 or lowered 0.245 of
    it (Sagebrush's choice); a subscript and a superscript on one base,
    one right after the other (`x_1^2`, `x^2_1`), are stacked at the same
    place, as Octave draws them, and the text after follows the wider. The
    3-D view stacks them in one grid cell. An SVG cannot measure its text
    where it is made, so each run of a pair is given its length
    (textLength, lengthAdjust spacingAndGlyphs), which makes the advances
    exact: the length is Sagebrush's estimate from rough character
    classes, and the glyphs are fitted to it;
  - the 3-D view gets the same runs of styled text, their sizes relative to
    the viewer's own text sizes, so that a `\fontsize` is the same size
    in points there as in the SVG.
- **Contours:** contour lines come from marching squares (saddle cells are
  split by the centre's value), oriented with the higher values on the left
  as Octave's are, and they give `contourc` and `[C,h] = contour(...)`
  MATLAB's contour matrix. Closed lines repeat their first point, exactly
  as Octave's do.
  - The automatic levels, whose rule MATLAB does not document, are
    Sagebrush's: multiples of a round step (1, 2 or 5 times a power of 10)
    near a seventh of the data's span, within its range, and for `contourf`
    the data's minimum too. They give the published fcontour example's
    0.2:0.2:1.4. `contour(Z, n)` has n levels evenly spaced inside the range.
  - Line colors are the level's colormap color; `clabel` writes the
    levels.
  - `contourf` draws flat bands as one pixelated PNG (Z interpolated
    bilinearly, as the lines are), with black lines.
- **Histograms:**
  - with a bin count, the width is the round step that fits and the left
    edge is a multiple of it (`histcounts([2 3 5 7 11 13 17 19 23 29], 6)`
    has edges `0:4.9:29.4`, as the documentation shows);
  - otherwise Scott's rule, rounded to 1, 2, 3, 5 or 10 times a power of
    10;
  - `histcounts` and `discretize` share this binning (test_hist,
    `.matlab.out`, from the documentation's outputs).
- **Bars:**
  - grouped bars sit side by side (lib/_matlab_shapes.py), each bar
    `BarWidth` of its slot, so at width 1 they touch, as documented. How much
    of the spacing a group takes is Sagebrush's rule, since the documentation
    gives none: at the default width, n series leave 0.1 + 0.1/n of it blank
    (0.2 for one series, as the page says), so the width of a group depends
    on the number of series. `hist` and `histc` groups are as wide, without
    gaps inside;
  - stacked bars sit on the series before them;
  - `XEndPoints` are the tips' places along the locations and `YEndPoints`
    their values, for `barh` too, whose page switches the two for `text`;
  - a string array of names places the bars in that order; names that repeat
    are refused. A matrix x of Y's size whose columns are equal is that vector;
    columns that differ are refused, since the page doesn't say where the bars go;
  - the face and the outline are drawn as `FaceColor`, `FaceAlpha`, `EdgeColor`,
    `EdgeAlpha`, `LineWidth` (in points) and `LineStyle` say, and `'flat'` with
    `CData`'s RGB rows. `CData` as places in the colormap is refused. A property
    that Sagebrush doesn't draw (`GroupWidth`, `LabelLocation`, `LabelColor`, the
    fonts, `ShowBaseLine`, `SeriesIndex`) is kept with a warning; an unknown one
    is refused. All of a call's values are checked before anything changes, for
    `set` with cell arrays too;
  - `XData` that wasn't given follows `YData`'s length (`XDataMode` is `'auto'`).
    Given `XData` stays, and a `YData` of another length is refused, unless the
    same call sets both or `XData` was set first; in between, the series isn't
    drawn, with a warning. In a stack, a place that a shorter series doesn't
    have counts as 0;
  - the automatic limits along the locations are Sagebrush's rule, as the pages
    give none (bar_limits, lib/_matlab_shapes.py): from the first bar's side to
    the last's and 1/20 of that on each side, and out to any other object that
    reaches further. Along the values, on a log axis, and with `axis tight` or
    `axis padded`, the limits are those of every axes, for the bars' extent.
- **quiver** scales its arrows by Sagebrush's rule: the longest arrow as
  long as the grid's spacing (the data's range over the square root of the
  number of arrows), times the scale given to `quiver` (0.9 by default;
  Sagebrush's quiver object has no `AutoScaleFactor` property). MATLAB
  documents only that the arrows are scaled so as not to overlap, with
  `AutoScaleFactor` 0.9 by default; its scaling and Octave's both differ
  from Sagebrush's (`quiver([0 1], [0 1], [1 1], [1 -1])` leaves the x
  limits at [0 1.6] here).
- **spy** (lib/_matlab_spy.py) draws a `.` marker in the axes' first color
  at each nonzero by default. The marker's size follows the space between
  rows and columns, from 1 to 12 points. Both are Sagebrush's choice, since
  the documentation states neither (Octave's marker is `*` for fewer than
  1000 nonzeros and `.` otherwise). The limits are 0 to n + 1 and 0 to
  m + 1, with the rows downward, and the label `nz = nnz(S)` is documented.
  A line style in the LineSpec is refused, as there is no line to draw.
- **subplot** (lib/_matlab_subplot.py) divides the default axes' area by
  Sagebrush's own rule for the gaps: the documentation shows positions only
  in pictures. Positions can differ from MATLAB's; set `Position` where
  they matter. Tiled layouts with "loose" spacing use the
  same rule.
- **How arrays reach matplotlib:** they cross through `_m._mat`, in MATLAB
  orientation. This is the one place the reversed axes are turned back.
- **Workarounds for the shim:**
  - images are drawn as PNGs, with `pixelated` so cells stay sharp, because
    the shim's `imshow` flips the image and mislabels its ticks;
  - `contourf` is drawn the same way, because the shim's samples Z only at
    the grid points (the browser then blurs the bands);
  - error bars are drawn as lines, because the shim's `errorbar` takes only
    symmetric errors;
  - a colorbar is the shim's contourf colorbar, given the colormap as
    bands;
  - a reversed y axis is drawn by negating y and relabeling the ticks.
- `sphere`'s and `cylinder`'s points: the pages give the sizes, not the order. Here (lib/_matlab_shapes.py) the rows go
  from the south pole, or z = 0, upwards, and the columns counterclockwise from the positive x axis, the last repeating
  the first. A negative radius of `cylinder` is the circle of radius |r| begun half a turn further on (x = r cos t,
  y = r sin t), so a profile that changes sign runs straight through the axis: Sagebrush's own rule, as the page says
  nothing of negative radii. NaN and infinite radii are refused.
- `pie`: an exploded slice moves by 1/8 of the radius, a label stands at 17/16 of it, and percentages round an exact half
  to even; these are Sagebrush's. Negative, NaN and infinite values are refused.
- `bar` and `barh`: a NaN is a gap (no bar there; in a stack the others stand as if it were 0). Infinite values and stacked bars with a base value other
  than 0 are refused: the page doesn't say what they mean. So are a width outside [0, 1] and equal x, which the pages exclude. The room of each bar follows the smallest distance between
  neighboring x.
- **Not yet:**
  - lighting (`camlight`, `lighting` and `material` do nothing);
  - polar axes, `annotation`, `uifigure` and apps, `animatedline`;
  - raster output: `print`, `saveas` and `exportgraphics` write SVG;
  - an interactive view of the figures that show the SVG alone (see the
    interactive 3-D view above).

Tests:
- **test_plot** compares objects' properties after plotting (limits, data,
  colors, counts) with Octave's. Octave has no `h.Prop` syntax, so it uses
  `get`. Where the two differ, it compares only what they share: Octave's
  `scatter` stores XData as a column and MATLAB keeps the row given, so the
  test checks its `numel`.
- **test_plot_limits** (Octave) covers automatic limits in 2-D and 3-D,
  the view, and contour matrices.
- **test_plot_handles** (`.matlab.out`, by hand) covers dot syntax.
- **test_hist** (`.matlab.out`) has the documentation's binning examples.
- The pictures themselves were checked by eye: rendered SVG, screenshotted
  in Chromium.

## Notebooks and Jupyter

A notebook cell, or a Jupyter cell, is translated in cell mode
(`matlabToPython(code, "<cell>", {cell: true})`):
- variables and functions stay in the session's globals for the next cells,
  and so do `format`, the random state and the figures, as in a MATLAB
  session;
- a cell's figures are shown when it ends.
- An error is MATLAB's message, on stderr in the Sagebrush notebook
  (src/notebook-session.ts), or as Jupyter's error with the message as its
  traceback (src/kernel.ts, `--mode matlab`). It fails that cell only:
  lib/_matlab.py's `report_cell` records it, and `cell_failed()` and
  `cell_error()` tell the host.
- Function files and scripts on the search path load through the same host
  operation as in the CLI, where there is a file system; the path and the
  workspace's imports last from cell to cell.
- The search box finds MATLAB's built-ins (lib/_matlab_docsearch.py,
  docs-index-matlab.json), with a short example for the most used ones
  (lib/_matlab_examples.py): one to three lines written for Sagebrush,
  shown after MATLAB's prompt `>>` with the output Sagebrush prints, and
  insertable into a new cell. test/matlab-doc-examples.test.ts runs every
  example and compares its output exactly; matlab-tests/test_doc_examples.m
  (made by matlab-tests/doc_examples.py --octave) compares the values they
  make with Octave's, except where Octave lacks the function or knowingly
  differs (doc_examples.py's OCTAVE_SKIP, with the reason).
  `doc_examples.py --update` rewrites the outputs after a display change.

## Published examples as a test

A corpus of published MATLAB examples, each with the output MATLAB printed,
is kept outside this repository.

- `python3 matlab-tests/docs.py [-j N] [function ...]` runs each example
  under `SAGEBRUSH_MATLAB_DISPLAY=doc` (`x = 1×3` and the values, the
  layout such examples use).
- It compares every step's output token by token, since the corpus's
  whitespace is not MATLAB's. `10^3 ×` is compared as `1.0e+03 *`, and
  `1×3 string` as `string array`.
- It reports pass, diff, missing (a function Sagebrush lacks), error and
  skipped (examples with figures).

The examples settled several display rules:
- a matrix's scale factor below 1 is $10^{\lceil \log_{10} m \rceil}$, so
  the largest element shows as 0.xxxx;
- a complex number's imaginary part has a field at least 7 wide
  (`-5.3000 +10.9000i`), and $-0$ prints with `+`;
- cells pad inside their braces (`{1×2 cell }`) and show short double rows
  inline (`{[2.6000 4.7000 3.9000]}`);
- N-D arrays print page by page (`A(:,:,1) =`).
- a struct's row-vector field shows its elements, each as a scalar shows in
  format short, as many as fit and then `… ]`, as MATLAB does since R2021b
  (the struct page's version history). A row of character vectors shows as
  `{'Jan'  'Feb'  'Mar'}`. MATLAB's exact cut-off is not documented, so
  Sagebrush's is its own; the documentation layout shows the whole row;
- a string in a cell is left-aligned in its brackets (`{["lows" ]}`), and a
  number is right-aligned;
- numeric empties are `1×0 ... row vector`, `0×1 ... column vector`, and
  otherwise `matrix`; logical, char and N-D empties are `array`;
- in the documentation layout, as in the Live Editor and the Command Window,
  warnings print in line with the output. Elsewhere they go to stderr, as
  `-batch` writes them. Cell arrays are not split into `Columns`, and a
  cell's row vectors show their elements.

Running external MATLAB code (the coverage corpora, kept outside this repository)
settled more:
- `warning` keeps states: `warning(state)`, `warning(state, id)`,
  `s = warning`, `warning(s)`, and the display of the states, as warning's
  page shows. A disabled warning still sets `lastwarn`;
- `asin` and `acos` of a real x beyond 1 take the side Octave gives:
  `asin(2)` is $\pi/2 - 1.3170i$, odd in x. `atanh` takes the side its page
  shows, $\operatorname{atanh}(-3) = -0.3466 - 1.5708i$, odd in x. Both apply
  to a complex array's elements whose imaginary part is zero;
- `zeros`, `ones`, `eye`, `eps`, `realmax`, `realmin` and `flintmax` with
  `"like", p` take p's class, complexity and sparsity. A complex prototype
  keeps the result complex even with zero imaginary parts;
- `strrep` counts overlapping matches (`'222'` with `'22'` gives `'**'`),
  where `replace` and `regexprep` do not;
- `A\b` with a diagonal A divides each row by its element, so
  `[1 0; 0 0]\[1; 1]` is `[1; Inf]` with the singular warning;
- `fft` of real data is exactly conjugate-symmetric, so `ifft` of it is
  real. `fft2` and `ifft2` transform each page beyond the first two
  dimensions apart, and symmetry is over the transformed dimensions only.
  The symmetric half is copied, conjugated, never averaged, so it cannot
  overflow. `ifft2` and `ifftn` are real for exactly symmetric input, and
  take `'symmetric'`: as their pages say, the second half of the elements
  is ignored (an element whose mirror comes first in MATLAB's element order
  is taken as that mirror's conjugate, one that is its own mirror as its
  real part);
- `[S.a] = ...` and `[S(i).a] = ...` take one output per selected element,
  and `c{:}` alone displays each element as `ans`. The count is computed
  from the subscripts before any position or output is made, and is at
  most 100000: repeated subscripts multiply, so `S(I,I)` with an n-element
  `I` selects $n^2$ elements even of a scalar `S`. The positions are built
  once, and the assignment reuses them.

They also settled several function rules:
- set functions return the first occurrence's index (as since R2013a, and
  the last with `'legacy'`), with C oriented as each function's page says;
- `func2str(@cos)` is `'cos'`;
- a real times a complex number keeps a zero part zero (`NaN*1i` is
  $0 + \mathrm{NaN}\,i$);
- a builtin given more inputs than its implementation takes is refused
  ("f with 4 inputs is not supported in Sagebrush"), and one given fewer
  than it needs raises MATLAB's "Not enough input arguments.", rather than
  Python's own message about the call;
- `log`, `log10` and `log2` of 0 are `-Inf` also inside complex arrays;
- `regexp` takes its documented options (`'dotexceptnewline'`,
  `'lineanchors'`, `'freespacing'`, `'emptymatch'`, `'forceCellOutput'` and
  the others) and refuses ones it does not know; `'names'` returns a 1×n
  struct array when there are several matches;
- `[C{:}] = ...` and `[C{i}] = ...` take one output per selected cell, the
  count admitted as for structs; cells past the end, and a C without a
  value yet, are made (`[C{1:2}] = deal(1, 2)`, `[varargout{1:nargout}] =
  f(x)`), but `[C{:}]` of an undefined C is an error;
- string arrays: `strcat` and `fileparts` work element by element, and
  `cellfun` passes each element as a character vector, as their pages say;
  `strjoin` takes one fewer delimiters than C, as literal text;
- `[F, E] = log2(X)`, `[M, F, C] = mode(A)` (NaN ignored, M in A's class)
  and `polyfit(..., Normalize=tf)` follow their pages; `polyval`'s error
  estimate delta, and polyfit's other options, are refused;
- complex integer arrays are not represented: converting a complex value
  with a nonzero imaginary part to an integer class is refused (it used
  to drop the imaginary part);
- in the documentation's layout, `format rat` headings have no size.

`gamma`, `gammaln`, `erf` and `erfc` use Python's `math` (src/runtime:
fdlibm's erf and lgamma, musl's tgamma). `gamma` is exact at the integers,
as MATLAB's is, and Inf at the poles. They agree with Octave to 12 or more
digits (test_builtins).

Still to match: eigenvector signs (LAPACK's), and `uint64` beyond $2^{53}$.

## Testing

- **matlab-tests/** (`python3 matlab-tests/run.py [-v] [name]`): each
  `test_*.m` runs under `sagebrush --matlab`, and its output must equal the
  committed expected output.
  - **`test_*.out` comes from GNU Octave.** Display differs between MATLAB
    and Octave (Octave prints `x = 5`), so these tests print values with
    `show.m`: class, size and `mat2str(x, 17)`, in which the two agree for
    real numbers; a complex element is written part by part. The
    comparison is then exact to the bit, not to 4 displayed digits.
    Results that depend on LAPACK's order of operations are rounded.
  - **`test_*.matlab.out` is MATLAB's own output,** written by hand from the
    published output above and MATLAB's documentation. These cover the
    display, and the places where Octave differs from MATLAB. `--regen`
    never touches them.
  - `python3 matlab-tests/run.py --regen` rewrites the `.out` files with
    Octave. MATLAB wants a script's functions at its end, while Octave needs
    them defined before they are called, so run.py gives Octave a copy with
    the functions moved to the top.
- **test/matlab.test.ts:** the lexer's and parser's hard cases, the `.m`
  file guess in both directions (through the CLI too), and handles' text.

**Installing Octave** (GNU Octave 11.1, the oracle). The `octave` RootFS
recipe and `apt-get install octave` both failed in the Sagebrush CoCalc
project: dpkg could not create subdirectories in some directories of the
image's lower layer (mkdir gave "No such file or directory"). Extracting
the packages works:

```sh
apt-get download octave octave-common      # into /scratch/octave-debs
for f in *.deb; do dpkg -x "$f" /scratch/octave-root; done
# (its shared libraries, lapack and the rest, came with the failed install;
#  elsewhere: apt-get install liboctave-dev's dependencies, or the whole package)
cat > /scratch/octave-root/octave-cli <<'EOF'
#!/bin/sh
export OCTAVE_HOME=/scratch/octave-root/usr
export LD_LIBRARY_PATH=/scratch/octave-root/usr/lib/x86_64-linux-gnu:/scratch/octave-root/usr/lib/x86_64-linux-gnu/octave/11.1.0${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}
exec /scratch/octave-root/usr/bin/octave-cli "$@"
EOF
```

On a normal machine, `apt-get install octave` is enough. run.py uses
`$OCTAVE`, by default /scratch/octave-root/octave-cli. CI needs no Octave,
since it compares against the committed outputs.

## Where MATLAB and Octave differ (Sagebrush follows MATLAB)

- **`sprintf('%d', pi)`:** MATLAB switches to `%e` and prints
  `3.141593e+00`. Octave prints `3.14159`.
- **`nthroot(-27, 3)`** is exactly -3 in MATLAB. Octave gives
  -3.0000000000000004.
- **`mat2str` of a char array** works in MATLAB (`'it''s'`). Octave rejects
  it. Line breaks and other characters that a literal can't hold are
  written with `char([...])`. With `'class'`, the class is always named,
  `double(2.5)` and `logical(true)` too, but not around text; a complex
  number that isn't finite is `NaN+1i*Inf`, and an element without an
  imaginary part is its real part alone, `[1+2i 3]` (one run in MATLAB
  R2026b (26.2) Update 2, 2026-12-27, made with permission for these
  questions only). Integers keep all their digits unless a precision is
  given, which is Sagebrush's choice. A precision that isn't a positive integer is refused.
- **`interp1`** gives NaN for a NaN query point, with every method, also with
  a number for the values outside the range (the same run), a constant
  line's value at Inf, and -Inf between the values -Inf and 3. The
  documentation doesn't settle the last two.
- **`mat2str(zeros(1,0))`** is `zeros(1,0)` in MATLAB and `[]` in Octave.
- **`contains`**, `split`, `replace` and string arrays are not in Octave 11.
- **`dec2bin(-1.5)`** rounds down, to -2's `11111110`, as its page says.
  Octave rounds towards zero. `dec2hex(10.5)` is an error in MATLAB. Octave
  gives `A`.
- **`bin2dec('0b111s32')`** and `hex2dec('0xFFs8')` read the literals'
  prefixes and suffixes (7 and -1). Octave gives NaN.
- **`sub2ind(sz, [1 2 3], 2)`** expands the scalar subscript (R2024a).
  Octave asks for subscripts of the same size.
- **Local functions:** MATLAB puts a script's local functions at its end.
  Octave needs them before they are called.
- **Display:** Octave prints `x = 5` on one line, and its matrix columns are
  narrower.
- **Random numbers:** `rand` gives MATLAB's numbers for a seed; `randn`,
  `randi` and `randperm` give Sagebrush's own (see above).
- **`[caz, cel] = view(v)`** sets the view and returns its angles in
  MATLAB. Octave refuses to set and get it in one call.
- **Sparse matrices:**
  - `max(S, F)`, `dot`, `unique`, and `lu`'s permutation are sparse in
    MATLAB and full in Octave;
  - `S - F` is MATLAB's `-F` with S's nonzeros added (so `-0` where S is
    zero);
  - `spy`'s label is `nz = 5` (Octave: `nnz = 5`);
  - single sparse matrices are MATLAB's alone.

- **Comma-separated lists:** `c{:}` or `s.f` with several values is an error
  as an operand, a condition, or what `for`, `switch` and `case` take. The
  page rules it out for all of these but the arithmetic operators, where
  Octave refuses it. In a condition or a `switch`, Octave silently takes
  the `else` or `otherwise` branch.

**Open:** `nargin` inside an anonymous function. In
`function r = f(a, b), g = @(varargin) nargin; r = g(1, 2, 3); end`, `f(1)`
gives 1, the count of `f`; Octave gives 3, the anonymous function's. MATLAB's
page speaks of the function being executed and doesn't name anonymous ones, so
this stays until a page or a real script settles it.

**Not checked:** the comparison of December 2026 with Octave and MATLAB's pages
did not reach nested functions, `arguments` blocks, generated programs, or
functions that call back a function they are given (the solvers, `cellfun`'s
options). Differences may remain there.

Where MATLAB's behaviour is not documented and no published output shows
it, Sagebrush follows Octave, which aims at MATLAB compatibility. For
example, `num2str` of an integer matrix with negative numbers: its columns
are the largest number's digits plus 2 wide, with no extra column for a
minus sign.

## Security

The translated program is Python. Text from the program reaches the
emitted code only as Python string literals (JSON) and as identifiers
checked to be MATLAB names (a Python keyword becomes `_k_name`). So MATLAB
code can do nothing Python code cannot (design/security.md, rule 6). The
host operation for files on the search path, `matlab_path_file`, takes text
and returns text (the Python of a function file, or of a script, which runs
in the caller's workspace). There is no `eval` of MATLAB text at run time,
and `str2func` of an anonymous function's text is not supported.

## Adding functions

A new function goes into a file of its own area, and no list names it, so that many changes can be made at once without
meeting in a file:

- **The function**: `lib/_matlab_fn/<subject>_<area>.py`, for example `numeric_realpow.py`. The subject is one of
  those in `web/lib-chunks.mts` (`MATLAB_SUBJECTS`): a page fetches a subject's files together, at the first call of
  one of its functions. Each function is defined under `@bs("name")` (its arguments, one result) or
  `@bi("name")` (`nargout` first, any number of results), on one line that starts at the margin; the names on those
  lines are the registration. MATLAB's start registers a stub for each, and the first call imports the file. A source
  tree reads the names from the files at the start; a build writes them into `_matlab_fn/_table.py`
  (`scripts/build-id.mjs`), which is never committed. Code that several files share goes into a file whose name starts
  with `_`.
- **Sparse arguments** arrive as the full matrices they stand for. With `sparse=True` on that line the function
  gets them as they are, and must return what MATLAB does for them.
- **The catalog**: a file of its own too, `catalog/matlab/<name>.json`, with the entries of the area's functions.
  Where `absent.json` still has the function, the new entry takes its place: `absent.json` needs no change. Each
  entry's tag is one that `web/docs/coverage/matlab.json` already lists (and in one area there only). What the
  function doesn't do yet is said in the entry's `differs`, not in the list below.
- **Tests**: a file of its own, `test/matlab-fn-<area>.test.ts`. `test/matlab-fn.test.ts` checks every file here: each
  name defined once, no built-in replaced, and a docstring for each.

### Adding a class of values

A class such as `table` is a subclass of `ValueObj` (`lib/_matlab.py`) in a file of `lib/_matlab_fn/`, beside the functions
that make its values. Nothing in the runtime names it, and nothing is loaded before the first of those functions is called.

- Every class gives `mclass` (its name), `shape` (what `size` says), `copy()` (an assignment copies), `blocks()` (the display:
  the header lines, the body, and whether the variable's name goes before them), `getprop(name)` and `setprop(name, v)` (dots).
- A class whose array has one element of its own for each place also gives `a`, `_like`, `fill`, `convert` and `elem_text`, as
  `Datetime` does; indexing, assignment, growth, joining and `isequal` then work by elements. With its name in
  `_matlab._DATE_CLASSES`, `reshape`, `permute` and the like do too.
- Any other class gives the hooks it needs, listed in `ValueObj`: `paren`, `braces`, `set_paren`, `set_braces`, `delete`,
  `empty`, `join`, `operator`, `equal`, `brief`, and `methods` (the functions that `v.name(args)` calls; `stored(name)` says that a value the
  program stored under such a name comes first). `operator` gets every operator by its function's name (`plus`, `power`, `and`,
  `not`, `uplus`...), whatever the other operand is; of a class with elements the transposes move them instead. An assignment
  changes and returns the object itself: it is the variable's own copy.
- Built-ins that exist without the class (`sort`, `unique`, `plot`) get the class's version with
  `@overload(TheClass, "sort", "unique")`, a function of `(nargout, *args)`. They are untouched until the file is loaded.

`test/matlab_values_cases.py` has a small class with each hook.

A function that MATLAB mode's start needs, or a change to one that exists, stays where the others are.

## Not yet

What is not implemented is refused with an error, never answered with
something plausible. Examples:
- values outside the domain a function's page gives: complex `X` or `N` in
  `nthroot`, complex, NaN or `Inf` `N` in `primes` (`-Inf` gives an empty
  row), all but whole numbers in `gcd` and all but positive ones in `lcm`;
- complex `'Endpoints'` values of `movmax`, `movmin` and `movmedian`;
- `linsolve` options other than TRANSA, LT, UT and RECT, and UHESS, SYM or
  POSDEF for a matrix without that property;
- `spy` with a line style; `rescale` with `InputMin` above `InputMax`, or to
  an interval with an infinite end unless the data is constant;
- `funm` of a defective matrix except by exp, cos, sin, cosh, sinh, log and
  sqrt;
- `interp2`'s 'cubic' on a non-uniform grid, and 'makima' and 'pchip';
- `var` and `std` with a vector of weights (w other than 0 or 1);
- what the pages of lib/_matlab_more.py's functions leave open:
  - `split` with its default delimiter, of text that begins or ends with
    whitespace or has adjacent whitespace characters;
  - `replace` where two of the substrings begin at the same character and
    the first listed is not the longest;
  - `dec2bin` and `dec2hex` of an empty array, or of negative values of an
    integer class;
  - `bin2dec` and `hex2dec` of empty text, or of spaces between digits;
  - `sub2ind` with fewer subscripts than sz has elements;
  - `sub2ind` and `ind2sub` results above 2^53 that are not exactly
    doubles (their arithmetic is exact; the result would be rounded);
  - `join` of an array with no elements along the joined dimension.

The rest:
- polar axes, lighting and apps (see Graphics);
- MATLAB in the notebook's and the board's language menus (the session and the Jupyter kernel run it);
- `eval`;
- nested functions in `classdef` methods, and `classdef` beyond value classes (see Classes);
- string arrays beyond the basics;
- `containers.Map`, file I/O beyond `fprintf`, `input`;
- `int64` and `uint64` beyond 2^53: Sagebrush's numpy stores them in
  doubles, so `intmax('int64')` shows 9223372036854775808 and
  `intmax('uint64')` 18446744073709551616;
- `svds` and iterative solvers (`pcg`, `gmres`); `eigs` of complex
  matrices, with complex shifts or start vectors, or with an Afun whose
  results are complex (Sagebrush's numpy has no complex eigenvalue or QR
  routines yet, which `eig` of a complex matrix lacks too);
- `eig` of complex matrices (Sagebrush's numpy has no complex eigenvalue
  routines yet), and `eig(A, B)` where it needs the QZ algorithm: "qz", a
  singular B (the pencil may have infinite eigenvalues), or a badly
  conditioned one (Sagebrush's rule: cond(B)*eps > 1e-8). A symmetric A
  with a symmetric positive definite B is the page's "chol" algorithm;
  another pair is solved as B \ A, with V's and W's columns of 2-norm 1
  (Sagebrush's choice; the page leaves their norms open);
- `psi`, `beta` and `betaln` of negative arguments (their pages ask for
  real nonnegative ones; Octave answers), and `psi(k, X)` for k > 100. Where
  the pages say nothing, `psi(k, 0)` is the limit from the right (-Inf for
  even k, Inf for odd k) and `psi(Inf)` is Inf; Octave gives NaN and
  -0.5772. These functions, `erfcx`, `erfinv`, `erfcinv`, `expint`,
  `gammainc`, `besselj`, `bessely`, `ellipke`, `ellipj` and `legendre` are thin wrappers
  (lib/_matlab_special.py) over the shared numerics in lib/_special.py
  (design/special.md), except `erfinv` and `erfcinv`, which have rational approximations of
  their own there, fast on arrays. `ellipke` and `ellipj` refuse M outside [0, 1], as
  their pages require (Octave answers), and accept `tol` but always
  compute to full accuracy; `ellipj` also refuses an infinite U, where
  Octave gives NaN;
- `gammainc` of a negative X (its values there are complex; the page
  warns they can be inaccurate) or an infinite A; `gammainc(X, 0)` is 1, the
  page's limit;
- `besselj` and `bessely` of complex Z. A negative Z gives the value above
  the cut, e^(i nu pi) J_nu(-Z) and e^(-i nu pi) Y_nu(-Z) + 2i cos(nu pi)
  J_nu(-Z) (DLMF 10.11.1, 10.11.2): `besselj` is real there for integer
  orders, `bessely` always complex. `besselj(nu, Inf)` and `bessely(nu, Inf)`
  are NaN, as Octave gives them; Octave's `besselj(nu, -Inf)` is NaN-NaNi.
  Negative non-integer orders use the connection formulas (DLMF 10.4.5,
  10.4.3 with 10.4.6) and are refused where their two terms cancel, near
  the zeros just below Z = |nu|. `bessely(nu, 0)` is -Inf for nu >= 0, Inf
  or -Inf by parity for negative integers, 0 at negative half-integers and
  the sign of -cos(nu pi) otherwise, as in Octave. Values beyond the doubles
  are -Inf or Inf, where Octave gives Inf+Infi for some (`bessely(171, 2)`
  is -2.3e306, a double, where Octave gives Inf+Infi). At a negative
  half-integer order and negative Z, the real part that is exactly 0 comes
  out as 0 (Octave: about 1e-16);
- the random sparse matrices' exact places and values: `sprand`'s and
  `sprandn`'s follow MATLAB's documented behaviour, and `sprandsym`'s
  construction is Sagebrush's own (exactly the requested number of
  nonzeros). With `rc`, a diagonal matrix with the eigenvalues is turned in
  random planes, the page's "random Jacobi rotations", until it is as full
  as `density` asks (about); its angles, and how the eigenvalues between 1
  and `rc` lie (evenly in their logarithms), are Sagebrush's own. With
  `kind` 2 or 3 the matrix is a sum of outer products, one for each place,
  shifted so that the condition number is 1/`rc`: exactly up to n = 500, and
  about above that, as the page promises;
- a single sparse matrix' sum is added in double and rounded once, the
  single nearest to the exact sum; the full matrix' sum is added in single,
  so the last digit can differ;
- automatic histogram edges: MATLAB documents what its bins do but not how
  it picks "nice" edges, so Sagebrush's rules are its own (Scott's width
  rounded to Heckbert's nice numbers, 1, 2, 5 or 10 times a power of 10)
  and its edges can differ from MATLAB's;
- fzero's details that its page doesn't fix are Sagebrush's own:
  - the search from one start tries x0(1 + r) on one side and x0/(1 + r), then
    -r x0, on the other, r = 1/16, 1/8, ..., 1024 and then ever faster up to
    the largest double (r and -r from x0 = 0), so its steps and counts differ
    from the page's table; the interval is the last pair of neighbors; after
    the first step up to two points are tried where a parabola through the
    values foresees a change of sign, so that two close zeros are parted;
    what lies between two neighboring points without a change of sign in their
    values isn't seen: 1/(x - 3) + 2 from 0 answers NaN (-6), not the zero 2.5,
    which an interval such as [0 2.9] finds;
  - both sides advance to about the same distance, r |x0|, so the side of 0
    takes several points in the steps r = 1 and 2.  A NaN, infinite or complex
    value ends the search on its side only; without a change of sign the first
    one gives exitflag -3 or -4 and is named in the message;
  - after a pole the search goes on, and only without a zero is the first pole
    the answer (-5).  A zero found after a pole is looked at with up to 8
    evaluations more; where the numbers are too far apart to show the function,
    the answer is the pole.  With Display 'iter' the search's heading is printed
    again, and iterations keep their count;
  - an error the function raises comes out at once, but from a point across 0
    from x0 only after up to 8 more steps on the other side, and not when they
    find a zero or a pole was found; FunValCheck's error always comes at once;
  - a point of x0 where the function is 0 is a zero.  A 0 the search meets is
    one if the function isn't 0 just beside it, or if it is 0 on a stretch, as
    max(x - 1, 0) is: then x is the stretch's edge.  A function that has only
    died out to 0, as exp does far to the left, has no zero there;
  - the final interval is no longer than TolX + 2 eps |x|, or than a few
    neighboring numbers where TolX is below their distance;
  - exitflag -5 is given when abs(f(x)) keeps growing toward the change of
    sign, as at a pole; telling this can take up to 4 more evaluations, which
    funcCount counts and iterations doesn't;
  - where f clearly jumps over 0, x is no zero and exitflag is -5: the step
    there is at least a quarter of f's whole change in the neighborhood, and
    stays so down to neighboring numbers.  From one start the search goes on
    past such a jump for a zero; without one the first pole or jump is
    returned with its function value.  A step below 1/64 of that change counts
    as f's own rounding, as in a balance rounded to cents, and its place is a
    zero, exitflag 1.  In doubt an interval given answers 1; one start answers
    -5 at the x found, and the message says only that f may jump there.  The
    page says nothing of functions that aren't continuous: it calls x the
    "location of root or sign change", and -5 ("might have converged to a
    singular point") is its one flag for a doubtful x.  What can't be told:
    round(x*10)/10 - 0.25 in [0 0.5] looks like floor(x) + 0.5 in [-3 2] and
    gets -5 too; floor(x) + 0.5 in [-100 100], with many steps, gets 1; and a
    continuous f that rises within a few neighboring numbers gets -5.  In an
    interval that is short beside its numbers, as an hour around a date, each
    side is judged by its own length instead; where f shows only one constant
    on each side, or the interval holds hardly any numbers, the answer is 1.
    Telling them takes a few evaluations more, up to about a hundred at a jump
    where TolX is coarse, and may go beyond MaxFunEvals so that a small limit
    doesn't cost a zero;
  - where x0 or the function's value there is single, the points are rounded to
    single precision and stay finite in it; x has the class of x0;
  - a NaN or complex value inside the interval is an error, and so is a NaN,
    complex or infinite one at an end of the interval given, unless the other
    end is a zero;
- fminbnd's likewise: its tolerance is sqrt(eps) |x| + TolX/3, whose bound is
  the page's; x1 > x2 returns NaN (exitflag -2) without calling fun;
- fminsearch's likewise: TolX is compared with the simplex's diameter and
  TolFun with the spread of its values, and a tolerance below their rounding
  means that rounding;
- for both, a complex value is an error even with FunValCheck off; Inf is worse
  than every finite value and NaN worse than Inf, and fval is what the function
  returned at x.  Until fminbnd meets a finite value it cuts the longest gap
  between its points, until MaxIter or MaxFunEvals.  Where no finite value is found the
  exitflag is 0 and the message says so; -Inf counts as a value, the lowest;
- for all three, a tolerance of 0 is accepted and means that no tolerance of the
  person's own applies, only rounding: Sagebrush's own rule, since the solvers'
  pages say positive scalar, optimset's nonnegative scalar, and none what 0 does.  Negative, NaN and complex ones are refused.
  The messages other than the converged ones are Sagebrush's own;
- PlotFcns is refused by all three;
- lsqnonneg's likewise: a variable enters when its multiplier exceeds TolX,
  which must be positive; without TolX the bound for column j is the page's
  default with that column in place of C, times norm(d) if that is below 1, so a
  small column beside a large one, or a small d, isn't lost. The columns and d are
  scaled by powers of two. Where rounding could change a decision, the same method
  runs in exact fractions, up to 400000 multiplications. A message with "up to
  rounding" says that a better fit exists only within what rounding of the data can do,
  that it can't be held in doubles, or that the problem is too large for the exact
  way; exitflag 0 also means that the solution is too large to be given
  accurately, or that a column couldn't be used in double precision. A problem
  that is too large for the exact way from the start (m rows and n columns with
  m*n*(n+3)/2 above 400000) goes to a compiled kernel
  (lib/_packs/bounded_nnls_bvls.py), which finds the minimum to rounding whatever
  TolX is; where rounding hides whether it has, the method above decides. An
  iteration is an accepted outer step, and there is no limit on them unless
  MaxIter is set. Display 'iter', which its page does not
  list, is refused;
- quad's own rules (lib/_matlab_quadrature.py): the first three pieces are cut at
  the golden ratio, so that short periods do not fall in step with the points
  (19 evaluations at least); a piece is accepted when its two Simpson values
  differ by at most tol, or by no more than the rounding of the integral of |f|
  so far, and the function at two more points, not dyadic, agrees with the
  polynomial through the five to tol over the piece's length; the pieces are halved level by level, so the trace's rows come in that
  order; at most 100000 evaluations, then a warning; an infinite value at a
  limit is replaced by the one just inside. The counts of evaluations therefore differ from
  MATLAB's. A narrow peak between the 19 first points is missed, and about 1% of
  fast waves (hundreds of periods) at a tolerance of 1e-3 come out wrong by 10 to 100 times the
  tolerance without a warning;
- ode23's and ode45's own rules (lib/_matlab_rk.py): ode23's error estimate is 0
  for y' = L y at a step of -1/L, so where its terms cancel a second combination
  of the same stages must pass the tolerances too. An event is a change of sign
  in a step or the arrival at 0, and its time is where the value stops having
  the sign it had, also when it then stays 0 (ode15s and ode23s too); a value that
  changes sign and back within one step is not seen;
- the ODE solvers stop early only when a step must be smaller than the
  smallest one. A solution that slides along a jump of the slope, or ends
  before tspan does, can take tiny steps until the run is interrupted:
  many tiny steps in a row can also be a fast transient, after which the
  steps grow again;
- linprog's answer counts as proved when the constraints that hold x, solved
  anew in both directions, give a feasible x and multipliers whose signs all
  lie beyond the error of that solution. A value within the error counts as
  0, but only where the error is at the size of the data's own rounding;
  where the constraints nearly depend on each other it is far larger, and
  nothing is proved. The differences of the equations and of the reduced
  costs, times what they are worth, may change the cost by 1e-9 of its terms.
  Where the first attempt isn't proved, the rows, the columns and the costs
  are divided by powers of 2 near the geometric middle of their
  coefficients, since the tolerances are for coefficients near 1. Where that
  isn't proved either (the powers in a polynomial fit), the same method runs
  on integers, without rounding, from the constraints the attempt ended at:
  every double is a whole number over a power of 2. A limit on the
  iterations that the user sets is for all attempts together, and every
  exchange counts.
  From 20 variables and constraints on, the dual simplex method of a kernel
  is asked first. Its tolerance of 1e-9 is the same for data of every size, so
  its answer counts only if it is proved as above: an optimum by its
  constraints, "no point" by its multipliers, "unbounded" by a point that
  satisfies the constraints. Otherwise the attempts above decide, and the
  kernel's iterations don't count.
  Where the exact optimum, rounded to doubles, breaks a constraint by more
  than 1e-9 of the size its right side gives it, or misses the least cost by
  more than 1e-7 of it, exitflag is -9 ("Solver lost feasibility" on
  MathWorks' page), with that x, and the message says why.
  Equations that follow from the others but for the rounding of their own
  terms (one given twice, in two units) are set aside before that, and the
  answer must satisfy them within the tolerance below. Taken literally they
  leave almost no freedom, and their optimum is another corner. Where other
  constraints depend on each other so, the multipliers are so large that a
  change of the coefficients in their last places outweighs the costs. Then
  an attempt's answer counts if its own multipliers prove it to 1e-9 of the
  cost's terms; else exitflag is -9.
  Where no point satisfies the constraints exactly, one that is off by at
  most 1e-9 of the size of each constraint's terms, and by no more than 1e-7
  (ConstraintTolerance's default) unless rounding needs more, 1e-12 of that
  size, still counts; else exitflag is -2.
  So a row of tiny coefficients counts as much as any other:
  `linprog(1,-1e-13,-1e-13,[],[],0,2)` is 1, the least x with
  -1e-13 x <= -1e-13, where MATLAB R2026b prints 0, off by less than its
  absolute tolerance;
- expm of a matrix of independent blocks is taken block by block. Where a
  block of very large entries is tied to one of small ones, the small one's
  result can still lose digits, as its size sets the number of squarings;
- fminunc's first search starts with a step as long as the gradient. When
  the step it ends with is at least that long, or it finds none, and
  max(1, norm(x)) is shorter, the function is evaluated at that distance
  too, and a second search starts there if it is lower (or the first found
  no step); the lower of the two results is taken. Exit flag 1 compares
  the largest gradient component with OptimalityTolerance times that of the
  first gradient, or 1: MathWorks' fminunc example prints a measure divided
  by 1 plus the first one. From a very steep start that alone holds far
  from a minimum (exp(x) - x from 15 stopped at -4470). So where the
  gradient is above OptimalityTolerance itself, points down the slope are
  asked, x's own size away and then ten times nearer each time, down to
  StepTolerance: if the function is lower at one as the slope says, by a
  tenth of it at least, the search starts again there. MATLAB may stop
  earlier;
- where the rounding of the function's values is over a tenth of a
  difference column, lsqcurvefit's and fsolve's Jacobian takes that column
  again with a longer step (one more evaluation): a constant beside data
  near 1e8 has no effect at the usual step of 1.5e-8. Each row's value of
  the longer step counts only if it is within the rounding of the shorter
  one's; elsewhere the function's curvature has spoiled it. And lsqcurvefit
  stops with success only where a full step would lower the sum of squares
  by at most 1e-6 of it, to first order, or three small steps brought no
  more than that; else it goes on with up to three longer difference steps
  wherever rounding is over 1e-7 of a column, and with steps from the scaled
  Jacobian itself instead of J'*J. A line through six days, or six hours,
  near 738000 needs that. No longer step is taken past the limit of
  evaluations;
- quad's trace has a number format of its own, and single limits or values give
  a single result;
- integral's error test for an array-valued integrand is component by
  component, each component's error estimate against its own tolerance,
  as the page's abs(q - Q) <= max(AbsoluteTolerance,
  RelativeTolerance*abs(q)) reads for each element: a large component does
  not hide a small one's error (Octave's integral too gets the small one
  right);
- with single limits or waypoints the integrand of quad, integral, quadgk,
  integral2 and integral3 gets double points all the same (our rule: the pages
  don't say which class it gets), and the result is rounded to single at the end,
  quadgk's bound with that rounding added. quadgk then has its page's
  tolerances for single, integral its page's only ones. An end such as
  `single(4.84)` is a little above 4.84, so 1/sqrt(4.84-x) has a small imaginary part;
- integral's and quadgk's own rules: x = t/(1-t^2) for (-Inf, Inf); waypoints
  only add samples to those of the call without them (each is a place around
  which the points are dense, alike on both sides), and those outside the interval are passed over;
  a piece whose points are closer than 100 eps is not halved, and a warning comes
  only if the total then misses the tolerance; a piece with at most 256 doubles
  inside (between a limit and a waypoint next to it, for example) is sampled at each of
  them, and what the function may hide between them is part of the bound, which is
  generous there, so a right answer can come with a warning; the error bound is the sum of
  the pieces' absolute estimates, and where the limit on the intervals stops the
  work on a tail that still oscillates, the tail's value is added to it; the
  warnings' words;
- with a waypoint inside the interval, integral and quadgk examine the finished
  mesh before they accept it: the polynomials of neighbouring cells are compared at
  their common edge (not at a waypoint, where a jump is expected), and rules that
  vanish on polynomials of lower degree look for a kink inside a cell. A doubt
  goes into the error bound and the cells concerned are halved; where the limit on
  the intervals or the spacing of the doubles forbids that, the plain test
  decides. On the whole line a lone waypoint gets a short cell on each side. Without
  waypoints nothing of this happens: a step or a kink can then be missed
  (in up to about 14% of its places), and so can a pulse between the points;
- integral2's and integral3's: "auto" is the page's "iterated" method
  (integral over x of integral over y, and z), which is right more often than
  the "tiled" one, Shampine's 2-D program (2008), where the integrand has a kink
  or a jump inside; "tiled" needs finite limits. The outer integral has half of
  the tolerances and the inner ones the rest, their errors are part of the
  estimate that is tested, and their warnings are reported once. Waypoints,
  complex limits, and a Method that is not text are refused, and complex
  integrands where the kernels can't be loaded;
- `normest`'s start, its stop and its count: it is the power method. The page gives
  neither the starting vector nor what is counted. Up to a smaller size of 32 all
  unit vectors are iterated at once by squaring S'*S, until the result is within tol
  of the norm for any matrix, which is proven; the count is that of the squarings
  and the last product. Above that, two fixed vectors are iterated together, a
  fresh one is added when the estimate stands still, and the loop ends only after
  some more such steps: no proof, and a matrix with nearly equal largest singular
  values can end a little low; the count is that of the products with S. A result
  repeats. The count is Sagebrush's own. For the page's `clement(7)` it is 8, where the
  page prints 11. The estimate is never above the norm but for rounding; one stopped
  early by a loose tolerance can differ from MATLAB's.
- Data far from 1, or of very different sizes: where a square, a sum, a
  slope or a pivot leaves the range of doubles on the way to a result
  inside it, the step is done again in numbers whose exponents have no
  bounds: _Wide in lib/_matlab_numeric.py (spline, pchip, makima, interp1,
  integers of up to 2200 bits times a power of 2) and the pairs (m, e) of
  lib/_matlab_matfun._wnorm (expm, rref). Statistics scale the deviations
  from the mean, not the data; zscore (lib/_matlab_rescale.py) scales the data
  by powers of 2, the two parts of complex data each by its own. Ordinary data take the usual arithmetic, with
  the same digits as before. Equal values have deviations of exactly 0 in
  zscore (whose page asks for zeros); corrcoef gives NaN for such a variable,
  on the diagonal too (its page: "the respective row and column value is NaN").
