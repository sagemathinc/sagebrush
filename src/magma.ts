// Magma -> Python.  A lexer and recursive-descent parser for the Magma
// language, emitting Python source that runs on lib/_magma.py (Magma's
// values, printing and intrinsics, over the Sagebrush engines).  The Python
// is compiled by the usual pipeline, so Magma programs run wherever pyjs
// does: the CLI (--magma), the notebook, Node, browsers.
//
// Semantics carried over: 1-based sequences with value semantics (copied on
// assignment), sets, tuples, exact rationals, `~x` reference arguments
// (procedures return their reference arguments), multiple return values
// (first value in an expression; all printed by an expression statement),
// `:=` and `op:=`, if/for/while/repeat/case, function/procedure/func<>,
// $$ recursion, select, &op reductions, comprehensions [e : x in S | c],
// ranges [a..b by c], R<x> := ... generator names, print/printf/error/assert.

export class MagmaSyntaxError extends Error {
  /** how many statements deep the parse was when it failed (Parser.tryLhsList) */
  level = 0;
  /** verbatim: Magma's own words for this error ("User error: " + msg), not "bad syntax" */
  /** whole: a statement Magma's grammar takes, refused here (or by Magma, once it has read all of it): a session
   * drops the whole of it, blocks and all, and not just the line (Parser.blockEnd) */
  constructor(msg: string, public line: number, public col: number, public verbatim = false, public whole = false) {
    super(msg);
  }
}

/** How many syntax errors parses have raised, and how many statements they have begun, since the module was loaded:
 * a count of the parser's work on bad input, which test/magma-malformed.test.ts reads (a statement parsed again is
 * counted again). */
export const parseWork = { fails: 0, statements: 0 };

// How deeply a statement may nest, in three bounds, each refusing it at its start with TOO_DEEP in Magma's form
// (Magma 2.18-5 itself runs 5000 nested parentheses), never a host or Python error (test/magma-malformed.test.ts):
// - MAX_NESTING, the parser's one budget: every recursive step of the parse charges it (statements, expressions,
//   each sign, not, select branch and time prefix), so mixed constructs add up as the recursion does.  Measured
//   with a 250 KB JS stack, the worst step costs about 2.4 KB, so 100 steps only just fit there; a statement that
//   does overflow the stack is refused in the same words (Parser.program).
// - The generated Python, against the engine compiler, whose stack use grows with brackets and indentation
//   together: the deepest bracket nesting it compiles is about B0 - I/5 at indentation I, with B0 = 183 at
//   Node's default stack, 108 at 600 KB, 69 at 400 KB and 39 at 250 KB, and indentation is limited to about
//   99.  A statement whose Python passes MAX_PY_NEST (brackets + ceil(I/5)) or MAX_PY_BLOCKS (I) is refused:
//   it compiles with a 400 KB stack, the browser worker's measured envelope.
// - An operator chain of more than CHAIN_FLAT operators (the MATLAB translator's threshold too) is emitted flat
//   (Parser.chain), so a long sum isn't deep; MAX_OPS operators at most.  A shorter one keeps its nested Python,
//   which counts against MAX_PY_NEST like any other brackets.
export const MAX_NESTING = 100, MAX_PY_NEST = 50, MAX_PY_BLOCKS = 90, CHAIN_FLAT = 32, MAX_OPS = 2000;
export const TOO_DEEP = "this statement is nested too deeply for Sagebrush";
export const TOO_LONG = "this expression is too long for Sagebrush";

// ------------------------------------------------------------------ lexer

// (quoted: an identifier written 'like this'; bad with a message: a lexical error in Magma's words, or with whole a
// token only Sagebrush refuses: MagmaSyntaxError)
type Tok = { t: "previous" | "num" | "real" | "id" | "str" | "op" | "kw" | "bad" | "eof"; v: string; line: number; col: number; quoted?: boolean; msg?: string; whole?: boolean };

export const KEYWORDS = new Set(
  ("and or not xor eq ne lt le gt ge in notin subset notsubset cat div mod join meet diff sdiff is cmpeq cmpne " +
    "if then elif else end for to by do while repeat until break continue function procedure func proc return " +
    "case when print printf error assert true false select where forward local quit exit vprint require delete assigned " +
    "intrinsic time eval declare clear").split(" "),
);

// print x : Level, the levels Magma 2.18-5 knows (another name is its "Bad print level")
const PRINT_LEVELS = new Set(["Default", "Minimal", "Maximal", "Magma", "Hex", "Latex", "Debug"]);
// Magma 2.18-5's reserved words that this lexer reads as names (each checked: print 1 : default; is bad syntax there,
// not a bad print level)
const RESERVED_NAMES = new Set(("adj assert2 assert3 catch default exists forall fprintf freeze iload import load notadj " +
  "random read readi requirege requirerange restore save try vprintf vtime").split(" "));
// The statements among them that Sagebrush doesn't have
const STATEMENT_WORDS = new Set("assert2 assert3 fprintf freeze iload import requirege requirerange restore save".split(" "));

// What needs a value after it, and what begins none
const BINARY = new Set("if elif while until not # , := +:= -:= *:= /:= ^:= + - * / ^ = @ @@ and or xor eq ne lt le gt ge in notin subset notsubset cat div mod join meet diff sdiff cmpeq cmpne is".split(" "));
const NO_START = new Set([..."* / ^ ; , = @ @@ ) ] } @} *} *] | : :-> then do and or xor eq ne lt le gt ge in notin subset notsubset cat div mod join meet diff sdiff cmpeq cmpne is where select end".split(" "), "+:=", ":="]);

// longest first
const OPS = [":->", "@@", "+:=", "-:=", "*:=", "/:=", "^:=", ":=", "::", "..", "->", "{@", "@}", "{*", "*}", "[*", "*]", "$$", "$", "<", ">", "(", ")", "[", "]", "{", "}",
  ",", ";", ":", "|", "#", "&", "~", "+", "-", "*", "/", "^", ".", "!", "`", "@", "=", "\\"];

// A real literal's text as Python reads it: 1. as 1.0, 1.e5 as 1.0e5
function realText(t: string, real: boolean): string {
  return real ? t.replace(/\.(?=[eE]|$)/, ".0") : t;
}

// The keywords whose assignment form Magma has, x div:= 2 (Magma 2.18-5; not eq:=, cmpeq:= or subset:=)
const OPA_KW = new Set(["cat", "div", "mod", "join", "meet", "diff", "sdiff", "and", "or", "xor"]);
const OPAS = ["+:=", "-:=", "*:=", "/:=", "^:=", ...[...OPA_KW].map((k) => k + ":=")];

// After a literal zero denominator (Parser.zeroDenominator): the operators that start or bind an operand of their
// own, which Magma doesn't take as continuing the expression, and the keywords it does (Magma 2.18-5, each checked)
const ZERO_NOT_AFTER = new Set(["(", "[", "{", "{@", "{*", "[*", ".", "$", "$$", "#", "!", "@", "@@", "~", "&", "`", "\\", "::"]);
const ZERO_KW_AFTER = new Set(("eq ne lt le gt ge in notin subset notsubset cmpeq cmpne div mod and or xor join meet diff sdiff " +
  "then do to by select else where").split(" "));

const OPEN = new Set(["(", "[", "{", "{@", "{*", "[*", "<"]);
const SHUT = new Set([")", "]", "}", "@}", "*}", "*]", ">"]);

export function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0, line = 1, col = 1;
  const n = src.length;
  const adv = (k: number) => {
    for (let j = 0; j < k; j++) {
      if (src[i] === "\n") { line++; col = 1; } else col++;
      i++;
    }
  };
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { adv(1); continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") adv(1); continue; }
    if (c === "/" && src[i + 1] === "*") {
      const e = src.indexOf("*/", i + 2);
      adv((e < 0 ? n : e + 2) - i);
      continue;
    }
    const L = line, C = col;
    if (c === "$" && /[0-9]/.test(src[i + 1] ?? "")) {
      // Magma 2.18-5 reads a decimal index through 32767, even with leading zeros. The first
      // overflowing digit is its error, and a zero index is reported just after the digits.
      adv(1);
      let index = 0;
      while (i < n && /[0-9]/.test(src[i])) {
        index = index * 10 + Number(src[i]);
        if (index > 32767) break;
        adv(1);
      }
      if (!index || index > 32767) {
        out.push({ t: "bad", v: "$", line, col, msg: index ? "$ value too high" : "Illegal $0" });
      } else out.push({ t: "previous", v: "$" + index, line: L, col: C });
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < n && /[0-9]/.test(src[j])) j++;
      // hexadecimal, 0x1f (as Magma 2.18-5 reads it: ONE digit, any digit, which is ignored, then a lower-case x and
      // hexadecimal digits of either case; 1x5 is 5 too): the integer, in decimal; digits and an x that aren't one
      // (0x, 0xg, 10x5, 01x5) are Magma's "Invalid hexadecimal integer", at the x
      if (src[j] === "x") {
        let k = j + 1;
        while (k < n && /[0-9a-fA-F]/.test(src[k])) k++;
        if (j === i + 1 && k > j + 1) {
          out.push({ t: "num", v: BigInt("0x" + src.slice(j + 1, k)).toString(), line: L, col: C });
          adv(k - i);
          continue;
        }
        out.push({ t: "num", v: src.slice(i, j).replace(/^0+(?=\d)/, ""), line: L, col: C });
        adv(j - i);
        out.push({ t: "bad", v: "x", line, col, msg: "Invalid hexadecimal integer" });
        adv(1);
        continue;
      }
      let real = false;
      // a real, as Magma 2.18-5 reads it: 1.5, and 1. with no digits after the point (12., 1.e5), but not 1..5 (a
      // range); then an exponent, e or E, which must have digits after its sign (1e5, 1.5E-2): else Magma's "Real
      // literal has no digits after exponent indicator", just after the e (1e;, 1.ex)
      if (src[j] === "." && src[j + 1] !== ".") {
        real = true;
        j++;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      if (src[j] === "e" || src[j] === "E") {
        let k = j + 1;
        if (src[k] === "+" || src[k] === "-") k++;
        if (!/[0-9]/.test(src[k] ?? "")) {
          out.push({ t: real ? "real" : "num", v: realText(src.slice(i, j), real), line: L, col: C });
          adv(j + 1 - i);
          out.push({ t: "bad", v: src.slice(j + 1, k) || "e", line, col, msg: "Real literal has no digits after exponent indicator" });
          adv(k - j - 1);
          continue;
        }
        real = true;
        j = k;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      // (an integer without its leading zeros: 007 is 7 in Magma, and not a Python literal)
      out.push({ t: real ? "real" : "num", v: real ? realText(src.slice(i, j), true) : src.slice(i, j).replace(/^0+(?=\d)/, ""), line: L, col: C });
      adv(j - i);
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const w = src.slice(i, j);
      // div:= and the other keyword assignments, one token as Magma reads them (div := is its bad syntax)
      if (OPA_KW.has(w) && src.startsWith(":=", j)) {
        out.push({ t: "op", v: w + ":=", line: L, col: C });
        adv(j + 2 - i);
        continue;
      }
      out.push({ t: KEYWORDS.has(w) ? "kw" : "id", v: w, line: L, col: C });
      adv(j - i);
      continue;
    }
    if (c === "'") {
      // 'name': an identifier quoted (Magma allows any characters but a newline); one left open ends at the
      // end of its line, Magma's "Unexpected newline in literal identifier" there
      let e = i + 1;
      while (e < n && src[e] !== "'" && src[e] !== "\n") e++;
      if (src[e] !== "'") {
        adv(e - i);
        out.push({ t: "bad", v: "'", line, col, msg: "Unexpected newline in literal identifier" });
        continue;
      }
      const name = src.slice(i + 1, e);
      // (a name Python can't spell, 'a b' or '', isn't supported yet: said so, never a Python error)
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) out.push({ t: "id", v: name, line: L, col: C, quoted: true });
      else out.push({ t: "bad", v: "'", line: L, col: C, msg: `'${name}' (a literal identifier that isn't a plain name) is not supported yet`, whole: true });
      adv(e + 1 - i);
      continue;
    }
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < n && src[j] !== '"') {
        if (src[j] === "\\" && j + 1 < n) {
          const d = src[j + 1];
          s += d === "n" ? "\n" : d === "t" ? "\t" : d;
          j += 2;
        } else s += src[j++];
      }
      out.push({ t: "str", v: s, line: L, col: C });
      adv(j + 1 - i);
      continue;
    }
    // (:: is one token, as Magma's, even before =: print 1 :: 2; and a ::= 1; are bad syntax at its first colon)
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) {
      // reported by the parser when it reaches it, so that the statements
      // before it still run (Magma parses one statement at a time)
      out.push({ t: "bad", v: c, line: L, col: C });
      adv(1);
      continue;
    }
    out.push({ t: "op", v: op, line: L, col: C });
    adv(op.length);
  }
  out.push({ t: "eof", v: "", line, col });
  return out;
}

// ------------------------------------------------------------------ parser -> Python

export const PYKW = new Set(("False None True and as assert async await break class continue def del elif else except finally for from global " +
  "if import in is lambda nonlocal not or pass raise return try while with yield print exec match case type").split(" "));

// Python's builtins (CPython 3.14's): a Magma name never reaches them.  An
// unassigned ord, len, sum or list is undeclared, as in Magma, not Python's
// function or class; lib/_magma.py's _PYBUILTINS is the same list.
export const PY_BUILTINS = new Set(("ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup BlockingIOError " +
  "BrokenPipeError BufferError BytesWarning ChildProcessError ConnectionAbortedError " +
  "ConnectionError ConnectionRefusedError ConnectionResetError DeprecationWarning EOFError Ellipsis " +
  "EncodingWarning EnvironmentError Exception ExceptionGroup False FileExistsError " +
  "FileNotFoundError FloatingPointError FutureWarning GeneratorExit IOError ImportError " +
  "ImportWarning IndentationError IndexError InterruptedError IsADirectoryError KeyError " +
  "KeyboardInterrupt LookupError MemoryError ModuleNotFoundError NameError None NotADirectoryError " +
  "NotImplemented NotImplementedError OSError OverflowError PendingDeprecationWarning " +
  "PermissionError ProcessLookupError PythonFinalizationError RecursionError ReferenceError " +
  "ResourceWarning RuntimeError RuntimeWarning StopAsyncIteration StopIteration SyntaxError " +
  "SyntaxWarning SystemError SystemExit TabError TimeoutError True TypeError UnboundLocalError " +
  "UnicodeDecodeError UnicodeEncodeError UnicodeError UnicodeTranslateError UnicodeWarning " +
  "UserWarning ValueError Warning ZeroDivisionError abs aiter all anext any ascii bin bool " +
  "breakpoint bytearray bytes callable chr classmethod compile complex copyright credits delattr " +
  "dict dir divmod enumerate eval exec exit filter float format frozenset getattr globals hasattr " +
  "hash help hex id input int isinstance issubclass iter len license list locals map max memoryview " +
  "min next object oct open ord pow print property quit range repr reversed round set setattr slice " +
  "sorted staticmethod str sum super tuple type vars zip").split(" "));

/** A Magma identifier as a Python one: a "_" added to a Python keyword or builtin, a name starting _m or __, and
 * any name that ends in "_", so that no two Magma names meet (list is list_, list_ is list__); a Python name that
 * ends in "_" is a Magma name with one "_" more. */
export const pyName = (s: string) => (PYKW.has(s) || PY_BUILTINS.has(s) || s.startsWith("_m") || /^__/.test(s) || s.endsWith("_") ? s + "_" : s);
/** lib/_magma.py's _PIECES: a line for each of its modules, with a line of comment between two. */
const PIECES = [
  // 1. Making matrices and taking them apart
  "RemoveRowColumn DiagonalJoin Rows Diagonal ElementToSequence ReverseRows RowSequence Row RowSubmatrix ColumnSubmatrix ExtractBlock KroneckerProduct TensorProduct",
  // 2. Questions about a matrix and its entries
  "IsDiagonal IsUpperTriangular IsLowerTriangular IsScalar IsSingular IsInvertible IsUnipotent HasFiniteOrder IsPositiveDefinite Weight DotProduct Density",
  // 3. Kernels, images and linear systems
  "NullspaceMatrix",
  // 4. Integer matrices
  "",
  // 5. Canonical forms over a field
  "Eigenvalues FactoredCharacteristicPolynomial Eigenspace JordanForm",
  // 6. Sparse matrices and matrix algebras
  "",
  "RemoveZeroRows NumberOfNonZeroEntries Pfaffian",
  // 7. Sequences and sets
  "Rotate Undefine IsComplete IsNull IsDisjoint ExtractRep IndexedSetToSequence Isetseq SetToIndexedSet SequenceToMultiset SetToMultiset MultisetToSet Seqlist ChangeUniverse CanChangeUniverse Partition IsSubsequence Subsequences",
  // 8. Rings, residues and symbols
  "Modorder Modsqrt IsCoercible RationalReconstruction PrimitiveRoot LegendreSymbol JacobiSymbol KroneckerSymbol CarmichaelLambda Modulus Category IsCommutative IsField IsEuclideanDomain IsDomain IsPID IsUFD IsZeroDivisor IsFinite ModByPowerOf2",
  // 9. Integers
  "ContinuedFraction Convergents FactorizationToInteger Facint IsPower Iroot IsIntegral IsSquarefree Squarefree PrimeBasis ExactQuotient BestApproximation Conjugate AbsoluteValue ShiftLeft ShiftRight BitwiseAnd BitwiseOr BitwiseXor Ilog2 Ilog IsCoprime",
  // 10. Counting numbers
  "Partitions NumberOfPartitions Bernoulli BernoulliNumber Multinomial StirlingFirst StirlingSecond EulerianNumber Catalan Bell HarmonicNumber",
  // F. Permutation groups
  "Centralizer IsSpecial IsExtraSpecial IsSharplyTransitive",
  // Strings, sets and integers
  "IntegerToSequence SequenceToInteger Lucas TupleToList Tuplist Isetset",
  "RootNumber AnalyticRank HasComplexMultiplication IsPartition NumberOfStandardTableaux",
  // A. Real functions and complex components
  "Sin Cos Tan Sec Cosec Cot Arcsin Arccos Arctan Sinh Cosh Tanh Argsinh Argcosh Argtanh Erf Erfc AGM Re Im GetDefaultRealField",
  "AbsoluteDegree AbsoluteDiscriminant IsTotallyReal EquationOrder RamificationDegree InertiaDegree IsRamified IsUnramified IsTotallyRamified IsInert IsSplit",
  // 11. Finite fields
  "AbsoluteTrace AbsoluteNorm Frobenius IsPrimeField One IsIdempotent",
  // E. Linear codes
  "LinearCode Dual Length MinimumDistance MinimumWeight IsSelfDual IsSelfOrthogonal IsMDS",
  // Precision and series
  "AbsolutePrecision RelativePrecision Reversion Composition",
].join(" ");
/** The intrinsics whose errors Magma points at the "(" of the failing call
 * (lib/_magma.py's _CALL_POS_NAMES, which a test keeps equal): their calls
 * are emitted as _m._call(line, col, f, args), so that a repeated or
 * nested call is told apart (the position two arguments, not a tuple: a
 * nested call's brackets are those of a plain one, against MAX_PY_NEST). */
export const CALL_POS = new Set((PIECES + " " + "SetVerbose GetVerbose IsVerbose AssociativeArray Keys IsDefined IsEmpty Universe Remove " +
  "GL GeneralLinearGroup SL SpecialLinearGroup AlternatingGroup Centre CommutatorSubgroup Core CosetAction CosetImage CosetKernel Cycle CycleDecomposition CycleStructure " +
  "DerivedLength DerivedSeries Fix GeneratorsSequence GSet IsAlternating IsAltsym IsCyclic IsElementaryAbelian IsNormal IsPerfect " +
  "IsRegular IsSemiregular IsSimple IsSoluble IsTrivial LowerCentralSeries NilpotencyClass NormalClosure NumberOfGenerators RightTransversal " +
  "ChiefSeries CompositionSeries FittingSubgroup FrattiniSubgroup MinimalNormalSubgroups pCore Radical Socle SolubleRadical SolvableRadical Sylow UpperCentralSeries " +
  "SolubleResidual Transitivity Transversal WreathProduct Exponent FactoredOrder IsNilpotent Rep Representative Support " +
  "AbelianInvariants BaseChange BaseExtend bInvariants cInvariants Curve EllipticCurve Id Invariants IsIdentity EllipticCurveFromjInvariant EllipticCurveWithjInvariant IsEllipticCurve IsId IsIsogenous IsOrder IsOrdinary IsPoint IsSupersingular Points QuadraticTwist RationalPoints Scheme WeilPairing " +
  "aInvariants jInvariant " +
  "BadPrimes CharacterTable DerivedGroup Genus HammingCode InnerProduct MinimalModel WeightDistribution Alt Append Center ChangeRing CharacteristicPolynomial Classes Coefficients Coercion ConjugacyClasses CyclicGroup DefiningPolynomial Derivative DerivedSubgroup DirectProduct Embed Exclude Random " +
  "FiniteField GF GaloisField Generator Identity Include Insert Integral IsAbelian IsSolvable IsSubfield IsTransitive IsZero MinimalPolynomial Ngens Norm " +
  "NthPrime PrimesInInterval PrimesUpTo Remove " +
  "Coefficient Exp Pi Precision " +
  "Abs DivisorSigma Floor Gamma0 IsPrime Seqint " +
  "Index Normalise Normalize Normalizer NormalSubgroups Numerator Orbit Orbits PrimeField Rank Root Roots RootsInSplittingField Solution SquarefreeFactorization " +
  "Stabiliser Stabilizer Submatrix Subsets Subgroups SylowSubgroup Sym SymmetricGroup Trace Vector Resultant Xgcd XGCD ExtendedGreatestCommonDivisor Valuation Determinant Factorization Factorisation Matrix Divisors " +
  "IdentityMatrix ZeroMatrix ScalarMatrix DiagonalMatrix MatrixRing MatrixAlgebra HorizontalJoin VerticalJoin " +
  "DirectSum InsertBlock BlockMatrix IsSymmetric Minors Adjoint IsConsistent " +
  "ModularSymbols Newforms Polynomial PolynomialRing RSpace DihedralGroup NumberOfClasses Nclasses Evaluate NumberField IsSquare IsUnit Sqrt" +
  " MaximalOrder Signature IntegralBasis ClassNumber ClassGroup UnitGroup Regulator UnitRank Decomposition " +
  "Sort ParallelSort Prune Exclude SwapRows SwapColumns AddRow AddColumn MultiplyRow MultiplyColumn RemoveRow RemoveColumn " +
  "LeadingMonomial Content PrimitivePart ContentAndPrimitivePart Contpp HasRoot IsMonic Reductum TrailingTerm TrailingCoefficient Exponents Support SquarefreePart IsDivisibleBy " +
  "Interpolation ChebyshevT ChebyshevFirst ChebyshevU ChebyshevSecond HermitePolynomial LegendrePolynomial LaguerrePolynomial GegenbauerPolynomial BernoulliPolynomial DicksonFirst DicksonSecond CyclotomicPolynomial SwinnertonDyerPolynomial BaseRing CoefficientRing Denominator Terms Monomials Degree").split(" ").filter((w) => w));
/** The Magma name of a Python name made by pyName. */
const magmaName = (py: string) => (py.endsWith("_") && pyName(py.slice(0, -1)) === py ? py.slice(0, -1) : py);

/** Whether Python lines nest past what the engine compiles (MAX_PY_NEST, MAX_PY_BLOCKS): on each line, its
 * indentation I (4 spaces a level), and its brackets (strings skipped) plus ceil(I/5). */
export function tooDeep(lines: string[]): boolean {
  for (const line of lines.join("\n").split("\n")) {
    const level = (line.length - line.trimStart().length) / 4;
    if (level > MAX_PY_BLOCKS) return true;
    const room = MAX_PY_NEST - Math.ceil(level / 5);
    let depth = 0;
    for (let k = 0; k < line.length; k++) {
      const c = line[k];
      if (c === '"' || c === "'") {
        // (to the string's end: a backslash escapes the next character)
        for (k++; k < line.length && line[k] !== c; k++) if (line[k] === "\\") k++;
      } else if (c === "(" || c === "[" || c === "{") {
        if (++depth > room) return true;
      } else if (c === ")" || c === "]" || c === "}") depth--;
    }
  }
  return false;
}

/** An optional parameter whose default is read later: where its default's tokens start and end, and its name's token. */
type Later = { name: string; at: number; end: number; tok: Tok };

interface Fn {
  name: string; // the Python function's name
  refs: string[]; // reference (~) parameters, returned by a procedure
  procedure: boolean;
  depth: number; // the scope depth (capturing) of its body, outside the rules and func< >s in it
  timers?: number; // the time and vtime statements in its body that the parser is in (timed)
}

/** The deepest bracket nesting of generated Python code, outside its string literals. */
export function bracketDepth(code: string): number {
  let depth = 0, deepest = 0, quote = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[" || c === "{") deepest = Math.max(deepest, ++depth);
    else if (c === ")" || c === "]" || c === "}") depth--;
  }
  return deepest;
}

class Parser {
  private i = 0;
  private out: string[] = [];
  private ind = "";
  private tmp = 0;
  private fns: Fn[] = [];
  private hoisted: string[][] = []; // definitions to emit before the current statement
  // a statement Magma rejects before running it ("User error: ..."): the
  // first such error of the current top-level statement
  private rejected: { line: number; col: number; msg: string } | null = null;

  reject(t: Tok, msg: string) {
    if (!this.rejected) this.rejected = { line: t.line, col: t.col, msg };
  }

  constructor(private toks: Tok[], private filename: string, private src = "", private recover: Recover | null = null) {
    // the names a witness of exists(t){ } or forall(t){ } may unassign
    // (Magma unassigns them when there is no witness): their reads check
    for (let k = 0; k + 2 < toks.length; k++) {
      if ((toks[k].v !== "exists" && toks[k].v !== "forall") || toks[k].t !== "id" || toks[k + 1].v !== "(") continue;
      let q = k + 2;
      const names: string[] = [];
      while (toks[q]?.t === "id" && (toks[q + 1]?.v === "," || toks[q + 1]?.v === ")")) {
        names.push(toks[q].v);
        q += 2;
        if (toks[q - 1].v === ")") break;
      }
      if (toks[q - 1]?.v === ")" && toks[q]?.v === "{") names.forEach((n) => this.witnesses.add(n));
    }
    toks.forEach((t, k) => {
      if (t.t === "id" && (toks[k - 1]?.v === "~" || toks[k + 1]?.v === "cat:=")) this.grown.add(t.v);
      if (t.v === "cat:=") this.grown.add(toks[pathHead(toks, k - 1)]?.v ?? "");
    });
  }
  private witnesses = new Set<string>();
  // the names this input passes by reference, takes as references or gives cat:=, or a part of which: Append(~S, x),
  // S cat:= T and S[1] cat:= T write into S's own sequence (or its part's) in place while nothing else holds it, so that a read of S that may keep it says so (_m._read)
  private grown = new Set<string>();
  // the code of each such copy of an element (_m._elt), and the element's own, for an operator that only looks at it
  private parts = new Map<string, string>();
  private look(e: string): string { return this.parts.get(e) ?? e; }
  /** Whether the value of the name just read, t, may be kept by what reads it: not by S[i], S`a, S(x), #S, IsEmpty(S), nor by
   * x in S as a condition (in a loop or a set it is what is run through). */
  private keeps(t: Tok): boolean {
    const back = (k: number) => this.toks[this.i - 1 - k]?.v, next = this.peek().v;
    if (next === "[" || next === "(" || next === "`" || back(1) === "#") return false;
    if ((back(1) === "in" || back(1) === "notin") && ["then", "and", "or", ")", "select"].includes(next)) return false;
    return !(back(1) === "(" && back(2) === "IsEmpty" && !this.bound("IsEmpty"));
  }
  // the witnesses a top-level statement assigns (with no witness, unassigns):
  // unbound when it ends, so that later cells, compiled on their own, don't
  // read the no-value marker (CORR-39D-1)
  private topWitnesses: string[] = [];
  // Each statement or function with collection loops owns a stack of iterators. Its existing try block
  // closes any left by a return or error, without costing another indentation level for every nested loop.
  private hasIterators = false;
  private sharedSets = 0; // the sets of for x, y in S being parsed, one in another (sharedSet)
  /** Whether the top-level statement has a for loop outside functions. */
  topLoops = false;
  /** the factories (lambdaSafe) made in each func< > being parsed, innermost last */
  private facs: string[][] = [];

  // -------- tokens
  peek(k = 0) { return this.toks[this.i + k]; }
  at(v: string, k = 0) { const t = this.peek(k); return (t.t === "op" || t.t === "kw") && t.v === v; }
  // (never past eof, the last token: a parse that reads on at the end of the input reads eof again)
  // (and never past a lexical error: consuming one is Magma's error, in its words, there; so no parse reads on past a
  // bad token, as fail() relies on)
  next() { const t = this.peek(); if (t.t === "bad" && t.msg) this.fail(t.msg, t); if (this.i < this.toks.length - 1) this.i++; return t; }
  eat(v: string) { if (this.at(v)) { this.i++; return true; } return false; }
  expect(v: string) {
    const t = this.peek();
    // A statement's ';' may be left off at the end of the input or of a line
    // (a notebook cell `a := 10`), as long as what follows cannot continue
    // the statement: the parse has already stopped before it.  Not in
    // Magma's own input, a session or a file: there it is Magma's bad syntax
    // (`x := 12` then `34;` on the next line, Handbook H1E19).
    if (v === ";" && this.recover === null && !this.at(v) && (t.t === "eof" || (this.i > 0 && t.line > this.toks[this.i - 1].line))) return t;
    if (!this.at(v)) this.fail(`expected '${v}' but found ${t.t === "eof" ? "end of input" : `'${t.v}'`}`);
    this.i++;
    return t;
  }
  fail(msg: string, t = this.peek(), whole = false): never {
    // (every ordinary syntax error is raised here, stamped with its statement level for tryLhsList; elsewhere only an
    // error in Magma's words, which nothing parses again: test/magma-malformed.test.ts checks the source)
    // (the failing token a lexical error: Magma reports that, in its words.  Only that token: no parse consumes a bad
    // token without failing at it (next() refuses to), and a lexical error just past the failing token is Magma's
    // "bad syntax" at the failing one, as its parser stops before reading on: `for not 'abc` is bad syntax at `not`)
    parseWork.fails++;
    const e = t.t === "bad" && t.msg ? new MagmaSyntaxError(t.msg, t.line, t.col, true, t.whole) : new MagmaSyntaxError(msg, t.line, t.col, false, whole);
    e.level = this.stmtLevel;
    throw e;
  }
  // (the first token of the top-level statement being parsed, and how deep the parse is inside it)
  private stmtFrom = 0;
  private depth = 0;
  // (how many statements deep the parse is: an error inside a statement nested in an assignment target is that
  // statement's, which the target's fallback to an expression would only meet again)
  private stmtLevel = 0;
  /** f() one step deeper in the parser's budget (MAX_NESTING), given back when f returns or throws: every cycle of
   * the parse's recursion passes through here (test/magma-malformed.test.ts checks the call graph), so a statement
   * past the budget is refused at its start, before the host's stack can overflow */
  deeper<R>(f: () => R): R {
    if (++this.depth > MAX_NESTING) {
      this.depth--;
      this.refuse(TOO_DEEP);
    }
    try {
      return f();
    } finally {
      this.depth--;
    }
  }
  /** The parser's fields, and how long its lists are, at the start of a top-level statement. */
  private state(): [string, unknown, number][] {
    return Object.entries(this).map(([k, v]) => [k, v, Array.isArray(v) ? v.length : 0]);
  }
  /** Back to that state, but for the place in the text and the bindings to undo: the host's stack may run out anywhere,
   * between a scope's opening and the try that closes it too. */
  private asBefore(before: [string, unknown, number][]) {
    for (const [k, v, n] of before) {
      if (k === "i" || k === "bindJournal") continue;
      (this as unknown as Record<string, unknown>)[k] = v;
      if (Array.isArray(v) && v.length > n) v.length = n;
    }
  }
  /** the top-level statement refused, at its start, in Magma's form */
  refuse(msg: string): never {
    const t = this.toks[this.stmtFrom];
    throw new MagmaSyntaxError(msg, t.line, t.col, true, true);
  }

  /** A chain of binary operators at one precedence, first op r op r ..., built left to right as Magma evaluates
   * it.  Up to CHAIN_FLAT operators, each step nests its operator's code around the one before (nest); a longer
   * chain is one flat _m._chain(first, op, lambda: r, pos, ...), each right operand evaluated when its step is
   * reached, so the Python stays shallow however long the chain.  A right operand that binds names (a quantifier's
   * witnesses, :=) keeps its step nested, as a lambda would make them its own, and the runs of steps between such
   * operands are flat chains (the first operand is no lambda's): decided from the parse, the quantifiers with
   * witnesses recorded while the step's operand was parsed (from its w to the next step's, witnessDepths) at this
   * scope depth, never from the code's text (a ":=" in a string literal binds nothing).  One exception keeps the form
   * the code's text gave before (a ":=" in it, a string's too): a chain with a call among its operands, whose
   * flat form would cost the call two Python frames (_chain's and the operand's lambda), so a recursion through
   * it goes no less deep than before (callsParsed), unless that nested form alone passes the Python's bound
   * (MAX_PY_NEST at this indentation, which tooDeep would refuse): then the runs above.  At most MAX_OPS operators. */
  chain(first: string, steps: { nest: (l: string) => string; op: string; r: string; pos: string; w: number }[], mark: ChainMark, depth = 0): string {
    if (steps.length > MAX_OPS) this.refuse(TOO_LONG);
    // (depth: the operands' own bracket depth, which a nested chain adds to: setExpr; one step stays nested, as
    // flat it is no shallower and its lambda costs a recursive function's stack; w: the witnesses parsed before the
    // step's operand)
    const callsText = this.callsParsed > mark.c && (first.includes(":=") || steps.some((s) => s.r.includes(":=")));
    if (steps.length <= 1 || steps.length + depth <= CHAIN_FLAT) return steps.reduce((l, s) => s.nest(l), first);
    if (callsText) {
      const nested = steps.reduce((l, s) => s.nest(l), first);
      if (bracketDepth(nested) <= MAX_PY_NEST - Math.ceil(this.ind.length / 4 / 5)) return nested;
    }
    const binds = (k: number) => this.witnessDepths.slice(steps[k].w, steps[k + 1]?.w).some((d) => d === this.capturing);
    let out = first, run: typeof steps = [];
    const flush = () => {
      out = run.length <= 1 ? run.reduce((l, s) => s.nest(l), out) : `_m._chain(${out}, ${run.map((s) => `${s.op}, lambda: ${s.r}, ${s.pos}`).join(", ")})`;
      run = [];
    };
    steps.forEach((s, k) => {
      if (!binds(k)) return void run.push(s);
      flush();
      out = s.nest(out);
    });
    flush();
    return out;
  }
  /** The values of a call kept in _mt0 while use() writes them into variables, and given back after that: the name would
   * keep them when the variables have others.  One name for all, and a try's handler clears it too, as an error in
   * use() leaves it. */
  held(code: string, use: () => void) {
    this.emit(`_mt0 = ${code}`);
    use();
    this.emit("_mt0 = None");
    this.holds = true;
  }
  private holds = false;
  ident() {
    const t = this.next();
    if (t.t !== "id") this.fail(`expected an identifier but found '${t.v}'`, t);
    return t.v;
  }
  fresh(base = "_mt") { return `${base}${++this.tmp}`; }

  /** A construct of Magma's that Sagebrush's parser doesn't have, among
   * the tokens of a statement up to its syntax error, and where: said
   * "not supported yet" rather than "bad syntax", which would say the code
   * is wrong (the coverage run's 254 Handbook programs). */
  unsupported(from: number, to: number): { name: string; tok: Tok } | null {
    const T = this.toks, end = Math.min(to + 1, T.length - 1);
    const next = (a: Tok, b: Tok) => b.line === a.line && b.col === a.col + a.v.length;
    const starts = this.statementStarts(from), begins = (k: number) => starts(k) === k;
    for (let k = from; k <= end; k++) {
      const a = T[k], b = T[k + 1] ?? a, c = T[k + 2] ?? b;
      const found = (name: string) => ({ name, tok: a });
      if (a.t === "id" && b.v === "<" && c.v === "[") return found(`${a.v}<[...]> (generator names in a sequence)`);
      if (!a.quoted && a.t === "id" && STATEMENT_WORDS.has(a.v) && begins(k) && !NO_START.has(b.v)) return found(a.v);
      if ((a.v === "adj" || a.v === "notadj") && a.t === "id" && !a.quoted && k > from && k <= to) return found(a.v);
      if (a.v === "load" && a.t === "id" && !a.quoted && !(b.t === "op" && NO_START.has(b.v)) && (k === from || k < to)) return found("load (Magma's library files)");
      if (a.v === "." && (b.v === "-" || b.v === "<") && k > from && T[k - 1].t === "id") return found(b.v === "-" ? `${T[k - 1].v}.-1 (a generator's inverse by its index)` : `${T[k - 1].v}.<...> (an element by its indices)`);
      // (an = after the syntax error isn't what failed: a ::= 1 is bad syntax at the ::)
      if (a.v === "=" && a.t === "op" && k <= to) return found("= (an equation, as in a relation)");
      if (a.v === "^" && b.v === "^" && next(a, b)) return found("a^^n (a multiplicity in a multiset)");
      // (x: Magma as a statement of its own, which Magma prints; anywhere else, x := 1 : Magma, : : Magma, it's bad syntax;
      // a name that isn't a level there is Magma's "Bad print level" at it, a reserved word its bad syntax)
      if (a.v === ":" && b.t === "id" && c.v === ";" && this.levelStatement(starts(k), k)) {
        if (PRINT_LEVELS.has(b.v)) return found(`x: ${b.v} (a printing level)`);
        const said = { name: "", tok: b, verbatim: RESERVED_NAMES.has(b.v) ? "bad syntax" : `Bad print level "${b.v}"` };
        return said;
      }
      if (a.v === "eval" && a.t === "kw") return found("eval");
      if (a.v === ".." && b.v === "." && next(a, b)) return found("... (a function with a variable number of arguments)");
      if (a.v === "case" && b.v === "<") return found("case< ... >");
      if (a.v === "random" && a.t === "id" && b.v === "{" && b.t === "op") return found("random{ ... }");
      if (a.v === "." && b.t === "id" && k > from && (T[k - 1].t === "id" || T[k - 1].v === ")" || T[k - 1].v === "]")) return found(`${T[k - 1].v}.${b.v} (a generator by a variable's index)`);
      if (a.v === "!" && b.v === "!" && next(a, b)) return found("!! (a coercion that may change the structure)");
      if (a.v === "\\" && b.line > a.line) return found("\\ (a line continued)");
    }
    return null;
  }

  /** Where the statement that token k is in starts, inside the blocks of the one at from: past their headers, case
   * labels and parameters. To be asked for increasing k (one walk over the tokens for all of them). */
  statementStarts(from: number): (k: number) => number {
    const T = this.toks;
    let q = from;
    const past = (i: number, close: string) => {
      for (let depth = 0, j = i; T[j].t !== "eof" && T[j].v !== ";"; j++) {
        if (T[j].t !== "op") continue;
        if (depth === 0 && T[j].v === close) return j + 1;
        if ("([{".includes(T[j].v[0])) depth++;
        else if (")]}".includes(T[j].v[T[j].v.length - 1])) depth--;
        if (depth === 0 && T[j].v === close) return j + 1;
      }
      return from;
    };
    return (k) => {
      for (; q < k; q++) {
        const t = T[q], start = q === from;
        if (t.v === ";" && t.t === "op" || t.t === "kw" && ["then", "do", "else", "repeat"].includes(t.v) || t.t === "id" && !t.quoted && t.v === "try" && start) from = q + 1;
        else if (start && t.t === "id" && !t.quoted && t.v === "catch") from = q + 2;
        else if (t.t === "kw" && (t.v === "function" || t.v === "procedure")) from = past(q + 1, ")");
        else if (start && t.t === "kw" && (t.v === "when" || t.v === "case")) from = past(q + 1, ":");
        else if (start && t.v === ":" && T[q - 1]?.v === "else") from = q + 1;
        if (from > q + 1) q = from - 1;
      }
      return from;
    };
  }

  /** Whether the tokens [from, k) are an expression statement's value, as in Magma's x : Magma; (not a print, an
   * assignment or anything inside brackets). */
  levelStatement(from: number, k: number): boolean {
    const T = this.toks;
    // (a statement that a keyword begins takes no level: return 1 : Magma; is bad syntax, as in Magma)
    if (T[from].t === "kw" && ["print", "printf", "vprint", "return", "assert", "error", "delete", "require"].includes(T[from].v)) return false;
    let depth = 0;
    for (let q = from; q < k; q++) {
      if ("([{<".includes(T[q].v) || T[q].v === "{@" || T[q].v === "{*" || T[q].v === "[*") depth++;
      else if (")]}>".includes(T[q].v) || T[q].v === "@}" || T[q].v === "*}" || T[q].v === "*]") depth--;
      else if (depth === 0 && (T[q].v === ":=" || T[q].v === ":")) return false;
    }
    return depth === 0;
  }

  // The loops being parsed, innermost last (a function's body starts its
  // own): for `break x` / `continue x`, which leave or go on with the for
  // loop of x through the loops inside it.  Such a jump sets
  // _mlb = (target, 0 | 1) and breaks; after each loop it passes, the loop
  // around it breaks again, until the target's body, which takes it
  // (break, or continue).  `escapes`: the targets outside a loop that a jump
  // inside it is going to; `target`: whether a jump goes to this loop (it
  // then starts with _mlb = None); `goesOn`: whether a plain continue goes on with it.
  loops: { v: string | null; id: number; mark: number; ind: string; escapes: Set<number>; target: boolean; goesOn: boolean; timers: number }[] = [];
  loopIds = 0;
  // The variables of the for loops whose bodies are being parsed (enterBody), innermost last (a function's body
  // starts its own), each with its Python name: a loop's variable is the loop's own, so that a parameter, a reference
  // one too, or a local of the same name keeps its value through it.
  loopVars: { own: { name: string; py: string; error?: boolean }[]; scope: MagmaBindings; before: (MagmaBinding | undefined)[]; u0: number }[] = [];
  /** Magma's rejection of a write to a for loop's variable inside the loop.  (An error's variable, catch e, may be
   * assigned in its statements: ownTarget.  Other ways to bind it there are refused.) */
  loopWrite(name: string, tok: { line: number; col: number }, msg = `Bad use of identifier '${magmaName(name)}'`) {
    const own = this.loopVars.flatMap((b) => b.own).findLast((v) => v.name === name);
    if (own?.error) {
      if (own.py !== own.name) this.refuse(`binding the error variable '${magmaName(name)}' this way in its catch is not supported yet`);
      return;
    }
    if (this.loopVars.some((b) => b.own.some((v) => v.name === name))) this.reject(tok as Tok, msg);
  }
  /** The Python name of the error's variable `name` of a catch around this place, if it is one. */
  errorVar(name: string): string | undefined {
    const own = this.loopVars.flatMap((b) => b.own).findLast((v) => v.name === name);
    return own?.error ? own.py : undefined;
  }
  // (after: emitted once the loop is left, before a jump to a loop around it goes on)
  loop(v: string | null, emitHead: () => void, body: () => void, after?: () => void) {
    const L = { v, id: ++this.loopIds, mark: this.out.length, ind: this.ind, escapes: new Set<number>(), target: false, goesOn: false, timers: 0 };
    emitHead();
    this.loops.push(L);
    try {
      body();
    } finally {
      this.loops.pop();
    }
    after?.();
    if (L.escapes.size) {
      // (in the body of the loop around this one)
      const P = this.loops[this.loops.length - 1];
      for (const [k, word] of [[0, "break"], [1, "continue"]] as [number, string][]) {
        if (!L.escapes.has(P.id)) break;
        this.emit(`if _mlb == (${P.id}, ${k}):`);
        this.block(() => { this.emit("_mlb = None"); this.leaveTimers(P); this.emit(word); });
      }
      const further = [...L.escapes].filter((t) => t !== P.id);
      if (further.length) {
        this.emit("if _mlb is not None:");
        this.block(() => { this.leaveTimers(P); this.emit("break"); });
        for (const t of further) P.escapes.add(t);
      }
    }
    if (L.target) this.out.splice(L.mark, 0, L.ind + "_mlb = None");
  }
  /** break; continue; break x; continue x (x a for loop's variable). */
  jump(word: "break" | "continue") {
    const w = this.next();
    if (this.peek().t !== "id") {
      this.expect(";");
      // (outside a loop, or in a function's body outside its loops: Magma rejects the statement, in its words)
      if (!this.loops.length) this.reject(w, `A '${word}' can only be used inside a loop`);
      else {
        if (word === "continue") this.loops[this.loops.length - 1].goesOn = true;
        this.leaveTimers(this.loops[this.loops.length - 1]);
        this.emit(word);
      }
      return;
    }
    const t = this.next();
    this.expect(";");
    // (outside any loop, break x is rejected as break is, in Magma's words)
    if (!this.loops.length) {
      this.reject(w, `A '${word}' can only be used inside a loop`);
      return;
    }
    const v = pyName(t.v);
    let j = this.loops.length - 1;
    while (j >= 0 && this.loops[j].v !== v) j--;
    if (j < 0) {
      this.reject(w, `Cannot do (${word} ${t.v}) since '${t.v}' is not a loop variable`);
      this.emit(word);
      return;
    }
    if (j === this.loops.length - 1) {
      this.leaveTimers(this.loops[j]);
      this.emit(word);
      return;
    }
    const T = this.loops[j];
    T.target = true;
    this.loops[this.loops.length - 1].escapes.add(T.id);
    this.emit(`_mlb = (${T.id}, ${word === "break" ? 0 : 1})`);
    this.leaveTimers(this.loops[this.loops.length - 1]);
    this.emit("break");
  }

  /** Before a jump out of the body of the loop L, or on to its next round: the time and vtime statements there that it
   * leaves end, and print their times, as in Magma (so does a return: returnStmt; an error ends them without). */
  leaveTimers(L: { timers: number }) {
    for (let k = 0; k < L.timers; k++) this.emit("_m._time_end()");
  }

  /** The statement of a time or vtime, whose start is emitted. */
  timed() {
    // (Magma's grammar has no time within a time)
    if (this.atWord("vtime") || (this.peek().t === "kw" && this.peek().v === "time")) this.fail("bad syntax");
    const L = this.loops[this.loops.length - 1], fn = this.fns[this.fns.length - 1];
    if (L) L.timers++;
    if (fn) fn.timers = (fn.timers ?? 0) + 1;
    this.deeper(() => this.stmt());
    if (L) L.timers--;
    if (fn) fn.timers!--;
    this.emit("_m._time_end()");
  }

  // -------- output
  emit(line: string) { this.out.push(this.ind + line); }
  block(f: () => void) {
    const saved = this.ind;
    this.ind += "    ";
    const n = this.out.length;
    f();
    if (this.out.length === n) this.emit("pass");
    this.ind = saved;
  }

  // Where a refused statement ends. The parse can have failed before it even reached a block's body (for x, y ...,
  // try ... catch), so the tokens are walked from the statement's start, anonymous functions among them. A semicolon
  // ends the statement only outside all blocks. null: no block, so ordinary line recovery. -1: still waiting for the
  // end at the prompt. A token: Magma's own bad syntax there (a wrong terminator, an unbalanced bracket), which ends
  // the statement for Magma as well.  all: a statement refused for its size, which ends at its own semicolon, on whatever
  // line, also when no block has begun yet where the parse stopped.
  blockEnd(all = false): number | Tok | null {
    // (what begins no value, after an operator that needs one)
    const bad = (a: Tok, b: Tok) => a.t !== "id" && a.t !== "str" && BINARY.has(a.v) && b.t !== "id" && b.t !== "str" && NO_START.has(b.v) && !(a.v === "^" && b.v === "^");
    const VALUE = new Set(["id", "num", "real", "str", "true", "false", "not", "assigned"]);
    const CLOSES: Record<string, string> = { ")": "(", "]": "[", "}": "{", "@}": "{@", "*}": "{*", "*]": "[*" };
    // (base: how many brackets were open where the block began, which it can't close; "<" and ">" are never reported as
    // unbalanced, as in hom< G -> H | ... > the first ">" closes nothing)
    const blocks: { t: Tok; base: number }[] = [], brackets: number[] = [];
    const definition = (t: Tok) => t?.t === "kw" && (t.v === "function" || t.v === "procedure");
    const inBracket = () => brackets.slice(blocks[blocks.length - 1]?.base ?? 0).some((q) => this.toks[q].v !== "<");
    let compound = false, start = true, label = -1, timed = false;
    // Whether the ":" at k ends a case label: not a parameter's inside (...) or <... : a := b>.
    const labelEnds = (k: number) => {
      if (brackets.length <= label) return true;
      if (brackets.slice(label).some((q) => this.toks[q].v !== "<")) return false;
      let q = k + 1;
      while (this.toks[q].t !== "eof" && this.toks[q].v !== ";" && this.toks[q].v !== ">") q++;
      return this.toks[q].v !== ">";
    };
    for (let k = this.stmtFrom; k < this.toks.length - 1; k++) {
      const t = this.toks[k], open = blocks[blocks.length - 1]?.t;
      if (!compound && !all && k > this.stmtFrom && k >= this.i) return null;
      if (compound && k >= this.i && bad(t, this.toks[k + 1])) return this.toks[k + 1];
      const statement = start;
      start = false;
      if (t.t === "op") {
        if (t.v === ";") {
          if (compound && inBracket()) return t;
          if (!open) return compound || all ? k + 1 : null;
          brackets.length = blocks[blocks.length - 1].base;
          label = -1;
          start = true;
        } else if (t.v === ":" && ((open?.v === "case" && label >= 0 && labelEnds(k)) || timed)) {
          brackets.length = Math.min(brackets.length, Math.max(label, blocks[blocks.length - 1]?.base ?? 0));
          label = -1;
          timed = false;
          start = true;
        } else if (["(", "[", "{", "{@", "{*", "[*", "<"].includes(t.v)) brackets.push(k);
        else if (t.v === ">") {
          if (brackets.length && this.toks[brackets[brackets.length - 1]].v === "<") brackets.pop();
        } else if (CLOSES[t.v]) {
          while (brackets.length && this.toks[brackets[brackets.length - 1]].v === "<") brackets.pop();
          const base = blocks[blocks.length - 1]?.base ?? 0;
          if (brackets.length <= base || this.toks[brackets[brackets.length - 1]].v !== CLOSES[t.v]) return compound ? t : null;
          const i = brackets.pop()!;
          // The first statement after a definition's parameter list.
          if (t.v === ")" && open && definition(open)) start = this.toks[i - 1] === open || this.toks[i - 2] === open;
        } else if (t.v === "|" && open?.v === "case") {
          // Only a statement beginning with case <...> is ambiguous. A
          // case<...> in an expression never opened a block in the first place.
          const i = brackets[brackets.length - 1];
          if (i !== undefined && this.toks[i - 1] === open && this.toks[i].v === "<") {
            blocks.pop();
            label = -1;
            if (!blocks.length) compound = false;
          }
        }
      } else if (t.t === "kw" && t.v === "end") {
        if (!open) return null;
        if (open.v === "repeat" || inBracket()) return t;
        const word = this.toks[++k];
        if (word.t === "eof") return -1;
        if (word.quoted || word.v !== open.v || (word.t !== "kw" && word.v !== "try")) return word;
        brackets.length = blocks.pop()!.base;
      } else if (statement && t.t === "id" && !t.quoted && !RESERVED_NAMES.has(t.v) && VALUE.has(this.toks[k + 1].t === "kw" ? this.toks[k + 1].v : this.toks[k + 1].t)) {
        return this.toks[k + 1]; // (elsif x ...: a name and then a value begins no statement)
      } else if (t.t === "kw" && (t.v === "then" || t.v === "do")) {
        if (inBracket()) return t;
        start = true;
      } else if (t.t === "kw" && t.v === "until" && statement) {
        if (open?.v !== "repeat") return t;
        brackets.length = blocks.pop()!.base;
      } else if (t.t === "kw" && t.v === "when" && statement) {
        if (open?.v !== "case") return t;
        label = brackets.length;
      } else if (t.t === "kw" && (t.v === "else" || t.v === "elif") && statement) {
        if (open?.v !== "if" && (open?.v !== "case" || t.v === "elif")) return open ? t : null;
        start = t.v === "else";
        if (open.v === "case") label = brackets.length; // (else: or else)
      } else if (t.t === "kw" && t.v === "time" && statement) {
        start = true;
      } else if (t.t === "id" && !t.quoted && t.v === "vtime" && statement) {
        timed = true;
      } else if (open?.v === "try" && t.t === "id" && !t.quoted && t.v === "catch" && this.toks[k + 1].t === "id") {
        k++; // exception variable
        start = true;
      } else if ((statement && ((t.t === "kw" && ["if", "for", "while", "repeat", "case"].includes(t.v)) ||
                 (t.t === "id" && !t.quoted && t.v === "try"))) ||
                 (definition(t) && (statement || this.toks[k + 1].v === "("))) {
        blocks.push({ t, base: brackets.length });
        compound = true;
        if (t.v === "case") label = brackets.length;
        start = t.v === "repeat" || t.v === "try";
      }
    }
    return compound ? -1 : null;
  }

  incomplete = false;

  // -------- program
  program(): string {
    this.emit("from _magma import *");
    this.emit("import _magma as _m");
    // (what the session assigned at the top level, kept: the import above has just bound the library's names again)
    this.emit("_msess = _m._session(globals())");
    this.emit('_mhistory = globals().get("_mhistory", [])');
    // (what a function captures for an intrinsic Sagebrush lacks: a read of it is an error, live())
    this.emit("from _magma import _UNDECLARED as _mU");
    // how errors behave at run time: stop (no recovery: notebook and kernel
    // cells, as before), "file" or "session" (lib/_magma.py _source)
    const mode = this.recover === null ? "" : `, ${JSON.stringify(this.recover)}`;
    this.emit(`_m._source(${JSON.stringify(this.filename)}, ${JSON.stringify(this.toks.length ? this.src : "")}${mode})`);
    while (this.peek().t !== "eof") {
      const t = this.peek();
      const i0 = this.i;
      const saved = { out: this.out, n: this.out.length, ind: this.ind, fns: this.fns.length };
      // (what the statement binds at the top level is journaled and undone if Magma rejects it: a rejected function
      // definition doesn't make its name a function's for later calls; only the keys it sets, so translation stays
      // linear in the program's length)
      this.bindJournal = [];
      this.stmtFrom = i0;
      this.depth = 0;
      const before = this.state();
      try {
        // each top-level statement on its own, as Magma runs them; what an
        // error does is up to _m._report (a file stops, a session goes on)
        this.rejected = null;
        this.topWitnesses = [];
        this.hasIterators = false;
        this.topLoops = false;
        this.emit("try:");
        this.block(() => {
          this.emit(`_m._here(${t.line}, ${t.col})`);
          this.statement(true);
        });
        // (a statement already rejected emits none of this code, and keeps its own words)
        if (!this.rejected && tooDeep(this.out.slice(saved.n))) throw new MagmaSyntaxError(TOO_DEEP, t.line, t.col, true, true);
        this.emit("except Exception as _e:");
        this.block(() => this.emit(`_m._report(_e, ${t.line}, ${t.col})`));
        if (this.rejected) {
          // Magma rejects the whole statement and goes on with the next one
          // (in a file too; a cell stops: lib/_magma.py _compile_error)
          const r = this.rejected as { line: number; col: number; msg: string };
          this.out.length = saved.n;
          this.undoStatement();
          this.emit(`_m._compile_error(${r.line}, ${r.col}, ${JSON.stringify(r.msg)})`);
        } else if (this.topWitnesses.length || this.hasIterators || this.topLoops) {
          if (this.hasIterators) this.out.splice(saved.n, 0, "_miters = []");
          const names = [...new Set(this.topWitnesses)].map((n) => JSON.stringify(n)).join(", ");
          this.emit("finally:");
          this.block(() => {
            if (this.hasIterators) this.emit("while _miters: _miters.pop().close()");
            if (this.topLoops) this.emit("_m._loops_unwind()");
            if (names) this.emit(`_m._unset(globals(), [${names}])`);
          });
        }
      } catch (err) {
        // (the host's stack ran out before MAX_NESTING, as it can where the stack is small: the same refusal; V8's
        // and Safari's words, V8's while it compiles a regular expression, then Firefox's)
        const over = err instanceof Error && !(err instanceof MagmaSyntaxError) && /call stack|stack overflow|too much recursion/i.test(err.message);
        const e = over ? new MagmaSyntaxError(TOO_DEEP, t.line, t.col, true, true) : err;
        if (over) this.asBefore(before);
        // (a construct Sagebrush doesn't have yet: said so, where it is)
        const u = e instanceof MagmaSyntaxError && !e.verbatim ? this.unsupported(i0, this.i) : null;
        // (the line the statement is dropped through, in a session: the error's)
        const errLine = e instanceof MagmaSyntaxError ? e.line : 0;
        if (u && e instanceof MagmaSyntaxError) {
          // (Magma's own words where it has them: x : Bogus; is its "Bad print level")
          const said = (u as { verbatim?: string }).verbatim;
          e.message = said ?? `${u.name} is not supported yet`;
          if (said) e.verbatim = true;
          e.whole = said !== "bad syntax";
          e.line = u.tok.line;
          e.col = u.tok.col;
        }
        if (!(e instanceof MagmaSyntaxError) || this.recover === null) throw e;
        // A file stops here. A session goes on after the line of the error, inside a block too, as Magma does: the
        // block's other lines are then statements of their own. A statement refused here that Magma reads (e.whole)
        // is dropped to the end of its block instead, as those lines would never have run on their own.
        this.out = saved.out;
        this.out.length = saved.n;
        this.ind = saved.ind;
        this.fns.length = saved.fns;
        this.loopVars = [];
        // (nor does the dropped statement bind anything)
        this.undoStatement();
        // (Magma's own words for a lexical or depth error keep their place, even at the end of the input)
        const atEnd = !e.verbatim && this.peek().t === "eof" && e.line === this.peek().line && e.col === this.peek().col;
        this.emit(`_m._syntax_error(${atEnd ? 0 : e.line}, ${e.col}, ${JSON.stringify(e.message)}${u || e.verbatim ? ", True" : ""})`);
        if (this.recover === "file") break;
        const end = e.whole ? this.blockEnd(e.message === TOO_DEEP || e.message === TOO_LONG) : null;
        if (atEnd || end === -1) {
          this.incomplete = true;
          break;
        }
        if (typeof end === "number") {
          this.i = end;
          continue;
        }
        // (a syntax error of Magma's in the rest of the block: said too, and the session goes on after its line)
        if (end) this.emit(`_m._syntax_error(${end.line}, ${end.col}, "bad syntax")`);
        const line = end ? end.line : Math.max(errLine, e.line);
        while (this.peek().t !== "eof" && this.peek().line <= line) this.i++;
      }
    }
    return this.out.join("\n") + "\n";
  }

  // The lexical scopes: 0 is the program, and each function body gets a
  // new id (a forward belongs to the scope it is declared in).
  private scopeCount = 0;
  private scopeIds: number[] = [0];
  private get scopeId() { return this.scopeIds[this.scopeIds.length - 1]; }

  globals = new Set<string>();
  // What each name is bound to so far, by lexical scope (Python names;
  // innermost last): "var", assigned or a parameter (optional ones too), or
  // "fn", defined by function or procedure.  A call through a "var" may be
  // an intrinsic's (f := ChangeRing; f(x, 5)) and is located as CALL_POS's
  // are; a call of a named function is the user's own and is emitted as
  // before.  The binding in scope at the call decides (the correctness review's
  // CORR-ALIAS105-1/2): a parameter or local of another function, or an
  // optional parameter's absence, says nothing here.
  private bindings: MagmaBindings[] = [new Map()];

  /** The top-level bindings are a session's, as its earlier inputs left them (each prompt or cell is translated on
   * its own, #3496): changed in place, each name's value before this input kept in topPrev (magmaToPython). */
  useBindings(b: MagmaBindings, forwards: Set<string>) {
    this.bindings[0] = b;
    this.topForwards = forwards;
  }

  // (each top-level name this input binds or deletes, with its binding before the input: what a session checks
  // after the input ran, and what is put back if the input doesn't translate)
  readonly topPrev = new Map<string, MagmaBinding | undefined>();

  private setTop(name: string, kind: MagmaBinding | undefined) {
    if (!this.topPrev.has(name)) this.topPrev.set(name, this.bindings[0].get(name));
    if (kind === undefined) this.bindings[0].delete(name);
    else this.bindings[0].set(name, kind);
  }

  // (the top-level bindings the current statement has set, with their earlier values: program() undoes them if
  // Magma rejects the statement or a session drops it for bad syntax)
  private bindJournal: [string, MagmaBinding | undefined][] = [];

  private bind(name: string, kind: MagmaBinding) {
    if (this.bindings.length === 1) {
      this.bindJournal.push([name, this.bindings[0].get(name)]);
      this.setTop(name, kind);
    } else this.bindings[this.bindings.length - 1].set(name, kind);
  }

  private undoStatement() {
    const journal = this.bindJournal;
    for (let k = journal.length - 1; k >= 0; k--) {
      this.setTop(journal[k][0], journal[k][1]);
      this.decls[0].delete(journal[k][0]);  // (what a definition that isn't run declares says nothing)
    }
    this.bindJournal = [];
  }

  private bound(name: string): MagmaBinding | undefined {
    for (let k = this.bindings.length - 1; k >= 0; k--) {
      const b = this.bindings[k].get(name);
      if (b) return b;
    }
    return undefined;
  }

  statements(ends: string[]) {
    while (!ends.some((e) => this.at(e) || (e === "catch" && this.atWord("catch")))) {
      if (this.peek().t === "eof") this.fail(`expected '${ends[0]}'`);
      // (in a function's body or a try, where its statement starts: a frame's place for an error with none of its own)
      if (this.fns.length || this.tries) this.emit(`_mpos = (${this.peek().line}, ${this.peek().col})`);
      this.statement(false);
    }
  }

  // Whether the statement just read always leaves the function it is in: a return, an error, an if with an else whose
  // parts all end so.
  private returned = false;

  // Top-level statements become functions: their assignments must reach the
  // module (global x), except inside function bodies.
  private top = false;

  statement(top: boolean) {
    if (!this.at("local")) this.localsOpen = false;
    const saved = this.top;
    this.top = top || (this.top && this.fns.length === 0);
    const mark = this.out.length;
    const ind = this.ind;
    this.hoisted.push([]);
    parseWork.statements++;
    this.stmtLevel++;
    const first = this.peek();
    try {
      this.deeper(() => this.stmt());
      if (first.t !== "kw" || !["return", "error", "if"].includes(first.v)) this.returned = false;
    } finally {
      this.stmtLevel--;
      const h = this.hoisted.pop()!;
      if (h.length) this.out.splice(mark, 0, ...h.map((l) => ind + l));
      this.top = saved;
    }
  }

  declareGlobal(name: string, tok?: Tok, kind: "w" | "p" = "w") {
    // top-level code is module code: nothing to declare; inside a function
    // (or a rule) an assignment makes the name local, in the order the
    // reads and writes occur (see classify): "w" assigns the name, "p" an
    // element or field of it (x[i] := v), which needs x local already
    this.loopWrite(name, tok ?? this.peek());
    this.bind(name, "var");
    if (this.capturing) {
      this.assigned.push(name);
      this.uses.push({ name, bound: false, kind, tok: tok ?? this.peek() });
    }
  }

  // ---- free variables of map rules and functions
  // Magma's rule x :-> e, function, procedure and func< > take the values
  // their free variables have when they are made.  While one is parsed,
  // every variable read is recorded in `uses` and emitted as a placeholder,
  // and so is every assignment; each construct that binds names (a
  // comprehension, a nested rule, func< >, parameters) marks the reads in
  // its own scope as bound.  When it is done, its free names are taken in
  // the order they occur, as Magma does (checked against Magma 2.18):
  // - a name first read is imported: its value is captured when the rule
  //   or function is made (in a function an unassigned one is Magma's
  //   "Identifier 'a' has not been declared or assigned" there); a later
  //   `assigned name` or assignment to it is rejected ("Imported
  //   environment value 'a' cannot be used as a local");
  // - a name first assigned is a local: reads and `assigned` see it;
  // - a name first tested by `assigned`, never assigned, is a local with no
  //   value: `assigned` is false, a later read is "Variable 'a' has not
  //   been initialized", and a rule nested after it can't import it;
  // - a nested rule's or function's own reads don't count in the
  //   enclosing order, but its snapshot of a name imports it ("s").
  private capturing = 0;
  private genIndex = false; // (postfix(): the next one parses a generator's index, P.i)
  // each func< > being parsed: the name its $$ is bound to, and the depth of named functions it is in ($$ in a
  // function nested in it is that function's own)
  private shortSelf: { name: string; fns: number; used: boolean }[] = [];
  // Comprehension sets and select arms record reads outside functions too,
  // so that the bindings of nested expressions mark their own names.
  private compRead = 0;
  // the scope depth (capturing) of each quantifier with witnesses parsed so far: its code binds names with :=
  // (quantifier) in that scope, which a lambda would make its own (the "!" operand's lazy evaluation checks it)
  private witnessDepths: number[] = [];
  private witnessToks: Tok[][] = []; // and those witnesses, at the same index
  // the function literal an assignment names (its token's index and the variable's Magma name)
  private fnLabel: { i: number; name: string } | null = null;
  // the calls parsed so far (a call's "(", an application's @ or a preimage's @@): Parser.chain
  private callsParsed = 0;
  /** where a chain's operands begin: the calls parsed so far */
  chainMark(): ChainMark {
    return { c: this.callsParsed };
  }
  private ruleDepth = 0; // map rules being parsed (capturing counts functions too)
  private uses: { name: string; bound: boolean; kind: "r" | "a" | "s" | "w" | "p" | "l" | "d"; tok?: Tok; done?: boolean; res?: string; post?: string }[] = [];
  private assigned: string[] = [];

  /** A placeholder for a variable read inside a map rule or function
   * ("r"), for the test `assigned name` ("a", at token tok), or for a
   * nested rule's or function's snapshot of it ("s"), resolved by
   * resolveUses. */
  useVar(name: string, kind: "r" | "a" | "s" = "r", tok?: Tok): string {
    const k = this.uses.length;
    this.uses.push({ name, bound: false, kind, tok });
    return `\u0000${kind}${k}\u0000`;
  }

  /** Marks the reads uses[from, to) of the given names as bound; those of a name in `renamed` that nothing inside
   * has bound read its Python name there. */
  bindUses(from: number, to: number, names: Iterable<string>, renamed?: Map<string, string>) {
    const set = new Set(names);
    for (const u of this.uses.slice(from, to)) {
      if (!set.has(u.name)) continue;
      const py = u.bound || !["r", "a", "s"].includes(u.kind) ? undefined : renamed?.get(u.name);
      u.bound = true;
      if (py) u.name = py;
    }
  }

  /** The free variables (the snapshots to take) of a rule parsed by
   * `parse`, in the order of their first reads, besides the names in
   * `bound`; and its code with every placeholder resolved. */
  freeIn(parse: () => string, bound: string[]): { value: string; free: string[]; toks: Map<string, Tok> } {
    this.capturing++;
    this.ruleDepth++;
    const u0 = this.uses.length, a0 = this.assigned.length, saveLoopVars = this.loopVars;
    this.loopVars = [];
    let value: string;
    try {
      value = parse();
    } finally {
      this.loopVars = saveLoopVars;
      this.capturing--;
      this.ruleDepth--;
    }
    const u1 = this.uses.length;
    const free = this.classify(u0, u1, bound, "rule");
    // where each free name is first read (for an undeclared one's error)
    const toks = new Map<string, Tok>();
    for (const n of free) {
      const t = this.uses.slice(u0, u1).find((u) => u.name === n && !u.bound && u.tok)?.tok;
      if (t) toks.set(n, t);
    }
    value = this.resolveUses(value, u0, u1);
    this.assigned.length = a0;
    if (!this.capturing && !this.compRead) this.uses.length = 0;
    return { value, free, toks };
  }

  /** Resolves the uses[u0, u1) of one rule or function (its own: those of
   * nested ones are done already) in the order they occur, and returns
   * the names it imports.  In a rule a captured read checks for an
   * unassigned snapshot (_m._val); in a function the capture itself does,
   * so a read is the plain name. */
  classify(u0: number, u1: number, bound: string[], mode: "rule" | "fn"): string[] {
    this.bindUses(u0, u1, bound);
    const written = new Set<string>(), deleted = new Set<string>();
    for (let k = u0; k < u1; k++) {
      const u = this.uses[k];
      if (u.done || u.bound) continue;
      if (u.kind === "w" || u.kind === "p" || u.kind === "d") written.add(u.name);
      if (u.kind === "d") deleted.add(u.name);
    }
    const free: string[] = [];
    const state = new Map<string, "imported" | "local" | "unset">();
    const imported = (n: string, tok: Tok) => this.reject(tok, `Imported environment value '${magmaName(n)}' cannot be used as a local`);
    for (let k = u0; k < u1; k++) {
      const u = this.uses[k];
      if (u.done) continue; // a nested rule's or function's, resolved there
      u.done = true;
      const n = u.name, q = JSON.stringify(n), st = state.get(n);
      if (u.bound) {
        u.res = u.kind === "a" ? `_m._assigned_name(lambda: ${n})` : n;
        continue;
      }
      if (deleted.has(n)) {
        // deleted somewhere in the function: its local throughout (Magma's
        // `delete x` needs x seen first in the function)
        if (u.kind === "d" && st === undefined) this.reject(u.tok!, `Identifier '${magmaName(n)}' has not been declared or assigned`);
        state.set(n, "local");
        u.res = u.kind === "a" ? `_m._assigned_name(lambda: ${n})` : n;
        continue;
      }
      if (u.kind === "l") {
        // local x: the function's own; with no value unless it assigns it
        state.set(n, written.has(n) ? "local" : "unset");
        continue;
      }
      if (u.kind === "w" || u.kind === "p") {
        if (st === "imported") imported(n, u.tok!);
        else if (u.kind === "p" && st !== "local") this.reject(u.tok!, `Identifier '${magmaName(n)}' has not been declared or assigned`);
        state.set(n, "local");
        continue;
      }
      if (written.has(n) && st !== "imported") {
        // a local of this function (assigned in it): read as it is
        if (u.kind === "r" && st === undefined) {
          // read before any assignment: imported, and the assignment is
          // rejected when it comes
          state.set(n, "imported");
          if (!free.includes(n)) free.push(n);
          u.res = mode === "fn" ? this.live(n, u.tok) : this.ruleRead(n, u.tok);
          continue;
        }
        if (st === undefined) state.set(n, "local");
        u.res = u.kind === "a" ? `_m._assigned_name(lambda: ${n})` : n;
        continue;
      }
      if (u.kind === "a") {
        if (st === "imported") imported(n, u.tok!);
        else state.set(n, "unset");
        u.res = "False";
      } else if (st === "unset") {
        u.res = u.kind === "r" ? `_m._val(_m._UNSET, ${q})` : `_m._enclosing_unset(${q})`;
      } else {
        if (u.kind === "r") state.set(n, "imported");
        if (!free.includes(n)) free.push(n);
        u.res = u.kind === "r" ? (mode === "rule" ? this.ruleRead(n, u.tok) : this.live(n, u.tok)) : n;
      }
    }
    return free;
  }

  /** A function's read of a name it captures: the value, unless the
   * capture is an intrinsic Sagebrush lacks, whose read is the error, where
   * it is (lib/_magma.py _UNDECLARED; CORR-55A-1).  An identity test; the
   * error's arguments are built only when it is one. */
  live(n: string, tok?: Tok): string {
    return `(${n} if ${n} is not _mU else _m._missing(${JSON.stringify(n)}, ${tok ? `(${tok.line}, ${tok.col})` : "None"}))`;
  }

  /** A map rule's read of a name it captures (lib/_magma.py _val), with
   * where it is, for the error of an intrinsic Sagebrush lacks. */
  ruleRead(n: string, tok?: Tok): string {
    return `_m._val(${n}, ${JSON.stringify(n)}${tok ? `, (${tok.line}, ${tok.col})` : ""})`;
  }

  resolveTopReads(from: number) {
    for (let j = from; j < this.uses.length; j++) {
      const u = this.uses[j];
      if (u.done) continue;
      u.done = true;
      u.res = u.kind === "a" ? `_m._assigned_name(lambda: ${u.name}${u.bound ? "" : `, ${JSON.stringify(u.name)}, _msess`})` : u.name;
    }
  }

  /** The placeholders of uses[u0, u1) in code, replaced by their
   * resolutions (freeIn). */
  resolveUses(code: string, u0: number, u1: number): string {
    return code.replace(/\u0000([ras])(\d+)\u0000/g, (m, _kind: string, ks: string) => {
      const k = Number(ks);
      return k < u0 || k >= u1 ? m : this.uses[k].res! + (this.uses[k].post ?? "");
    });
  }

  stmt() {
    const t = this.peek();
    if (this.eat(";")) return;
    // Even when its first statement starts with "(" (otherwise a call of try).
    if (this.atWord("try")) return this.tryStmt();
    if (this.atWord("vprintf")) return this.verbose(() => this.printfArgs());
    if (this.atWord("vtime")) return this.vtimeStmt();
    if (this.atWord("catch")) this.fail("unexpected 'catch'", this.next());
    if (t.t === "kw") {
      switch (t.v) {
        case "if": return this.ifStmt();
        case "for": return this.forStmt();
        case "while": return this.whileStmt();
        case "repeat": return this.repeatStmt();
        case "case":
          if (!this.caseExprAhead()) return this.caseStmt();
          break;
        case "break": return this.jump("break");
        case "continue": return this.jump("continue");
        case "return": return this.returnStmt();
        case "print": return this.printStmt();
        case "printf": return this.printfStmt();
        case "vprint": return this.verbose(() => this.printList("vprint"));
        case "error": return this.errorStmt();
        case "assert": { this.next(); const e = this.expr(); this.expect(";"); this.emit(`_m._assert(${e})`); return; }
        case "function": case "procedure": return this.namedFunction();
        case "forward": {
          // each execution binds the name to a fresh cell, an unresolved
          // forward (as in Magma, also when the name had a value); functions
          // made before the name's definition capture the cell, which the
          // next definition of the name in that scope fills (at the top
          // level also in a later input or notebook cell: _m._define_in).
          // Whether a forward is unresolved there is asked of the variable
          // when the program runs: a forward may be skipped or deleted, and
          // resolved in one of several branches.
          const at = this.next();
          do {
            const t = this.peek();
            const n = pyName(this.ident());
            this.loopWrite(n, at, `Illegal forward declaration of identifier '${t.v}'`);
            this.emit(`${n} = _m._Cell(${JSON.stringify(n)})`);
            this.declareGlobal(n, t);
            this.forwards.set(n, this.scopeId);
            if (this.scopeId === 0) this.topForwards.add(n);
          } while (this.eat(","));
          this.expect(";");
          return;
        }
        case "local": {
          // local x, ...: only at the start of a function; x is the
          // function's own, with no value until assigned
          const lt = this.next();
          if (!this.fns.length || !this.localsOpen) this.fail("'local' only at the start of a function", lt);
          do {
            const t = this.peek();
            const n = pyName(this.ident());
            if (this.capturing) this.uses.push({ name: n, bound: false, kind: "l", tok: t });
          } while (this.eat(","));
          this.expect(";");
          return;
        }
        case "delete": {
          this.next();
          const i = this.i, first = this.peek(), target = this.tryLhs();
          if (!target || target.kind === "gens" || (!this.at(";") && !this.at(","))) {
            const at = target ? this.peek() : first;
            this.i = i;
            this.expr();
            this.expect(";");
            this.reject(at, "Bad delete argument");
            return;
          }
          if (this.at(",")) {
            do if (!this.next() || !this.tryLhs()) this.fail("expected a variable after 'delete'"); while (this.at(","));
            this.expect(";");
            this.reject(first, "delete with several variables is not supported yet");
            return;
          }
          this.expect(";");
          const last = target.path?.[target.path.length - 1];
          if (last && last.kind === "idx") this.reject(last.tok, "Bad delete argument");
          // delete r`f: the field becomes unassigned (lib/_magma.py _DELETE)
          if (target.kind === "path") this.store(target, "_m._DELETE");
          else {
            const own = this.loopVars.flatMap((b) => b.own).findLast((v) => v.name === target.py || v.py === target.py);
            if (own && own.py !== own.name) {
              this.emit(`del ${own.py}`);
              return;
            }
            // (a procedure's reference: Magma can't delete it, and the variable passed keeps its value)
            const fn = this.fns[this.fns.length - 1];
            if (fn && fn.depth === this.capturing && fn.refs.includes(target.py)) {
              this.emit(`_m._ref_delete(${JSON.stringify(magmaName(target.py))})`);
              return;
            }
            // in a function the name is its local, for the whole function
            if (this.capturing) this.uses.push({ name: target.py, bound: false, kind: "d", tok: target.tok });
            // (at the top level, a session forgets the name once it is gone: magma-session.ts)
            else if (this.bindings.length === 1 && !this.topPrev.has(target.py)) this.topPrev.set(target.py, this.bindings[0].get(target.py));
            this.emit(`del ${target.py}`);
            // (at the top level: no longer the session's; a name the library binds too is the library's again)
            if (this.atTop()) this.emit(`_m._forget(globals(), ${JSON.stringify(target.py)})`);
          }
          return;
        }
        // (its ; required in a session and a file, as any statement's: quit then print 2; on the next line is
        // bad syntax at print in Magma 2.18)
        case "quit": case "exit": this.next(); if (this.recover === null) this.eat(";"); else this.expect(";"); this.emit("_m._quit()"); return;
        case "time": { this.next(); this.emit("_m._time_start()"); this.timed(); return; }
      }
    }
    // assignment, op-assignment, procedure call or expression
    const start = this.i, startW = this.witnessDepths.length, startU = this.uses.length;
    const lhs = this.tryLhsList();
    if (lhs) {
      if (this.at(":=")) {
        this.next();
        return this.assign(lhs);
      }
      const opa = OPAS.find((o) => this.at(o));
      if (opa && lhs.length === 1) {
        const ot = this.next();
        const target = lhs[0], list = this.listStart([]);
        if (target.kind === "name") list.refs = [{ item: -1, from: list.uses, to: list.uses, name: target.py }];
        const e = this.expr(list);
        this.expect(";");
        const op = opa.slice(0, -2);
        if (target.kind === "name") {
          this.loopWrite(target.py, target.tok ?? ot, `Illegal reference to loop variable '${magmaName(target.py)}'`);
          this.declareGlobal(target.py, target.tok);
        }
        const cur = target.read;
        // an error points at the operator and is named after it ('+:=')
        const at = `(${ot.line}, ${ot.col}), ${JSON.stringify(opa)}`;
        const helper = { "+": "_add", "-": "_sub", "*": "_mul", "/": "_div", "^": "_pow" }[op];
        // (the keyword ones through _opassign, which names their errors after the assignment, 'div:=')
        const kw: Record<string, string> = { cat: "_cat", div: "_idiv", mod: "_mod", join: "_join", meet: "_meet", diff: "_diff", sdiff: "_sdiff", and: "_and", or: "_or", xor: "_xor" };
        // (a variable's own sequence is written into in place: _m._cat_own)
        // (and an element's or a field's, S[1] cat:= T, as S[1][k] := x is: _m._cat_part)
        const own = op === "cat" && target.kind === "path" ? "_cat_part" : op === "cat" && target.kind === "name" && !this.forwardHere(target.py) ? "_cat_own" : kw[op];
        const val = helper ? `_m.${helper}(${cur}, ${e}, ${at})` : `_m._opassign(_m.${own}, ${cur}, ${e}, ${at})`;
        this.store(target, val, op === "cat");
        return;
      }
      this.i = start; this.witnessDepths.length = startW; this.uses.length = startU;
    } else { this.i = start; this.witnessDepths.length = startW; this.uses.length = startU; }
    // a call with reference arguments: f(~x, y)
    const vals: string[] = [], list = this.listStart(vals);
    const e = this.exprStatement(list);
    if (this.at(",") && !e.refs.length) {
      // a, b; prints the values on one line, as print a, b; does
      vals.push(e.code);
      while (this.eat(",")) vals.push(this.expr(list));
      this.expect(";");
      this.emit(`_m._print_values([${vals.map((v) => this.all(v)).join(", ")}]${this.atTop() ? ", _mhistory" : ""})`);
      return;
    }
    this.expect(";");
    if (e.refs.length) {
      const names = e.refs;
      for (const r of names) if (r.kind === "name") this.declareGlobal(r.py);
      this.held(e.code, () => names.forEach((r, k) => {
        const val = names.length > 1 ? `_m._refk(_mt0, ${k})` : "_m._ref1(_mt0)";
        if (r.kind !== "name") return this.store(r, `_m._present(${val})`);
        this.store(r, val, false, true);
        // (one that the procedure left without a value is unassigned, as in Magma, the calling procedure's own too)
        if (r.mayBeUnassigned) this.atTop() ? this.emit(`if ${r.py} is _m._NOVAL: _m._unset(globals(), [${JSON.stringify(r.py)}])`) : this.unwrote(r.py);
      }));
    } else {
      // (a call that is the whole statement, f(3);, names its bad argument types after the application, '@', as
      // Magma 2.18-5 does: _m._call_bare)
      const whole = this.calls.get(e.code);
      // (a direct call's parameters checked as a statement's: _m._opts_ok_stmt)
      const code = whole && this.directs.has(whole) ? this.directs.get(whole)!
        : whole && /^\(*_m\._call\(/.test(whole) ? whole.replace("_m._call(", "_m._call_bare(")
        : whole && /^\(*(?:_m\._kwc\()?_m\._opts_ok\(/.test(whole) ? whole.replace("_m._opts_ok(", "_m._opts_ok_stmt(") : this.all(e.code);
      this.emit(`_m._show_values(${code}${this.atTop() ? ", _mhistory" : ""})`);
    }
  }

  // ---- assignment targets
  tryLhsList(): Target[] | null {
    const save = this.i, saveW = this.witnessDepths.length, saveU = this.uses.length, level = this.stmtLevel;
    try {
      return this.lhsList(save, saveW, saveU);
    } catch (e) {
      // not an assignment after all (L[2..3]; is an expression).  An error in Magma's own words (a lexical one, or
      // the statement past a bound), or one inside a statement nested in the target (a function's body in an
      // index), ends the statement without parsing it again: the expression would meet it again, and retrying at
      // every level of such nesting would double the work with each level
      if (!(e instanceof MagmaSyntaxError) || e.verbatim || e.level > level) throw e;
      this.i = save; this.witnessDepths.length = saveW; this.uses.length = saveU;
      return null;
    }
  }

  lhsList(save: number, saveW: number, saveU: number): Target[] | null {
    const out: Target[] = [];
    while (true) {
      const t = this.tryLhs();
      if (!t) { this.i = save; this.witnessDepths.length = saveW; this.uses.length = saveU; return null; }
      out.push(t);
      if (!this.eat(",")) break;
    }
    if (!this.at(":=") && !OPAS.some((o) => this.at(o))) { this.i = save; this.witnessDepths.length = saveW; this.uses.length = saveU; return null; }
    return out;
  }

  tryLhs(): Target | null {
    const t = this.peek();
    if (t.t !== "id") return null;
    this.next();
    const name = t.v;
    // R<x, y> := ...
    if (this.at("<")) {
      const save = this.i, saveW = this.witnessDepths.length, saveU = this.uses.length;
      this.next();
      const gens: string[] = [], at: Tok[] = [this.toks[save]];
      const sequence = this.eat("[");
      if (sequence) {
        at.push(this.peek());
        gens.push(this.ident());
        this.expect("]");
      } else while (this.peek().t === "id") {
        at.push(this.peek());
        gens.push(this.next().v);
        if (!this.eat(",")) break;
      }
      // (and in a multiple assignment, G<g>, m := ext<F | 3>, the values at their places)
      if (this.eat(">") && (this.at(":=") || this.at(","))) return { kind: "gens", sequence, py: pyName(name), gens: gens.map(pyName), names: gens, read: pyName(name), at };
      this.i = save; this.witnessDepths.length = saveW; this.uses.length = saveU;
      return null;
    }
    // (an error's variable in its catch: the name it has there)
    const err = this.errorVar(pyName(name));
    let target: Target = { kind: "name", py: name === "_" ? "_m_discard" : err ?? pyName(name), read: err ?? pyName(name), name, tok: t };
    const path: PathEl[] = [], codes: (() => void)[] = [];
    // (a where in an index reaches the indexes before it, S[i][j where i is 1])
    const idxs: string[] = [], list = this.listStart(idxs);
    while (this.at("[") || this.at("`")) {
      if (this.at("`")) {
        path.push(this.field());
        continue;
      }
      const lb = this.next();
      const from = idxs.length;
      do idxs.push(this.expr(list));
      while (this.eat(","));
      this.expect("]");
      // (A[i, j]: its indices together, never a tuple: A[<i, j>] is another
      // index, CORR-67F-1)
      const multi = idxs.length - from > 1, el: PathEl = { kind: "idx", code: "", multi, tok: lb };
      path.push(el);
      codes.push(() => (el.code = multi ? `[${idxs.slice(from, to).join(", ")}]` : idxs[from]));
      const to = idxs.length;
    }
    codes.forEach((f) => f());
    if (path.length) target = { kind: "path", py: target.py, path, read: this.readPath(target.py, path), tok: t };
    return target;
  }

  readPath(base: string, path: PathEl[]) {
    return path.reduce((acc, p) => (p.kind === "attr" ? `_m._getattr(${acc}, ${p.code}, (${p.line}, ${p.col}))` : p.multi ? `_m._index_multi(${acc}, ${p.code})` : `_m._index(${acc}, ${p.code})`), base);
  }

  /** `name or ``expr (the field name as a string), at the backtick. */
  field(): PathEl {
    const t = this.expect("`");
    // r``s: the field named by the string s
    const code = this.eat("`") ? this.deeper(() => this.primary()) : JSON.stringify(this.ident());
    return { kind: "attr", code, line: t.line, col: t.col };
  }

  // (back: what a procedure left in a variable passed by reference, which resolves no forward and may be anything)
  store(t: Target, val: string, cat = false, back = false) {
    if (t.kind === "name") {
      this.declareGlobal(t.py, t.tok);
      // the name lets structures print as Magma does (2*C.1 = 0)
      const name = t.name ? `, ${JSON.stringify(t.name)}` : "";
      // (f := func< ... > resolves a forward f of this scope as function f(...) does, and nothing but a program can)
      if (!back && this.forwardHere(t.py))
        val = `_m._fill_in(${this.scopeId ? "locals()" : "globals()"}, ${JSON.stringify(t.py)}, ${val}, ${t.tok ? `(${t.tok.line}, ${t.tok.col})` : "None"})`;
      this.emit(`${t.py} = _m._own(${val}${name}${cat ? ", cat=True" : ""})`);
    } else if (t.kind === "path") {
      const p0 = t.path![0];
      this.declareGlobal(t.py, p0.kind === "idx" ? p0.tok : ({ line: p0.line, col: p0.col } as Tok), "p");
      // x[i][j] := v: rebuild along the path (sequences have value semantics)
      const path = t.path!;
      // (an index's "[": where an assignment Magma refuses is said, CORR-D689-1)
      const enc = path.map((p) => (p.kind === "attr" ? `("attr", ${p.code}, (${p.line}, ${p.col}))` : `("${p.multi ? "midx" : "idx"}", ${p.code}, (${p.tok.line}, ${p.tok.col}))`)).join(", ");
      this.emit(`${t.py} = _m._assign_path(${t.py}, [${enc}], ${val})`);
    }
    this.wrote(t.py);
  }

  /** After a write to the variable `py`: at the top level, the session's own (_msess: a name the library binds
   * too, GrpPC, is then the session's, assigned, and kept from one input to the next); in a procedure, to one of
   * its references, the others the call passed the same variable at (_mal) given its value, so that each reads
   * what the last write left (only the one written is read: another may be unassigned). */
  /** Whether code emitted now is the session's top level (module code, not a function's or a rule's). */
  atTop() {
    return !this.fns.length && !this.capturing && !this.compRead && !this.ruleDepth;
  }

  wrote(py: string) {
    if (this.atTop()) {
      this.emit(`_msess[${JSON.stringify(py)}] = ${py}`);
      return;
    }
    const fn = this.fns[this.fns.length - 1];
    if (!fn || !fn.procedure || fn.refs.length < 2) return;
    const k = fn.refs.indexOf(py);
    if (k < 0) return;
    this.emit(`if _mal is not None:`);
    this.block(() => fn.refs.forEach((r, j) => { if (j !== k) this.emit(`if _mal[${j}] == _mal[${k}]: ${r} = ${py}`); }));
  }

  /** The references of the procedure being parsed, when it has two or more and a := here binds in its own scope. */
  aliasedRefs(): string[] {
    const fn = this.fns[this.fns.length - 1];
    return fn?.procedure && fn.depth === this.capturing && fn.refs.length > 1 ? fn.refs : [];
  }

  /** py, just written, may be without a value (_NOVAL): it is unassigned then, and so are the references that are one
   * variable with it (wrote gave them the same). */
  unwrote(py: string) {
    const refs = this.aliasedRefs(), k = refs.indexOf(py);
    if (k < 0) return void this.emit(`if ${py} is _m._NOVAL: del ${py}${this.atTop() ? `; _m._forget(globals(), ${JSON.stringify(py)})` : ""}`);
    this.emit(`if ${py} is _m._NOVAL:`);
    this.block(() => {
      refs.forEach((r, j) => { if (j !== k) this.emit(`if _mal is not None and _mal[${j}] == _mal[${k}]: del ${r}`); });
      this.emit(`del ${py}`);
    });
  }

  /** wrote()'s writes for a witness, in the expression that assigns it (after "(py := ...)"): the references the call
   * passed the same variable at take its value. */
  aliases(py: string): string {
    const refs = this.aliasedRefs(), k = refs.indexOf(py);
    return k < 0 ? "" : refs.map((r, j) => (j === k ? "" : `, _mal is not None and _mal[${j}] == _mal[${k}] and [${r} := ${py}]`)).join("");
  }

  assign(lhs: Target[]) {
    // (the := just read: where Magma puts a multiple assignment's error)
    const op = this.toks[this.i - 1];
    // R<x> := PolynomialRing(...)
    if (lhs.length === 1 && lhs[0].kind === "gens") {
      const e = this.expr();
      this.expect(";");
      this.nameGens(lhs[0], `_m._first(${e})`);
      return;
    }
    // (h := function(u) ... end function, or func< >: Magma names the function h, as its frames show it)
    if (lhs.length === 1 && lhs[0].kind === "name" && lhs[0].name && (this.at("function") || this.at("procedure") || this.at("func")))
      this.fnLabel = { i: this.i, name: lhs[0].name };
    const e = this.expr(); // (not a statement's call: a reference in it, z := P(~x), is refused, args' caller)
    this.fnLabel = null;
    this.expect(";");
    if (lhs.length === 1) {
      this.store(lhs[0], `_m._first(${this.all(e)})`);
      return;
    }
    // (the values assigned to _: never refused, E, _ := EchelonForm(A))
    const skip = lhs.flatMap((t, k) => (t.py === "_m_discard" ? [k] : []));
    this.held(`_m._values(${this.all(e)}, ${lhs.length}, (${op.line}, ${op.col})${skip.length ? `, (${skip.join(", ")},)` : ""})`, () => {
      // (S[1], T := f(S); where f returns S too: T's value is copied before S is changed in place)
      const path = lhs.findIndex((t) => t.kind !== "name" && t.kind !== "gens" && t.py !== "_m_discard");
      if (path >= 0) lhs.forEach((t, k) => { if (k > path && t.py !== "_m_discard") this.emit(`_mt0[${k}] = _m._own(_mt0[${k}])`); });
      lhs.forEach((t, k) => {
        if (t.py === "_m_discard") return;
        if (t.kind === "gens") return this.nameGens(t, `_mt0[${k}]`);
        if (t.kind !== "name") return this.store(t, `_m._present(_mt0[${k}])`);
        // a missing return value (return x, _;) leaves the variable unassigned
        this.store(t, `_mt0[${k}]`);
        this.unwrote(t.py);
      });
    });
  }

  /** R<x, ...> bound to value (its code), and its generators named x, ... */
  nameGens(g: Target, value: string) {
    for (const name of [g.py, ...g.gens!]) this.loopWrite(name, g.at![0]);
    this.declareGlobal(g.py);
    this.emit(`${g.py} = ${value}`);
    // (AssignNames' errors at the <, Name's at the name it refuses: g.at)
    const pos = (t: Tok) => `(${t.line}, ${t.col})`;
    if (g.sequence) {
      const x = g.gens![0];
      this.declareGlobal(x);
      this.emit(`${x} = _m._gen_sequence(${g.py}, ${JSON.stringify(g.names![0])}, ${pos(g.at![0])})`);
      this.wrote(g.py);
      this.wrote(x);
      return;
    }
    this.emit(`_m._assign_gen_names(${g.py}, ${JSON.stringify(g.names)}, ${pos(g.at![0])})`);
    this.wrote(g.py);
    g.gens!.forEach((x, k) => { this.declareGlobal(x); this.emit(`${x} = _m._gen_name(${g.py}, ${k + 1}, ${pos(g.at![k + 1])})`); this.wrote(x); });
  }

  // ---- control
  ifStmt() {
    this.expect("if");
    let c = this.expr();
    this.expect("then");
    this.emit(`if _m._bool(${c}):`);
    let all = true;
    const part = (ends: string[]) => this.block(() => {
      this.returned = false;
      this.statements(ends);
      all &&= this.returned;
    });
    part(["elif", "else", "end"]);
    while (this.eat("elif")) {
      // conditions may need hoisted helpers: evaluate them inside else
      c = this.expr();
      this.expect("then");
      this.emit(`elif _m._bool(${c}):`);
      part(["elif", "else", "end"]);
    }
    if (this.eat("else")) {
      this.emit("else:");
      part(["end"]);
    } else all = false;
    this.returned = all;
    this.expect("end");
    this.expect("if");
    this.expect(";");
  }

  /** x in S, or x, y in S, from its first variable on.  Several variables are loops in one another, x, y in S as
   * x in S, y in S: each time round an outer one, the sets of the inner ones are evaluated again, and `break` and
   * `continue` mean the innermost.  (first: a whole statement, from its `for` on, where x := a to b may stand too; one
   * method for both, as a call more for each nested loop is what the stack doesn't have) */
  forStmt(first = true) {
    if (first) this.expect("for");
    const binder = this.peek();
    const vars = [pyName(this.ident())];
    while (this.eat(",")) vars.push(pyName(this.ident()));
    if (!first || vars.length > 1 || !this.eat(":=")) {
      this.expect("in");
      this.forIn(vars, 0, binder);
      return first ? this.endFor() : undefined;
    }
    const [own, restore] = this.loopVar(vars[0]);
    const a = this.expr();
    this.expect("to");
    const b = this.expr();
    const by = this.eat("by") ? this.expr() : "1";
    this.expect("do");
    this.loop(own.name, () => this.emit(`for ${own.py} in _m._to(${a}, ${b}, ${by}):`), () => this.block(() => {
      this.enterBody([own]);
      this.statements(["end"]);
      this.leaveBody();
    }), restore);
    this.endFor();
  }

  private endFor() {
    this.expect("end");
    this.expect("for");
    this.expect(";");
  }

  /** A loop's variable, and what gives its name back after the loop: at top level what it held before (after an error
   * in the loop too: _loops_unwind); in a function each loop's variable has a Python name of its own. */
  loopVar(name: string): [{ name: string; py: string }, () => void] {
    const saved = this.fresh(this.atTop() ? undefined : `_ml${name}_`); // (lib/_magma.py _spelled reads the name in it)
    if (!this.atTop()) return [{ name, py: saved }, () => {}];
    this.topLoops = true;
    this.emit(`${saved} = _m._loop_save(globals(), ${JSON.stringify(name)})`);
    return [{ name, py: name }, () => { this.emit(`_m._loop_restore(globals(), ${JSON.stringify(name)}, ${saved})`); this.emit(`${saved} = None`); }];
  }

  /** Around the statements of a for loop with the variables `own`: inside them each name is the loop's variable, and
   * in a function its reads there (those no inner loop, clause or function has bound) take the loop's Python name.
   * (Two steps, not a function around the parse, and what they keep is in loopVars: a loop's nesting costs the host's
   * stack what any block's does. A parse that fails between them drops loopVars, program() or the function's.) */
  enterBody(own: { name: string; py: string; error?: boolean }[]) {
    const scope = this.bindings[this.bindings.length - 1];
    const before = own.map((v) => scope.get(v.name));
    for (const v of own) this.bind(v.name, "var");
    this.loopVars.push({ own, scope, before, u0: this.uses.length });
  }

  leaveBody() {
    const { own, scope, before, u0 } = this.loopVars.pop()!;
    if (this.atTop()) return;
    own.forEach((v, k) => before[k] === undefined ? scope.delete(v.name) : scope.set(v.name, before[k]!));
    // (of two variables of one name, the last, which is the one running; an error's is recorded as its Python name
    // where it is a target's: assigned e, e`Object := v)
    const py = new Map(own.flatMap((v) => (v.error ? [[v.name, v.py], [v.py, v.py]] : [[v.name, v.py]]) as [string, string][]));
    for (const u of this.uses.slice(u0)) {
      const name = py.get(u.name);
      if (name === undefined || u.done || u.bound || !["r", "a", "s"].includes(u.kind)) continue;
      u.bound = u.done = true;
      u.res = u.kind === "a" ? `_m._assigned_name(lambda: ${name})` : name;
    }
  }

  /** The loop of vars[k] over the set that stands here, with those of the variables after it and the statements.
   * (at: the first variable, where Magma says that S can't be iterated) */
  forIn(vars: string[], k: number, at: { line: number; col: number }) {
    const from = this.i, [own, restore] = this.loopVar(vars[k]);
    const source = vars.length > 1 ? this.sharedSet(vars, k) : this.expr();
    if (!this.at(",")) this.expect("do");
    this.hasIterators = true;
    this.emit(`_miters.append(_m._loop_iter(${source}, ${at.line}, ${at.col}))`);
    this.loop(own.name, () => this.emit(`for ${own.py} in _miters[-1]:`), () => {
      this.block(() => {
        this.enterBody([own]);
        if (k + 1 < vars.length) {
          this.i = from;
          this.deeper(() => this.forIn(vars, k + 1, at));
        } else if (this.at(",")) {
          this.next();
          this.deeper(() => this.forStmt(false));
        } else this.statements(["end"]);
        this.leaveBody();
      });
      // Close a suspended iterator on break, before loop() propagates a labelled jump.
      this.emit("_miters.pop().close()");
    }, restore);
  }

  /** The set S of x, y in S as the loop of vars[k] evaluates it: the variables before that one have their values, a free
   * read of it or of a later one is Magma's "Variable 'x' has not been initialized" there, and `assigned x` is false
   * for its own (checked against Magma 2.18-5). A name bound inside S and a field's name are no such reads. */
  private sharedSet(vars: string[], k: number): string {
    // (S is parsed for each variable, so one in the set of another multiplies the work)
    if (this.sharedSets >= 4) this.refuse("so many loops for x, y in S inside one another's sets are not supported yet");
    const u0 = this.uses.length, top = !this.capturing && !this.compRead;
    const defs = this.hoisted[this.hoisted.length - 1], d0 = defs.length;
    let set: string;
    this.sharedSets++;
    if (top) this.compRead++;
    try {
      set = this.expr();
    } finally {
      this.sharedSets--;
      if (top) this.compRead--;
    }
    // (in a catch, `assigned e` of its error's variable is recorded under that one's Python name: enterBody)
    const names = vars.map((v) => this.errorVar(v) ?? v);
    for (const u of this.uses.slice(u0)) {
      if (u.kind === "a" && u.name === names[k] && !u.bound && !u.done) u.name = vars[k];
      if (u.bound || u.done || !["r", "a", "s"].includes(u.kind) || vars.indexOf(u.name, k) < 0) continue;
      // (whether a later one is assigned is asked of the name outside)
      if (u.kind === "a" && u.name !== vars[k]) continue;
      const name = JSON.stringify(magmaName(u.name)), at = u.tok ? `(${u.tok.line}, ${u.tok.col})` : "None";
      const unset = `_m._uninitialized(${name}, ${at})`;
      // (at top level a later one that no statement has declared is Magma's error for that)
      u.res = u.kind === "a" ? "False" : u.kind === "s" ? `_m._enclosing_unset(${name})`
        : top && u.name !== vars[k] ? `(_m._read_at(lambda: ${u.name}, ${at}), ${unset})` : unset;
      u.bound = u.done = true;
    }
    if (!top) return set;
    this.resolveTopReads(u0);
    for (let j = d0; j < defs.length; j++) defs[j] = this.resolveUses(defs[j], u0, this.uses.length);
    set = this.resolveUses(set, u0, this.uses.length);
    this.uses.length = u0;
    return set;
  }

  whileStmt() {
    const at = this.peek();
    this.expect("while");
    const c = this.expr();
    this.expect("do");
    // (in a function, each check of the condition is where an error in it is said: the while, as Magma's frames)
    const pos = this.fns.length ? `(_mpos := (${at.line}, ${at.col})) and ` : "";
    this.loop(null, () => this.emit(`while ${pos}_m._bool(${c}):`), () => this.block(() => this.statements(["end"])));
    this.expect("end");
    this.expect("while");
    this.expect(";");
  }

  /** repeat ... until c: the check of c ends the loop's body. A `continue` goes on with that check (it can end the
   * loop), so in a loop that has one the check comes first in the Python body, from the second time round:
   * Python's continue, and the end of the body, both reach it there. */
  repeatStmt() {
    const at = this.peek();
    this.expect("repeat");
    this.loop(null, () => this.emit("while True:"), () => this.block(() => {
      const top = this.out.length, loop = this.loops[this.loops.length - 1];
      this.statements(["until"]);
      this.expect("until");
      const check = () => {
        const c = this.expr();
        this.expect(";");
        // (in a function, an error in the until condition is said at the repeat, as Magma's frames)
        if (this.fns.length) this.emit(`_mpos = (${at.line}, ${at.col})`);
        this.emit(`if _m._bool(${c}):`);
        this.block(() => this.emit("break"));
      };
      if (!loop.goesOn) return check();
      const again = this.fresh(), end = this.out.length;
      this.emit(`if ${again}:`);
      this.block(check);
      this.emit(`${again} = True`);
      this.out.splice(top, 0, ...this.out.splice(end));
      this.out.splice(loop.mark, 0, `${loop.ind}${again} = False`);
    }));
  }

  // At statement start, distinguish case<... | ...> from case <a,b>: when ...
  caseExprAhead(): boolean {
    if (!this.at("<", 1)) return false;
    let depth = 1;
    for (let k = 2; this.peek(k).t !== "eof"; k++) {
      const t = this.peek(k);
      if (t.t !== "op") continue;
      if (OPEN.has(t.v)) depth++;
      else if (SHUT.has(t.v) && --depth === 0) return false;
      else if (depth === 1 && t.v === "|") return true;
    }
    return false;
  }

  caseStmt() {
    this.expect("case");
    const v = this.fresh();
    const e = this.expr();
    this.expect(":");
    this.emit(`${v} = ${e}`);
    let first = true;
    while (this.eat("when")) {
      const vals = [this.expr()];
      while (this.eat(",")) vals.push(this.expr());
      this.expect(":");
      this.emit(`${first ? "if" : "elif"} ${vals.map((x) => `_m._eq(${v}, ${x})`).join(" or ")}:`);
      first = false;
      this.block(() => this.statements(["when", "else", "end"]));
    }
    if (this.eat("else")) {
      this.eat(":");
      this.emit(first ? "if True:" : "else:");
      this.block(() => this.statements(["end"]));
    }
    this.expect("end");
    this.expect("case");
    this.expect(";");
  }

  returnStmt() {
    const t = this.next(), fn = this.fns[this.fns.length - 1];
    if (!fn) this.reject(t, "A 'return' can only be used inside a procedure or function");
    const vals: string[] = [], list = this.listStart(vals);
    // _ is a missing value (lib/_magma.py _NOVAL), not a variable
    const val = () => {
      const t = this.peek();
      if (t.t === "id" && t.v === "_" && (this.at(",", 1) || this.at(";", 1))) {
        this.next();
        return "_m._NOVAL";
      }
      return this.expr(list);
    };
    if (!this.at(";")) {
      vals.push(val());
      while (this.eat(",")) vals.push(val());
    }
    this.expect(";");
    this.returned = true;
    if (!fn) return;
    if (fn.procedure === vals.length > 0) this.reject(t, fn.procedure ? "procedures cannot return a value" : "functions must return a value");
    const value = fn.procedure ? this.procReturn(fn) : vals.length === 1 ? this.all(vals[0]) : `_m.Multi([${vals.join(", ")}])`;
    this.emit(`return ${fn.timers ? `_m._time_left(${fn.timers}, ${value})` : value}`);
  }

  procReturn(fn: Fn) {
    // (one that has no value now: _NOVAL, and the caller's variable has none either)
    const vals = fn.refs.map((v) => `locals().get(${JSON.stringify(v)}, _m._NOVAL)`);
    return vals.length === 0 ? "None" : vals.length === 1 ? `_m.Ref1(${vals[0]})` : `_m.RefK([${vals.join(", ")}])`;
  }

  printList(kind: "print" | "vprint") {
    const vals: string[] = [], list = this.listStart(vals);
    do vals.push(this.expr(list));
    while (this.eat(","));
    // print x: Magma level; print x: Maximal etc. are ignored; a name that isn't a level is Magma's error at it
    if (this.eat(":")) {
      const t = this.peek();
      if (t.t === "id" && RESERVED_NAMES.has(t.v)) this.fail(`'${t.v}' is reserved, not a print level`, t);
      const level = this.ident();
      // (once the statement is read: print 1: Bogus +; is bad syntax at the +)
      if (!PRINT_LEVELS.has(level) && this.at(";")) throw new MagmaSyntaxError(`Bad print level "${level}"`, t.line, t.col, true, true);
    }
    this.expect(";");
    // (each value's all, as for a, b; at a statement)
    this.emit(`_m._print_values([${vals.map((v) => this.all(v)).join(", ")}]${kind === "print" && this.atTop() ? ", _mhistory" : ""})`);
  }

  printStmt() {
    this.expect("print");
    this.printList("print");
  }

  /** The flag, and the level, of a vprint, vprintf or vtime statement, whose word is next: a test of whether the flag
   * is at that level now. */
  verboseTest() {
    const word = this.next().v, flag = this.ident(), level = this.eat(",") ? `, ${this.expr()}` : "";
    this.expect(":");
    return `_m._verbose(${JSON.stringify(word)}, ${JSON.stringify(flag)}${level})`;
  }

  /** vprint and vprintf: what they print is evaluated only when it is printed. */
  verbose(print: () => void) {
    this.emit(`if ${this.verboseTest()}:`);
    this.block(print);
  }

  /** vtime: the statement is run anyway, its time printed only when the flag is set. */
  vtimeStmt() {
    this.emit(`_m._time_start(${this.verboseTest()})`);
    this.timed();
  }

  printfStmt() {
    this.expect("printf");
    this.printfArgs();
  }

  printfArgs() {
    const args: string[] = [], list = this.listStart(args);
    do args.push(this.expr(list));
    while (this.eat(","));
    this.expect(";");
    this.emit(`_m._printf(${args.join(", ")})`);
  }

  /** Whether the reserved word w (one that this lexer reads as a name) stands here. */
  atWord(w: string) {
    const t = this.peek();
    return t.t === "id" && !t.quoted && t.v === w;
  }

  // (how many try statements around the one being parsed, and the variables that calls in the innermost pass by reference)
  private tries = 0;
  private tryRefs: Set<string> | null = null;

  /** try ... catch e ... end try: the first statements in a Python try whose handler asks _m._caught for the error
   * object (or, for a refusal of Sagebrush's own, goes on with the error); e's statements after it, not in the
   * handler, where an error in them would be one more level of Python's.  Magma: neither part is left by break or
   * continue; e is its statements' own, as a loop's variable is (loopVar), but they may assign it. */
  tryStmt() {
    this.next();
    if (this.atWord("catch")) this.fail("expected a statement", this.peek());
    const err = this.fresh(), saveLoops = this.loops, saveRefs = this.tryRefs, fn = this.fns[this.fns.length - 1];
    const refs = this.tryRefs = new Set<string>();
    this.loops = [];
    this.tries++;
    try {
      const mark = this.out.length, held = this.holds;
      this.holds = false;
      this.emit("");
      this.emit("try:");
      this.block(() => {
        this.statements(["catch", "end"]);
        this.emit(`${err} = None`);
      });
      if (!this.atWord("catch")) this.fail("expected 'catch'");
      // (_miters is there when a loop over a set stands somewhere before: hasIterators)
      const iters = this.hasIterators ? "(_miters, len(_miters))" : "None";
      this.out[mark] = `${this.ind}${err} = _m._try(), ${iters}`;
      this.emit("except Exception as _mte:");
      this.block(() => {
        if (this.holds) this.emit("_mt0 = None");
        this.emit(`${err} = _m._caught(_mte, *${err}, _mpos${fn ? `, ${fn.name}, locals()` : ""})`);
      });
      this.holds ||= held;
      this.next();
      const name = pyName(this.ident());
      this.tryRefs = saveRefs;
      if (this.at("end")) this.fail("expected a statement");
      this.emit(`if ${err} is not None:`);
      this.block(() => {
        // (the variables that a procedure had when the error ended it keep what it did to them)
        // (at the top level they have it already)
        for (const r of this.atTop() ? [] : refs) {
          this.emit(`if ${JSON.stringify(r)} in ${err}[1]:`);
          this.block(() => {
            this.emit(`${r} = ${err}[1][${JSON.stringify(r)}]`);
            this.wrote(r);
            this.unwrote(r); // (a quantifier there found no witness)
          });
          saveRefs?.add(r);
        }
        const [own, restore] = this.loopVar(name);
        this.emit(`${own.py} = ${err}[0]`);
        this.enterBody([{ ...own, error: true }]);
        if (this.capturing) this.uses.push({ name: own.py, bound: false, kind: "w" });
        this.statements(["end"]);
        this.leaveBody();
        restore();
      });
    } finally {
      this.loops = saveLoops;
      this.tryRefs = saveRefs;
      this.tries--;
    }
    this.expect("end");
    if (!this.atWord("try")) this.fail("expected 'try'");
    this.next();
    this.expect(";");
  }

  errorStmt() {
    const at = this.peek(), pos = `(${at.line}, ${at.col})`;
    this.expect("error");
    if (this.eat("if")) {
      const c = this.expr();
      this.expect(",");
      const args: string[] = [], list = this.listStart(args);
      do args.push(this.expr(list));
      while (this.eat(","));
      this.expect(";");
      this.emit(`if _m._bool(${c}): _m._error([${args.join(", ")}], ${pos})`);
      this.returned = false;
      return;
    }
    const args: string[] = [], list = this.listStart(args);
    do args.push(this.expr(list));
    while (this.eat(","));
    this.expect(";");
    this.emit(`_m._error([${args.join(", ")}], ${pos})`);
    this.returned = true;
  }

  // ---- functions
  params(close: string, defer = false): { py: string[]; refs: string[]; opts: string[]; optNames: string[]; names: string[]; later: Later[] } {
    const py: string[] = [], refs: string[] = [], opts: string[] = [], optNames: string[] = [], names: string[] = [];
    // (defer: a default is only skipped here, its tokens' span kept: the body reads it when the function is
    // called, after the arguments are bound (optionalDefaults), as Magma evaluates it)
    const later: Later[] = [];
    // (a name given twice: Magma's error at the second, never a definition Python can't compile)
    const seen = new Set<string>();
    let magmaName = ""; // (the name as written, the frames' (the last fresh() read))
    const fresh = () => {
      const t = this.peek();
      magmaName = this.ident();
      const name = pyName(magmaName);
      if (seen.has(name)) this.reject(t, `Illegal redeclaration of variable '${t.v}'`);
      seen.add(name);
      return name;
    };
    if (!this.at(close) && !this.at(":")) {
      do {
        const ref = this.eat("~");
        const name = fresh();
        names.push((ref ? "~" : "") + magmaName + (name === magmaName ? "" : "=" + name));
        // typed parameters: x :: RngIntElt (a Sagebrush extension: Magma 2.18-5 takes them only in an intrinsic's
        // signature), written as one token or as two :s
        if (this.eat("::")) this.ident();
        else if (this.at(":") && this.at(":", 1)) { this.next(); this.next(); this.ident(); }
        py.push(name);
        if (ref) refs.push(name);
      } while (this.eat(","));
    }
    if (this.eat(":")) {
      do {
        const tok = this.peek();
        const name = fresh();
        this.expect(":=");
        optNames.push(name);
        if (defer) {
          const at = this.i;
          this.skipExpr(close);
          later.push({ name, at, end: this.i, tok });
          opts.push(`${name}=_m._DFLT`);
        } else opts.push(`${name}=${this.expr()}`);
      } while (this.eat(","));
    }
    return { py, refs, opts, optNames, names, later };
  }

  /** Past one expression, to the "," or `close` that ends it outside any brackets (a default's span, read again
   * by readDefaults; there it must end at the same place): a function or procedure in it to its `end`, whatever its
   * body holds. */
  skipExpr(close: string) {
    const blocks = new Set(["function", "procedure", "if", "for", "while", "try", "repeat"]);
    let depth = 0;
    const start = this.i;
    for (;;) {
      const t = this.peek();
      if (t.t === "eof") break;
      if (t.t === "op" && depth === 0 && (t.v === "," || t.v === close) && this.i > start) break;
      if (depth === 0 && this.eat("where")) {
        // (where q, r is V: its commas are the names')
        while (this.peek().t === "id" && this.at(",", 1)) { this.next(); this.next(); }
        continue;
      }
      if (t.t === "op" && OPEN.has(t.v)) depth++;
      else if (t.t === "op" && SHUT.has(t.v)) depth--;
      else if (t.t === "kw" && (blocks.has(t.v) || (t.v === "case" && !this.at("<", 1)))) depth++;
      else if (t.t === "kw" && t.v === "until") depth--;
      else if (t.t === "kw" && t.v === "end") {
        // (end function, end if, ...: its word too)
        depth--;
        this.next();
      }
      this.next();
    }
  }

  /**
   * An expression parsed where no statement can go (a func< >'s body or default, a lambda's): the functions defined
   * in it (function ... end function, which are statements, `def`s) are made by a factory defined before the
   * statement, given the values they read from around them (the func< >'s parameters and captures, read here), and
   * called where the expression is evaluated, so that each evaluation makes them anew with those values.
   */
  lambdaSafe(parse: () => string): string {
    this.hoisted.push([]);
    let v: string, h: string[];
    try {
      v = parse();
    } finally {
      h = this.hoisted.pop()!;
    }
    if (!h.length) return v;
    const names: string[] = [];
    const body = h.map((l) => l.replace(/\u0000([ras])(\d+)\u0000/g, (_m, kind: string, ks: string) => {
      const n = this.uses[Number(ks)].name;
      if (!names.includes(n)) names.push(n);
      return kind === "a" ? `_m._assigned_name(lambda: ${n})` : n;
    }));
    // (the functions, and the factories of func< >s in it, defined at its level)
    const defs = h.flatMap((l) => /^def (_mf(?:ac)?\d+)\(/.exec(l)?.[1] ?? []);
    const fac = this.fresh("_mfac");
    // (taken by the func< > around it when it is made, as a keyword default: the factory's name is only this
    // translation's, and another input's may reuse it)
    this.facs[this.facs.length - 1]?.push(fac);
    this.hoisted[this.hoisted.length - 1].push(`def ${fac}(${names.join(", ")}):`, ...body.map((l) => "    " + l), `    return (${defs.map((d) => d + ", ").join("")})`);
    const reads = names.map((n) => this.useVar(n, "r"));
    return `(lambda ${defs.join(", ")}: ${v})(*${fac}(${reads.join(", ")}))`;
  }

  /**
   * The defaults of the optional parameters `later`, read in a function's scope (its parameters bound; each optional
   * one bound only once its own default is read, as Magma reads them in order at each call): each one's code.  A
   * function in one is defined just before it (`hoist`: in a function's body).  A default that reads an optional
   * parameter declared after it never reads that parameter: `bad` gets the name, the read and the declaration (the
   * definition is refused, readCheck).
   */
  readDefaults(later: Later[], hoist: boolean, bad: Map<string, { read: Tok; decl: Tok }>, each?: (name: string, v: string) => void): { name: string; v: string }[] {
    const back = this.i;
    const binds = this.bindings[this.bindings.length - 1];
    for (const d of later) binds.delete(d.name);
    const out: { name: string; v: string }[] = [];
    try {
      later.forEach((d, k) => {
        this.i = d.at;
        const u0 = this.uses.length, mark = this.out.length, ind = this.ind;
        if (hoist) this.hoisted.push([]);
        let v: string;
        try {
          v = hoist ? this.expr() : this.lambdaSafe(() => this.expr());
        } finally {
          if (hoist) {
            const h = this.hoisted.pop()!;
            if (h.length) this.out.splice(mark, 0, ...h.map((l) => ind + l));
          }
        }
        if (this.i !== d.end) this.fail("this optional parameter's default is not supported yet", this.toks[d.at], true);
        for (const u of this.uses.slice(u0)) {
          const at = later.findIndex((x, j) => j >= k && x.name === u.name);
          if (at >= 0 && !u.bound && u.tok && !bad.has(u.name)) bad.set(u.name, { read: u.tok, decl: later[at].tok });
        }
        out.push({ name: d.name, v });
        // (its code where it is read, before the next one's: a function in the next sees it filled)
        each?.(d.name, v);
        binds.set(d.name, "var");
      });
    } finally {
      for (const d of later) binds.set(d.name, "var");
      this.i = back;
    }
    return out;
  }

  /** Where a function is defined, the check of each optional parameter a default before it reads (`bad`): the name
   * undeclared there is Magma's error at the read; declared, the parameter is its redeclaration. */
  readCheck(bad: Map<string, { read: Tok; decl: Tok }>): string[] {
    return [...bad].map(([n, { read, decl }]) => {
      const r = (this.capturing || this.compRead) ? this.useVar(n, "s") : n;
      return `_m._redeclared(lambda: ${r}, ${JSON.stringify(n)}, (${read.line}, ${read.col}), (${decl.line}, ${decl.col}))`;
    });
  }

  /** Names declared by `forward` and not defined yet: a function reads
   * them when it is called (the definition fills the cell, _m._FWD). */
  // forward f: name -> the scope it was declared in
  private forwards = new Map<string, number>();
  // (the top-level names some forward has declared, in this input or the session's earlier ones: an assignment to
  // one asks whether it is unresolved still, _m._fill_in)
  private topForwards = new Set<string>();
  /** Whether a forward of this name stands before this place, in its scope. */
  private forwardHere(name: string) {
    return this.scopeId === 0 ? this.topForwards.has(name) : this.forwards.get(name) === this.scopeId;
  }
  private localsOpen = false; // a function's `local` declarations may still come

  /** A function's parameters, read from the token at `from` on: none is a reference. */
  noRefs(refs: string[], from: number) {
    if (refs.length) this.reject(this.toks.slice(from, this.i).find((t) => t.v === "~" && t.t === "op")!, "Reference parameters are only allowed in procedures");
  }

  /**
   * function/procedure ... end function; as a Python def named `name`.
   * Its free names are captured when the def runs (keyword-only default
   * arguments, copied): Magma's functions take their values when they are
   * made.  `own` is the function's Magma name, which its body reads as the
   * function itself (recursion). With `late`, collect the captures for the
   * caller to pass to a factory at the point of evaluation.
   */
  functionBody(kind: "function" | "procedure", name: string, own: string | undefined, frame: Frame, late?: Late) {
    this.expect("(");
    const p0 = this.i, p = this.params(")", true);
    this.expect(")");
    if (kind === "function") this.noRefs(p.refs, p0);
    if (frame.decl) [frame.decl.n, frame.decl.refs] = [p.py.length, p.refs.length];
    const fn: Fn = { name, refs: p.refs, procedure: kind === "procedure", depth: this.capturing + 1 };
    const bad = new Map<string, { read: Tok; decl: Tok }>();
    let lines: string[] = [];
    const u0 = this.uses.length, a0 = this.assigned.length;
    const saveOut = this.out, saveInd = this.ind, saveLoops = this.loops, saveLoopVars = this.loopVars, saveIterators = this.hasIterators, saveRefs = this.tryRefs;
    this.hasIterators = false;
    this.tryRefs = null;
    this.out = lines;
    this.ind = "";
    this.loops = [];
    this.loopVars = [];
    this.emit("def"); // the signature, once the captures are known
    this.fns.push(fn);
    this.capturing++;
    this.scopeIds.push(++this.scopeCount);
    this.decls.push(new Map());
    this.bindings.push(new Map([...p.py, ...p.optNames].map((v) => [v, "var"])));
    const saveForwards = new Map(this.forwards), saveLocals = this.localsOpen;
    this.localsOpen = true;
    try {
      this.block(() => {
        // (the call's frame, for Magma's list of the calls being made when an error ends them: its parameters'
        // values then (locals(), a deleted one <unassigned>), and where in the body it happened, _mpos, set
        // before each statement: _m._frame; the handler is dropped below where it would nest the body too deep)
        this.emit("_mpos = None");
        const start = this.out.length;
        this.emit("try:");
        this.block(() => {
          // value semantics: arguments are the callee's own copies
          for (const v of [...p.py, ...p.optNames]) if (!p.refs.includes(v)) this.emit(`${v} = _m._own(${v})`);
          // (a reference to a variable that has no value yet: none here either)
          for (const v of p.refs) this.emit(`if ${v} is _m._UNASSIGNED: del ${v}`);
          // (an optional parameter not given: its default, read now)
          this.readDefaults(p.later, true, bad, (n, v) => {
            this.emit(`if ${n} is _m._DFLT:`);
            this.block(() => this.emit(`${n} = ${v}`));
            this.emit(`${n} = _m._own(${n})`); // (the callee's own copy, as of an argument)
          });
          this.returned = false;
          this.statements(["end"]);
          if (frame.decl) frame.decl.returns = this.returned;
          this.emit(fn.procedure ? `return ${this.procReturn(fn)}` : "_m._no_return()");
        });
        this.emit("except Exception as _mfe:");
        this.block(() => {
          this.emit(`_m._frame(_mfe, _mself[0], locals(), _mpos)`);
          this.emit("raise");
        });
        if (this.hasIterators) {
          // Separate _mpos from try: so withoutFrame(s) keeps this required cleanup.
          this.out.splice(start, 0, this.ind + "_miters = []");
          this.emit("finally:");
          this.block(() => this.emit("while _miters: _miters.pop().close()"));
        }
      });
    } finally {
      this.capturing--;
      this.fns.pop();
      this.scopeIds.pop();
      this.bindings.pop();
      this.decls.pop();
      this.forwards = saveForwards;
      this.localsOpen = saveLocals;
      this.out = saveOut;
      this.ind = saveInd;
      this.loops = saveLoops;
      this.tryRefs = saveRefs;
      this.loopVars = saveLoopVars;
      this.hasIterators = saveIterators;
    }
    this.expect("end");
    this.expect(kind);
    const u1 = this.uses.length;
    const locals = new Set<string>(); // the body's own variables (it assigns them)
    for (let k = u0; k < u1; k++) {
      const u = this.uses[k];
      if (!u.done && (u.kind === "w" || u.kind === "p" || u.kind === "l" || u.kind === "d")) locals.add(u.name);
    }
    for (let k = u0; k < u1; k++) {
      const u = this.uses[k];
      if (u.done || u.bound || locals.has(u.name) || (u.kind !== "r" && u.kind !== "s")) continue;
      // (a forward name is captured like a variable: it holds the cell)
      if (u.name === own) [u.res, u.done] = ["_mself[0]", true];
    }
    const free = this.classify(u0, u1, [...p.py, ...p.optNames], "fn").filter((n) => !bad.has(n));
    // the captures: a name not assigned when the function is made raises
    // here (Magma's compile-time error for the definition)
    const caps = free.map((n) => this.capture(n, u0, u1));
    const checks = this.readCheck(bad);
    // (the signature binds by keyword only the parameters it declares, as Magma's: its arguments positional only,
    // its captured names in one tuple of a name no Magma name becomes (_mcaps, unpacked first in the body), any
    // other keyword gathered in _mkw and refused before the body runs (_m._kw_refuse), #7438; a procedure with
    // references also takes _mal, which of them the call passed one variable at)
    const capNames = free;
    const mal = fn.procedure && fn.refs.length >= 2 ? ["_mal=None"] : [];
    const captures = caps.map((c) => c.slice(c.indexOf("=") + 1));
    // (a function that is all of an assignment's right side is defined just before it, as is one that captures nothing)
    if (late && !late.arm && (!caps.length || (late.whole && this.at(";")))) late.off = true;
    if (late && !late.off) late.values.push(...captures);
    const kwonly = [...p.opts, ...(caps.length ? [late && !late.off ? "_mcaps=_mvalues" : `_mcaps=(${captures.join(", ")},)`] : []), ...mal, "_mself=[None]"];
    const sig = [...p.py, ...(p.py.length ? ["/"] : []), ...(kwonly.length ? ["*", ...kwonly] : []), "**_mkw"];
    lines[0] = `def ${name}(${sig.join(", ")}):`;
    const pro = [`    if _mkw: _m._kw_refuse(_mself[0], _mkw)`];
    if (capNames.length) pro.push(`    ${capNames.join(", ")}, = _mcaps`);
    lines.splice(1, 0, ...pro);
    lines = lines.map((l) => this.resolveUses(l, u0, u1));
    // (its handlers dropped where it would nest past the bound where it is (a function's own check sees only the
    // depth inside the one around it): its own first, then, if that isn't enough, all those of the functions defined
    // in it at once, so the depth is checked at most three times however many functions it holds)
    const ind = late && !late.off ? saveInd + "    " : saveInd;
    if (tooDeep(lines.map((l) => ind + l))) {
      lines = withoutFrame(lines);
      if (tooDeep(lines.map((l) => ind + l))) lines = withoutFrames(lines);
    }
    // (what its frame shows, and how it prints: function(x) ... end function)
    lines.push(`_m._fninfo(${name}, ${frameLabel(frame)}, ${frame.line}, ${paramNames(p.names)}, ${fn.procedure ? "True" : "False"}, ${JSON.stringify(p.optNames.join(","))})`);
    // (the function itself, as its body calls it and as its errors name it: in a cell of its own, since the next round
    // of a loop around it, or a later cell of a session, gives another function the def's name)
    lines.push(`${name}.__kwdefaults__["_mself"][0] = ${name}`);
    if (mal.length) lines.push(`${name}._mal_ok = True`);
    // (which of its parameters are references: _m._refcall refuses a ~x given to another)
    if (fn.refs.length) lines.push(`${name}._mrefs = (${fn.refs.map((v) => `${p.py.indexOf(v)}, `).join("")})`);
    if (checks.length) lines = [...checks, ...lines];
    this.assigned.length = a0;
    if (!this.capturing && !this.compRead) this.uses.length = 0;
    return lines;
  }

  /** A function's capture of the free name n (its uses are uses[u0, u1)):
   * a keyword-only default argument, taken when the function is made; a
   * name not assigned then is Magma's undeclared-identifier error at its
   * first read. */
  capture(n: string, u0: number, u1: number): string {
    const t = this.uses.slice(u0, u1).find((u) => u.name === n && !u.bound && u.tok)?.tok;
    const read = (this.capturing || this.compRead) ? this.useVar(n, "s", t) : n;
    return `${n}=_m._capture(lambda: ${read}, ${JSON.stringify(n)}${t ? `, (${t.line}, ${t.col})` : ", None"})`;
  }

  namedFunction() {
    const kind = this.next().v as "function" | "procedure";
    const t = this.peek();
    const name = pyName(this.ident());
    // a def name of its own, so that a later function of the same name
    // doesn't change what this one calls recursively
    const def = this.fresh("_mf");
    const was = this.bound(name);
    // (its own name, read in its body, is the function: a call not wrapped)
    const had = this.bindings[this.bindings.length - 1].has(name);
    this.bind(name, kind === "procedure" ? "proc" : "fn");
    const decl: Decl = { n: -1, procedure: kind === "procedure", refs: 0, returns: true };
    const mine = this.decls[this.decls.length - 1], prev = mine.get(name);
    mine.set(name, decl);
    const lines = this.functionBody(kind, def, name, { label: t.v, line: t.line, decl });
    // (defined inside an if, say, after another one of its name: which of the two holds is known when it runs)
    if (had && this.stmtLevel > 1 && (!prev || prev.n !== decl.n || prev.refs !== decl.refs || prev.procedure !== decl.procedure || !prev.returns)) decl.n = -1;
    this.expect(";");
    lines.push(`_m._named(${def}, ${JSON.stringify(name)})`);
    // fills the cell of a forward of this name declared in the same scope;
    // at the top level, the unresolved forward the name holds (from a
    // forward in this input or an earlier one); a local definition never
    // fills an outer forward
    if (this.scopeId === 0 || this.forwardHere(name))
      lines.push(`_m._define_in(${this.scopeId ? "locals()" : "globals()"}, ${JSON.stringify(name)}, ${def})`);
    for (const l of lines) this.emit(l);
    this.declareGlobal(name, t);
    // (a function where a procedure was, or the other way round, in an if that may not run: known when it runs)
    this.bind(name, was === (kind === "procedure" ? "fn" : "proc") ? "var" : kind === "procedure" ? "proc" : "fn");
    this.emit(`${name} = ${def}`);
    this.wrote(name);
  }

  // ---- expressions: Python source strings
  // A call's several return values (return x, y;): in an expression, its
  // first (Magma's [ f(2) ], f(2) + 1, Abs(f(2))); all of them where the
  // call is all there is to a statement (f(2); and print f(2), 7;), to a
  // return, to func< >'s body, or to a multiple assignment's right side
  // (checked against Magma 2.18).  A call is emitted as _m._first(CALL),
  // and `calls` maps that text (and the text of it in parentheses) to the
  // bare call, for those contexts (all()).
  private calls = new Map<string, string>();
  // (calls of procedures through _m._call, with their direct form: for one that is a whole statement)
  private directs = new Map<string, string>();
  /** What a function defined by its name in this input declares, by lexical scope as bindings: null for a name that
   * isn't such a function's; unknown (n: -1) for one of an earlier input. */
  private decls: Map<string, Decl>[] = [new Map()];
  // (the names a call of which can't be known from the one definition read so far: _m._call looks at what they hold)
  private unsettled: ((name: string, at: number) => boolean) | null = null;
  /** The names of this input that get a value in more than one way: defined or assigned twice (in a branch not taken, in
   * a loop after the call, by a definition Magma rejects), given to a procedure as ~f, a quantifier's witness, or the
   * variable of a loop, a comprehension or a where, which are read after the calls of them.  By the tokens alone, so a
   * name too many is possible: its calls go through _m._call, with the same answers.  Said for the call at a token: what
   * another function's body gives its own variables says nothing about it. */
  private unsettledAt(name: string, at: number): boolean {
    if (this.unsettled) return this.unsettled(name, at);
    // (body: the program is 0, each function's or procedure's body the next; how often each gives a name a value)
    type Body = { up: number; times: Map<string, number> };
    const T = this.toks, bodies: Body[] = [{ up: -1, times: new Map() }], body = new Int32Array(T.length);
    let b = 0;
    const given = (n: string, by = 1) => void bodies[b].times.set(pyName(n), (bodies[b].times.get(pyName(n)) ?? 0) + by);
    for (let k = 0; k < T.length; k++) {
      const v = T[k].t === "str" ? "" : T[k].v;
      if (v === "function" || v === "procedure") {
        if (T[k - 1]?.t === "kw" && T[k - 1].v === "end") b = Math.max(bodies[b].up, 0);
        else {
          if (T[k + 1]?.t === "id") given(T[k + 1].v);
          b = bodies.push({ up: b, times: new Map() }) - 1;
        }
      } else if (v === "~" && T[k + 1]?.t === "id") given(T[k + 1].v, 2);
      else if (v === "in" || v === "is" || v === ":=") {
        // (the names a, b before it: a, b in S; where a, b is v; a, b := v)
        let q = k - 1;
        const names: string[] = [];
        while (T[q]?.t === "id") {
          names.push(T[q].v);
          if (T[q - 1]?.v !== ",") break;
          q -= 2;
        }
        for (const n of names) if (v === ":=" && T[q - 1]?.v !== "where") given(n); else given(n, 2);
      }
      body[k] = b;
    }
    const witnesses = new Set([...this.witnesses].map(pyName));
    this.unsettled = (n, k) => {
      let times = witnesses.has(n) ? 2 : 0;
      for (let q = body[k]; q >= 0 && times < 2; q = bodies[q].up) times += bodies[q].times.get(n) ?? 0;
      return times > 1;
    };
    return this.unsettled(name, at);
  }

  private declared(name: string): Decl | null {
    for (let k = this.bindings.length - 1; k >= 0; k--) {
      const b = this.bindings[k].get(name);
      if (b) return b !== "var" ? this.decls[k].get(name) ?? { n: -1, procedure: false, refs: 0, returns: false } : null;
    }
    return null;
  }
  private firstValue(call: string): string {
    const e = `_m._first(${call})`;
    this.calls.set(e, call);
    return e;
  }

  all(code: string): string {
    return this.calls.get(code) ?? code;
  }

  exprStatement(list: ItemList): { code: string; refs: Target[] } {
    const refs: Target[] = [], saveSink = this.refSink, saveCalls = this.refCalls;
    this.refSink = refs;
    this.refCalls = [];
    let from = this.i;
    try {
      const e = this.deeper(() => this.selectExpr());
      // (the call with references is the statement, but for parentheses around it: no part of a tuple, of a sum)
      let to = this.i;
      const calls = this.refCalls, is = () => calls.length === 1 && calls[0].from === from && calls[0].to === to;
      while (calls.length && !is() && this.toks[from]?.v === "(" && this.toks[to - 1]?.v === ")") from++, to--;
      if (calls.length && !is()) this.reject(calls[0].at, "References are only allowed as procedure call arguments (function call attempted)");
      return { code: this.at("where") ? this.where(e, list, 0) : e, refs };
    } finally {
      this.refSink = saveSink;
      this.refCalls = saveCalls;
    }
  }
  private refSink: Target[] | null = null;
  private refCalls: { from: number; to: number; at: Tok }[] = []; // (the statement's calls with references: their tokens)
  private lastRef: Tok | null = null; // (the ~ of the last call of a statement with references)

  /** An expression with its where clauses.  In a list of them, one reaches over the items before it too (list). */
  expr(list?: ItemList): string {
    const start = list ?? this.listStart([]), refs = this.refSink?.length ?? 0;
    const e = this.deeper(() => this.selectExpr());
    return this.at("where") ? this.where(e, start, refs) : e;
  }

  /** What a where clause of a later item needs to know of the list of expressions that starts here. */
  listStart(items: string[]): ItemList {
    return { items, uses: this.uses.length, witnesses: this.witnessDepths.length };
  }

  /**
   * E where x is V [where y is W ...], or x := V, or x, y is V for V's first values (checked against Magma 2.18-5):
   * E's value with x bound to V's, x read as it is outside in V, which is evaluated first and once.  It binds less
   * than select, and more than a comma; but in a list, x is bound in the items before E as well: [x, x where x is 3, x]
   * is 3, 3 and the x outside.  A Python comprehension over the one value is that scope: V is evaluated outside it,
   * only x is its own, and a quantifier's witness inside it is the scope's around it.  No call with references is
   * inside: refs, how many refSink held before E.
   */
  where(e: string, list: ItemList, refs: number): string {
    const items = list.items, sink = this.refSink;
    const noRefs = () => {
      if (sink && sink.length > refs) this.reject(this.lastRef!, "References are only allowed as procedure call arguments (function call attempted)");
    };
    noRefs();
    while (this.at("where")) {
      const at = this.next();
      const ids: Tok[] = [];
      do {
        ids.push(this.peek());
        this.ident();
      } while (this.eat(","));
      if (!this.eat(":=")) this.expect("is");
      const u1 = this.uses.length, w1 = this.witnessDepths.length;
      const v = this.deeper(() => this.selectExpr());
      noRefs();
      const names = ids.map((t) => pyName(t.v));
      for (let k = list.witnesses; k < w1; k++) {
        const bad = this.witnessDepths[k] === this.capturing && this.witnessToks[k].find((w) => names.includes(pyName(w.v)));
        // (Magma assigns the where's own variable, which Python's := can't)
        if (bad) this.reject(bad, `a quantifier's witness ${bad.v} inside where ${bad.v} is ... is not supported yet`);
      }
      const aliased = this.aliasedRefs();
      const renamed = new Map(names.filter((n) => aliased.includes(n)).map((n) => [n, this.fresh(`_ml${n}_`)]));
      if (list.sets) this.bindUses(list.uses, list.sets[0], names, renamed);
      // (a reference ~z[i] before it is the variable outside, and its index is read there)
      let from = list.sets ? list.sets[1] : list.uses;
      for (const ref of list.refs ?? []) {
        const same = ids.find((_t, k) => names[k] === ref.name);
        if (same) this.reject(same, `where ${same.v} is ... around a change of the variable ${same.v} outside is not supported yet`);
        this.bindUses(from, ref.from, names, renamed);
        from = ref.to;
      }
      this.bindUses(from, u1, names, renamed);
      const skip = ids.flatMap((t, k) => (t.v === "_" ? [`${k}, `] : []));
      const value = names.length === 1 ? v : `_m._where_values(${this.all(v)}, ${names.length}, (${at.line}, ${at.col})${skip.length ? `, (${skip.join("")})` : ""})`;
      const target = names.map((n) => renamed.get(n) ?? n);
      // (the call may not return a later value, t, y is IsSquare(2): y has none then, and only reading it is an error.
      // So the code runs in the second round of a loop whose first binds the names that have one)
      // (each name a scope of its own: one without a value says nothing of the names after it, _,_,s)
      const several = (code: string, from: string) => {
        const vs = this.fresh();
        const inner = target.reduceRight((c, n, k) => {
          const [out, round] = [this.fresh(), this.fresh()];
          return `[${out} for ${out} in ([],) for ${round} in (0, 1) if not ${round} or not ${out}.append(${c}) for ${n} in _m._where_value(${vs}, ${k}, ${round})][-1][0]`;
        }, code);
        return `[${inner} for ${vs} in (${from},)][0]`;
      };
      // (the value kept for the items evaluated after the first)
      const kept = items.length ? this.fresh() : "";
      let first = true;
      const bound = (text: string) => {
        // (assigned x: this x, never the session's or an intrinsic of that name)
        const own = (c: string) => names.reduce((t, n) => t.split(`_m._assigned_name(lambda: ${n}, ${JSON.stringify(n)}, _msess)`).join(`_m._assigned_name(lambda: ${n})`), c);
        const code = own(text);
        const from = !kept ? value : first ? `(${kept} := ${value})` : kept;
        first = false;
        const scope = (c: string) => (names.length === 1 ? `[${c} for ${target[0]} in (${from},)][0]` : several(c, from));
        const all = this.calls.get(text), out = scope(code);
        if (all !== undefined) this.calls.set(out, scope(own(all)));
        return out;
      };
      if (list.sets) e = bound(e);
      items.forEach((code, k) => {
        if (!list.refs?.some((ref) => ref.item === k)) items[k] = bound(code);
      });
      if (!list.sets) e = bound(e);
    }
    return e;
  }

  selectExpr(): string {
    const c = this.orExpr();
    // (the arms in their own method: every parenthesis passes through this
    // frame, so its size bounds how deep a 250 KB stack reaches before the
    // nesting limit refuses the statement)
    return this.eat("select") ? this.selectArms(c) : c;
  }

  selectArms(c: string): string {
    // Record reads as in comprehension sets, so a binder inside an
    // arm (e.g. [f : f in S]) can mark its own names. Nested selects
    // contribute their reads to the outer check.
    const check = this.atTop(), from = this.uses.length;
    const hoist = this.hoisted[this.hoisted.length - 1], mark = hoist.length;
    let a: string, b: string;
    if (check) this.compRead++;
    try {
      a = this.expr(); // (up to the else, which ends its where clauses)
      this.expect("else");
      b = this.deeper(() => this.selectExpr());
    } finally {
      if (check) this.compRead--;
    }
    // Look up free names after the condition has bound any witnesses.
    // Both arms need declared names, but only the chosen arm runs.
    const names: string[] = [];
    if (check) {
      const seen = new Set<string>();
      for (const u of this.uses.slice(from)) {
        if (u.done || u.bound || seen.has(u.name)) continue;
        // A nested quantifier binds its witness when its arm runs.
        if (u.kind === "w") seen.add(u.name);
        if ((u.kind !== "r" && u.kind !== "s") || !u.tok) continue;
        seen.add(u.name);
        names.push(`_m._declared_at(lambda: ${u.name}, (${u.tok.line}, ${u.tok.col}))`);
      }
      this.resolveTopReads(from);
      const resolve = (s: string) => this.resolveUses(s, from, this.uses.length);
      a = resolve(a);
      b = resolve(b);
      for (let k = mark; k < hoist.length; k++) hoist[k] = resolve(hoist[k]);
      this.uses.length = from;
    }
    const cond = names.length ? `(${c}, ${names.join(", ")})[0]` : c;
    return `(${a} if _m._bool(${cond}) else ${b})`;
  }

  orExpr(): string {
    const w0 = this.chainMark();
    const first = this.andExpr();
    const steps: Parameters<Parser["chain"]>[1] = [];
    while (this.at("or") || this.at("xor")) {
      const op = this.next().v, w = this.witnessDepths.length;
      const r = this.andExpr();
      steps.push({ nest: (l) => (op === "or" ? `(_m._bool(${l}) or _m._bool(${r}))` : `(_m._bool(${l}) != _m._bool(${r}))`), op: JSON.stringify(op), r, pos: "None", w });
    }
    return this.chain(first, steps, w0);
  }

  andExpr(): string {
    const w0 = this.chainMark();
    const first = this.notExpr();
    const steps: Parameters<Parser["chain"]>[1] = [];
    while (this.eat("and")) {
      const w = this.witnessDepths.length;
      const r = this.notExpr();
      steps.push({ nest: (l) => `(_m._bool(${l}) and _m._bool(${r}))`, op: '"and"', r, pos: "None", w });
    }
    return this.chain(first, steps, w0);
  }

  notExpr(): string {
    if (this.eat("not")) return `(not _m._bool(${this.deeper(() => this.notExpr())}))`;
    return this.cmpExpr();
  }

  cmpExpr(): string {
    const l0 = this.setExpr();
    const ops: Record<string, string> = { eq: "_eq", ne: "_ne", lt: "_lt", le: "_le", gt: "_gt", ge: "_ge", in: "_in", notin: "_notin", subset: "_subset", notsubset: "_notsubset", cmpeq: "_same", cmpne: "_cmpne" };
    const t = this.peek();
    if (t.t === "kw" && ops[t.v]) {
      const l = this.look(l0);
      this.next();
      const r = this.look(this.setExpr());
      // eq, ne, in and notin refuse values of different kinds, pointing at
      // the operator
      if (t.v !== "cmpeq" && t.v !== "cmpne") return `_m.${ops[t.v]}(${l}, ${r}, (${t.line}, ${t.col}))`;
      return `_m.${ops[t.v]}(${l}, ${r})`;
    }
    if (this.at("is")) this.fail("'is' is not supported");
    return l0;
  }

  // (cat binds tighter than * / div mod, + - and the set operators, looser than ^ and the unary operators, as Magma 2.18-5
  // reads it: 2/1 cat [1] is 2/(1 cat [1]), (1/2) + 2 cat [1] is (1/2) + (2 cat [1]))
  catExpr(): string {
    const w0 = this.chainMark();
    const first = this.unary();
    const steps: Parameters<Parser["chain"]>[1] = [];
    while (this.at("cat")) {
      const t = this.next(), w = this.witnessDepths.length;
      const r = this.unary(), pos = `(${t.line}, ${t.col})`;
      steps.push({ nest: (l) => `_m._cat(${l}, ${r}, ${pos})`, op: "_m._cat", r, pos, w });
    }
    return this.chain(first, steps, w0);
  }

  // The set operators bind looser than + and -, each its own level, from the loosest: join, diff, sdiff, meet
  // (Magma 2.18-5: {3} join {1,2} meet {2} is {2, 3}, {1,2,3} diff {2} join {2} is {1, 2, 3}, {1,2} diff {2}
  // sdiff {2,3} is {1, 2}, and 1 + {2} meet {2} cat [1] is (1 + {2}) meet ({2} cat [1]), its error at the +)
  setExpr(): string {
    // (each level calls the next, a fixed four deep, then + and -: bounded, so no charge of its own)
    // (a level's chain nested in its operands adds up: d diff E diff E ... join E join E, or a parenthesized chain
    // as an operand, is one flat chain of calls when the operands' bracket depth and the steps together pass
    // CHAIN_FLAT, as a single long chain is)
    const ops = ["join", "diff", "sdiff", "meet"];
    const level = (k: number): string => {
      if (k === ops.length) return this.addExpr();
      const w0 = this.chainMark();
      const first = level(k + 1);
      const steps: Parameters<Parser["chain"]>[1] = [];
      let d = 0;
      while (this.at(ops[k])) {
        const t = this.next(), w = this.witnessDepths.length;
        const f = `_m._${t.v}`;
        const r = level(k + 1), pos = `(${t.line}, ${t.col})`;
        d = Math.max(d, bracketDepth(r));
        steps.push({ nest: (l) => `${f}(${l}, ${r}, ${pos})`, op: f, r, pos, w });
      }
      return steps.length ? this.chain(first, steps, w0, Math.max(d, bracketDepth(first))) : first;
    };
    return level(0);
  }

  // + - * / div mod ^ go through runtime helpers, which refuse what only
  // Python gives a meaning ("ab" * 3, [1] + [2], true + 1) with Magma's
  // error at the operator
  addExpr(): string {
    const w0 = this.chainMark();
    const first = this.mulExpr();
    const steps: Parameters<Parser["chain"]>[1] = [];
    while (this.at("+") || this.at("-")) {
      const t = this.next(), w = this.witnessDepths.length;
      const f = `_m.${t.v === "+" ? "_add" : "_sub"}`;
      const r = this.mulExpr(), pos = `(${t.line}, ${t.col})`;
      steps.push({ nest: (l) => `${f}(${l}, ${r}, ${pos})`, op: f, r, pos, w });
    }
    return this.chain(first, steps, w0);
  }

  mulExpr(): string {
    const i0 = this.i, w0 = this.chainMark();
    const first = this.catExpr();
    const i1 = this.i;
    const steps: Parameters<Parser["chain"]>[1] = [];
    while (this.at("*") || this.at("/") || this.at("div") || this.at("mod")) {
      const t = this.next();
      const f = `_m.${{ "*": "_mul", "/": "_div", div: "_idiv", mod: "_mod" }[t.v]}`;
      const r0 = this.i, w = this.witnessDepths.length;
      const r = this.catExpr(), pos = `(${t.line}, ${t.col})`;
      if (t.v === "/" && !steps.length) this.zeroDenominator(i0, i1, r0, this.i);
      steps.push({ nest: (l) => `${f}(${l}, ${r}, ${pos})`, op: f, r, pos, w });
    }
    return this.chain(first, steps, w0);
  }

  /** An integer literal over a literal zero is refused as Magma reads the statement, before it runs (Magma 2.18-5:
   * `1/0`, `-(1)/0`, `1/(0)`, `1/--0`, `(-1)/(-(0))`, even in a function never called), "Illegal zero
   * denominator" at the zero; anything computed (`1/+0`, `(1+1)/0`, `1/(0+0)`, `x/0`) divides when it runs.  The
   * tokens of each operand: [from, to). */
  zeroDenominator(a0: number, a1: number, b0: number, b1: number) {
    // (a literal: any mix of ( and unary - before the digits, the )s balancing the (s after them)
    const literal = (from: number, to: number) => {
      const T = this.toks.slice(from, to), op = (x: Tok | undefined, v: string) => x?.t === "op" && x.v === v;
      let k = 0, open = 0;
      while (op(T[k], "(") || op(T[k], "-")) open += op(T[k++], "(") ? 1 : 0;
      const n = T[k];
      if (n?.t !== "num" || T.length !== k + 1 + open || !T.slice(k + 1).every((x) => op(x, ")"))) return null;
      // (the caret at its first token after the leading parentheses: the minus of -0, (-0) or -(0))
      let at = 0;
      while (op(T[at], "(")) at++;
      return { zero: /^0+$/.test(n.v), at: T[at] };
    };
    // (Magma reads one token past the zero first, and refuses only if that token can continue the expression: an
    // operator, a closer or separator, or one of the keywords below (Magma 2.18-5, each checked); anything else,
    // as in 1/0 x, 1/0 true, 1/0 is 1 and 1/0X5 (which is 0 and X5), is its bad syntax there instead.  The
    // operators that start or bind an operand of their own, ( [ { . $ # ! @ ~ ::, aren't followers here)
    // (= is a follower, as Magma reads 1/0 = 1)
    const ahead = this.toks[b1];
    const follows = ahead.t === "op" ? !ZERO_NOT_AFTER.has(ahead.v) : ahead.t === "kw" && ZERO_KW_AFTER.has(ahead.v);
    if (!follows) return;
    const a = literal(a0, a1), b = literal(b0, b1);
    if (a && b?.zero) throw new MagmaSyntaxError("Illegal zero denominator", b.at.line, b.at.col, true);
  }

  unary(): string {
    return this.deeper(() => this.unary1());
  }
  unary1(): string {
    if (this.at("-")) {
      const t = this.next();
      const e = this.unary();
      return /^\d+$/.test(e) ? `(-${e})` : `_m._neg(${e}, (${t.line}, ${t.col}))`;
    }
    if (this.at("+")) {
      const t = this.next();
      const e = this.unary();
      return /^\d+$/.test(e) ? e : `_m._uplus(${e}, (${t.line}, ${t.col}))`;
    }
    if (this.at("#")) {
      // (#x^n is (#x)^n: cardExpr)
      const c = this.cardExpr();
      if (!this.at("^")) return c;
      const t = this.next();
      return `_m._pow(${c}, ${this.unary()}, (${t.line}, ${t.col}))`;
    }
    return this.power();
  }

  /** The operand of S!x and of #x, as Magma 2.18-5 binds them: a postfix expression, not a power, so S!x^n is
   * (S!x)^n (Integers()!2^-1 is 1/2, G!(1, 2)^2 is Id(G)) and #x^n is (#x)^n (#[1, 2, 3]^2 is 9); one that starts
   * with a sign is a whole unary expression, power and all, as elsewhere (GF(7)!-3^2 is GF(7)!(-9)) */
  tightOperand(stop = false): string {
    // (a sign or # starts a unary expression: unary, whose # takes a tight operand in turn)
    // (in @'s operand a # counts its own operand only: 3 @ #S @ F is (3 @ #S) @ F, as Magma's)
    if (this.at("#")) return this.deeper(() => this.cardExpr(!stop));
    if (this.at("-") || this.at("+")) return this.unary();
    return this.postfix(stop);
  }

  /** #x and what applies to it: # takes the operand right after it, a postfix expression up to its !, @ and @@,
   * which then apply to the cardinality, as Magma 2.18-5 reads them (#K!3^2 is ((#K)!3)^2, #[1, 2, 3] @ F^2 is
   * (#[1, 2, 3] @ F)^2, Integers()!#[1, 2, 3]^-1 is (Integers()!3)^-1); a power is the caller's */
  cardExpr(apply = true): string {
    const h = this.peek();
    this.expect("#");
    // (a # in #'s operand counts its own operand only: ##S @ F is #(#S) @ F, the outer # of an integer, as Magma's)
    const inner = this.at("#") ? this.deeper(() => this.cardExpr(false)) : this.at("-") || this.at("+") ? this.unary() : this.postfix(true);
    let e = `_m._card(${this.look(inner)}, (${h.line}, ${h.col}))`;
    if (!apply) return e;
    for (let next = this.coerceOrApply(e); next !== null; next = this.coerceOrApply(e)) e = next;
    return e;
  }

  power(): string {
    const b = this.postfix();
    if (this.at("^")) {
      const t = this.next();
      return `_m._pow(${b}, ${this.unary()}, (${t.line}, ${t.col}))`;
    }
    return b;
  }

  /** A call's arguments; `inPlace`: of an intrinsic that changes its first argument, which has a value (IN_PLACE). */
  args(close: string, inPlace = false): { code: string; refs: Target[]; refPos: number[]; refAt?: Tok; kwc?: string; kwNames: string[]; nPos: number } {
    const pos: string[] = [], opts: string[] = [], refs: Target[] = [], refPos: number[] = [], list = this.listStart(pos);
    let refAt: Tok | undefined;
    const kw: [string, string][] = [];
    if (!this.at(close) && !this.at(":")) {
      do {
        if (this.at("~")) {
          const tilde = this.next(), from = this.uses.length;
          refAt ??= tilde;
          const t = this.tryLhs();
          if (!t) this.fail("expected a variable after '~'");
          if (t.kind === "name" && t.name && this.errorVar(pyName(t.name))) this.reject(tilde, `Illegal reference to error variable '${t.name}'`);
          if (t.kind === "name" && this.refSink) this.loopWrite(t.py, tilde, `Illegal reference to loop variable '${magmaName(t.py)}'`);
          // (P(~x) before x has a value: the procedure may give it one, _m._ref_value)
          if (t.kind === "name" && !(inPlace && !refs.length)) {
            t.mayBeUnassigned = true;
            t.read = `_m._ref_value(locals(), ${JSON.stringify(t.read)}${this.atTop() ? ", _msess" : ""})`;
          }
          refs.push(t);
          refPos.push(pos.length);
          (list.refs ??= []).push({ item: pos.length, from, to: this.uses.length, name: t.kind === "name" ? t.py : null });
          pos.push(t.read);
        } else pos.push(this.expr(list));
      } while (this.eat(","));
    }
    if (this.eat(":")) {
      do {
        const name = pyName(this.ident());
        const v = this.eat(":=") ? this.expr() : "True";
        opts.push(`${name}=${v}`);
        kw.push([name, v]);
      } while (this.eat(","));
    }
    // (Magma evaluates a call's parameters before its arguments, and of a parameter given twice keeps the first:
    // where the order could show (a literal can't do anything, a name's read can fail) or a name is repeated, the
    // callee is bound to them first, _m._kwc(f, "P", v, ...), and called with the arguments: no deeper, no new scope)
    const literal = (x: string) => /^(?:-?\d+|True|False|None|"[^"\\]*")$/.test(x);
    const repeated = new Set(kw.map(([k]) => k)).size < kw.length;
    if (repeated || (kw.some(([, v]) => !literal(v)) && pos.some((x) => !literal(x)))) {
      return { code: pos.join(", "), refs, refPos, refAt, kwc: kw.map(([k, v]) => `${JSON.stringify(k)}, ${v}`).join(", "), kwNames: kw.map(([k]) => k), nPos: pos.length };
    }
    return { code: [...pos, ...opts].join(", "), refs, refPos, refAt, kwNames: kw.map(([k]) => k), nPos: pos.length };
  }

  /** The call of e with the arguments a, just read, from the "(" lp on.  h0: where the callee `head` begins; named: it is
   * one name; located: a call said at its "(".  (A method of its own: postfix is on the stack once for each open bracket,
   * with all its variables.) */
  called(e: string, a: ReturnType<Parser["args"]>, lp: Tok, { head, h0, located, named }: { head: Tok; h0: number; located: boolean; named: boolean }): string {
    if (a.refs.length) {
      if (!this.refSink) this.reject(a.refAt!, "References are only allowed as procedure call arguments (function call attempted)");
      this.refSink?.push(...a.refs);
      this.lastRef = a.refAt!;
      this.refCalls.push({ from: h0, to: this.i, at: a.refAt! });
    }
    // a procedure statement's call: the callee is told which arguments
    // are references (_m._refcall), as AssignNames checks them
    // (a program's function given a parameter it doesn't declare: Magma's error at the "(", before the call;
    // its captures are keyword arguments too, never parameters)
    // (a procedure call statement given parameters: checked against what its program declares, at the "(",
    // before the call (its captures are never parameters); any other call's through _m._call, below)
    // (a program's function by its name, given what it declares: called directly; else through _m._call, which
    // checks its arguments' count, a procedure where a value is needed, and a function that ends without a return;
    // a procedure's call that is a whole statement is a direct one again, stmt())
    const decl = named && !located && !a.refs.length ? this.declared(pyName(head.v)) : null;
    const settled = !named || !this.unsettledAt(pyName(head.v), h0);
    const direct = !!decl && settled && decl.n === a.nPos && !decl.refs;
    const viaCall = located || !named || !settled || (!!decl && !(direct && !decl.procedure && decl.returns));
    // (a program's function or procedure given parameters, called directly: checked against what it declares, at
    // the "(", before the call (its captures are never parameters); a call through _m._call is checked there)
    const optsAt = `${JSON.stringify([...new Set(a.kwNames)])}, (${lp.line}, ${lp.col}), ${a.nPos}`;
    if (a.kwNames.length && a.refs.length) e = `_m._opts_ok_stmt(${e}, ${optsAt})`;
    else if (a.kwNames.length && !viaCall) e = `_m._opts_ok(${e}, ${optsAt})`;
    if (a.kwc) e = `_m._kwc(${e}, ${lp.line}, ${lp.col}, ${a.kwc})`;
    if (a.refs.length) {
      // (the same variable at two or more of them, P(~x, ~x): the procedure told which are one variable,
      // _mal, so that a write to one is seen through the others, as Magma's references are)
      const ids = a.refs.map((r, k) => (r.kind === "name" ? a.refs.findIndex((q) => q.kind === "name" && q.py === r.py) : k));
      // (inside a procedure told _mal, two of its own references passed on may be one variable too: known
      // only when it runs, _m._ref_groups)
      const fn = this.fns[this.fns.length - 1];
      const own = fn && fn.procedure && fn.refs.length >= 2 ? a.refs.filter((r) => r.kind === "name" && fn.refs.includes(r.py)).length : 0;
      const keys = a.refs.map((r, k) => (r.kind !== "name" ? `${k}` : own >= 2 && fn.refs.includes(r.py)
        ? `(("r", _mal[${fn.refs.indexOf(r.py)}]) if _mal is not None else ${JSON.stringify(r.py)})` : JSON.stringify(r.py)));
      const mal = own >= 2 ? `, _mal=_m._ref_groups([${keys.join(", ")}])` : new Set(ids).size < ids.length ? `, _mal=(${ids.join(", ")},)` : "";
      // (the variables they are: after an error in the procedure, what it did to them stays, _m._refs_given;
      // an intrinsic that changes its argument has done nothing then)
      const names = a.refs.map((r) => (r.kind === "name" ? r.py : null));
      const intrinsic = named && !this.bindings.some((b) => b.has(pyName(head.v))), inPlace = intrinsic && IN_PLACE.has(head.v);
      for (const n of names) if (n !== null) this.tryRefs?.add(n);
      const to = inPlace ? ""
        : `, _mto=(${this.atTop() ? "globals()" : "None"}, (${lp.line}, ${lp.col}), ${names.map((n) => (n === null ? "None" : JSON.stringify(n))).join(", ")})`;
      // (Append(~S, x), Include(~S, x) and the like write into the variable's own collection)
      const refs = intrinsic && IN_OWN.has(head.v) && names.length === 1 && names[0] !== null && a.refPos[0] === 0 ? "_m._VAR"
        : intrinsic && head.v === "Append" && names.length === 1 && a.refPos[0] === 0 ? "_m._PART" : `[${a.refPos.join(", ")}]`; // (Append(~S[1], x))
      e = `_m._refcall(${e}, ${refs}, ${a.code}${mal}${to})`;
    }
    else {
      // (a callee that isn't a name, 2(3), (f)(x), g()(3), goes through _m._call too, which refuses a value
      // that isn't a function at its "(", as Magma does)
      const call = viaCall ? `_m._call(${lp.line}, ${lp.col}, ${e}${a.code ? ", " + a.code : ""})` : `${e}(${a.code})`;
      if (decl && direct && decl.procedure) this.directs.set(call, `${e}(${a.code})`);
      e = this.firstValue(call);
    }
    return e;
  }

  postfix(card = false): string {
    // (a generator's computed index, P.i: its subscripts and calls are its own, a map application or a coercion
    // after it is the generator's, P.i @ m; only at this level: the flag is taken here)
    const indexOnly = this.genIndex;
    this.genIndex = false;
    const head = this.peek(), h0 = this.i;
    let e = this.primary();
    // (the callee just a name, its one token: in a function body its read is a placeholder, or the function's own)
    const oneName = head.t === "id" && this.i === h0 + 1;
    // (a call of an intrinsic that says its errors at its call's "(", by
    // its name or through a variable or parameter that may hold one:
    // _m._call tells the runtime which call it is, nested or repeated; in a
    // function body the read is a placeholder, resolved later)
    const located = head.t === "id" && (e === head.v || e === pyName(head.v) || /^\u0000[rs]\d+\u0000$/.test(e)) &&
      (CALL_POS.has(head.v) || this.bound(pyName(head.v)) === "var");
    let chainAt = ""; // the first "[" of consecutive indexes
    let links = 0;
    // (whether e is now a part, S[i] or S[i]`f, of a variable that is written into in place: what may keep it gets a copy)
    let part = false;
    const grown = head.t === "id" && this.grown.has(head.v) && this.toks[h0 - 1]?.v !== "#";
    const looked = this.toks[h0 - 1]?.v === "(" && LOOKS.has(this.toks[h0 - 2]?.v) && !this.bound(this.toks[h0 - 2].v);
    // (the consecutive indexes and fields: a where in one reaches those before it, whose code is then built again)
    let chain: { base: string; items: string[]; steps: ((e: string) => string)[]; list: ItemList; end: number } | null = null;
    while (true) {
      // a chain of calls and indexes nests its translation: past a limit it
      // is refused in words, before any host limit (HARD-A57-2)
      if ((this.at("(") || this.at("[")) && ++links > MAX_CHAIN) {
        this.reject(this.peek(), `a chain of more than ${MAX_CHAIN} calls or indexes is not supported yet`);
      }
      const field = this.at("[") || this.at("`");
      if (part && !field && !looked) {
        const copy = `_m._elt(${e})`;
        this.parts.set(copy, e);
        e = copy;
      }
      part = grown && field;
      if (this.at("(")) {
        const lp = this.next();
        this.callsParsed++;
        const a = this.args(")", oneName && links === 1 && IN_PLACE.has(head.v) && !this.bindings.some((b) => b.has(pyName(head.v))));
        this.expect(")");
        e = this.called(e, a, lp, { head, h0, located: located && links === 1, named: oneName && links === 1 });
      } else if (this.at("[")) {
        // (its errors are said at the "[", as Magma does: in c[i][j], at
        // the first one)
        const lb = this.next();
        if (!(chainAt && this.toks[this.i - 2]?.v === "]")) chainAt = `(${lb.line}, ${lb.col})`;
        const at = chainAt;
        if (chain?.end !== this.i - 1) {
          const items: string[] = [];
          chain = { base: e, items, steps: [], list: this.listStart(items), end: 0 };
        }
        const { items, list, steps } = chain!, from = items.length, before = items.join();
        items.push(this.expr(list));
        if (from && items.slice(0, from).join() !== before) e = steps.reduce((c, f) => f(c), chain!.base);
        if (this.at("..")) {
          // L[a..b]: a subsequence (a range of non-integers said at the ..)
          const dd = this.next();
          const b = this.expr();
          const by = this.eat("by") ? this.expr() : "1";
          this.expect("]");
          e = `_m._index(${e}, _m._range(${items[from]}, ${b}, ${by}, "[", None, (${dd.line}, ${dd.col})), ${at})`;
          continue;
        }
        while (this.eat(",")) items.push(this.expr(list));
        this.expect("]");
        const to = items.length;
        // (S[i, j]: its own helper, as S[<i, j>], a tuple index, is refused)
        steps.push((c) => (to - from === 1 ? `_m._index(${c}, ${items[from]}, ${at})` : `_m._index_multi(${c}, [${items.slice(from, to).join(", ")}], ${at})`));
        e = items.slice(0, from).join() === before ? steps[steps.length - 1](e) : steps.reduce((c, f) => f(c), chain!.base);
        chain!.end = this.i;
      } else if (this.at(".") && this.peek(1).t === "num") {
        const dot = this.next();
        e = `_m._gen(${e}, ${this.next().v}, (${dot.line}, ${dot.col}))`;
      } else if (this.at(".") && (this.peek(1).t === "id" || this.peek(1).v === "(" || this.peek(1).v === "#" || this.peek(1).v === "[")) {
        // (a generator by a computed index, as Magma's: G.n, G.(n + 1), PL.#PL; and a word in the generators,
        // S.[2, 1], refused in words by _gen_word)
        const dot = this.next();
        if (this.eat("[")) {
          const ws: string[] = [];
          if (!this.at("]")) {
            do ws.push(this.expr()); while (this.eat(","));
          }
          this.expect("]");
          e = `_m._gen_word(${e}, [${ws.join(", ")}], (${dot.line}, ${dot.col}))`;
        } else {
          // (the index a whole postfix expression, as Magma's: P.I[1], P.f(), P.#L[1] is P.(#(L[1])))
          const hash = this.eat("#");
          this.genIndex = true;
          let i0: string;
          try {
            i0 = this.deeper(() => this.postfix());
          } finally {
            this.genIndex = false; // (also when the depth bound refuses: the next statement's postfix is whole)
          }
          const i = hash ? `_m._card(${i0})` : i0;
          e = `_m._gen(${e}, ${i}, (${dot.line}, ${dot.col}))`;
        }
      } else if (this.at("`")) {
        const inChain = chain?.end === this.i, f = this.field() as { code: string; line: number; col: number };
        const step = (c: string) => `_m._getattr(${c}, ${f.code}, (${f.line}, ${f.col}))`;
        e = step(e);
        if (inChain) {
          chain!.steps.push(step);
          chain!.end = this.i;
        }
      } else if (!card && !indexOnly && (this.at("!") || this.at("@") || this.at("@@"))) {
        // (not in #'s operand: there they apply to the cardinality, cardExpr)
        e = this.coerceOrApply(e)!;
      } else return e;
    }
  }

  /** S!x, x @ f or y @@ f applied to e, or null when none follows: their operands are tight (tightOperand), so a
   * power after them applies to the result (3 @ F^2 is (3 @ F)^2, 16 for n :-> n + 1: Magma 2.18-5); f stops
   * before a further @ (3 @ F @ F is (3 @ F) @ F) */
  coerceOrApply(e: string): string | null {
    if (this.at("!")) {
      const t = this.next();
      const w0 = this.witnessDepths.length, depth = this.capturing;
      const x = this.deeper(() => this.tightOperand());
      // (x is evaluated in S's context, so that G!(1, 2) and a function G!f() calls make cycles: in a lambda; an
      // operand that binds names in its own scope, a quantifier's witnesses (exists(w){ ... }, recorded as parsed
      // with their depth, witnessDepths; not one inside a function or rule it makes, which binds there), in place
      // between _ctx_enter and _coerce_after, as a lambda would make the names its own)
      const binds = this.witnessDepths.slice(w0).some((d) => d === depth);
      return binds ? `_m._coerce_after(_m._ctx_enter(${e}), ${x}, (${t.line}, ${t.col}))` : `_m._coerce_ctx(${e}, lambda: ${x}, (${t.line}, ${t.col}))`;
    }
    if (this.at("@")) {
      const op = this.next();
      this.callsParsed++;
      return `_m._apply(${this.deeper(() => this.tightOperand(true))}, ${e}, (${op.line}, ${op.col}))`;
    }
    if (this.at("@@")) {
      // y @@ f: the preimage (a call of f's inverse, which may be the user's: callsParsed)
      const op = this.next();
      this.callsParsed++;
      return `_m._preimage(${this.deeper(() => this.tightOperand(true))}, ${e}, (${op.line}, ${op.col}))`;
    }
    return null;
  }

  private inCase = false;

  /** Keep witness assignments in the surrounding scope. Only the first comparison evaluates the selector. */
  caseExpr(): string {
    const at = this.expect("case");
    this.expect("<");
    const selector = this.expr();
    this.expect("|");
    const arms: { key: string; value: string }[] = [];
    while (!this.at(">")) {
      const t = this.peek();
      if (t.t === "id" && !t.quoted && t.v === "default") {
        this.next();
        this.expect(":");
        const fallback = this.expr();
        this.expect(">");
        if (!arms.length) return `(${selector}, ${fallback})[1]`;
        const v = this.fresh();
        const first = arms.length === 1 ? selector : `(${v} := ${selector})`;
        const chain = arms.map(({ key, value }, i) => `(${value} if _m._eq(${i ? v : first}, ${key}) else `);
        const result = chain.join("") + fallback + ")".repeat(arms.length);
        // A temporary at module level would otherwise keep the selector alive in the session.
        return arms.length === 1 ? result : `(${result}, (${v} := None))[0]`;
      }
      const key = this.expr();
      this.expect(":");
      arms.push({ key, value: this.expr() });
      if (this.at(">")) break;
      this.expect(",");
    }
    this.expect(">");
    this.reject(at, "A default must be given");
    return "None";
  }

  primary(): string {
    const t = this.peek();
    if (t.t === "previous") {
      this.next();
      // As for a call, the whole result in a print or multiple assignment, its first value in arithmetic.
      const call = `_m._previous(_mhistory, ${t.v.slice(1)}, (${t.line}, ${t.col}))`;
      const e = `_m._first(${call})`;
      this.calls.set(e, call);
      return e;
    }
    if (t.t === "num") { this.next(); return t.v; }
    if (t.t === "real") { this.next(); return `_m._real(${JSON.stringify(t.v)})`; }
    if (t.t === "str") { this.next(); return JSON.stringify(t.v); }
    if (t.t === "id" && (t.v === "exists" || t.v === "forall") && this.quantifierAhead()) return this.quantifier();
    if (t.t === "id" && t.v === "rep" && this.at("{", 1)) return this.rep();
    if (t.t === "id" && this.at("<", 1)) return this.ctorExpr();
    if (t.t === "id") {
      this.next();
      const n = pyName(t.v);
      const r = (this.capturing || this.compRead) ? this.useVar(n, "r", t) : n;
      // (a witness exists(t){ } may have unassigned: Magma's error, not its old value)
      // (in a procedure, a reference too that another reference's witness may unassign: aliases)
      const refs = this.aliasedRefs();
      const mayLose = this.witnesses.has(t.v) || (refs.includes(n) && refs.some((v) => this.witnesses.has(magmaName(v))));
      const read = mayLose ? `_m._wread(${r}, ${JSON.stringify(n)}, (${t.line}, ${t.col}), ${this.fns.length ? "True" : "False"})` : r;
      return this.grown.has(t.v) && this.keeps(t) ? `_m._read(${read})` : read;
    }
    if (this.at("case")) {
      const saved = this.inCase;
      this.inCase = true;
      try { return this.caseExpr(); } finally { this.inCase = saved; }
    }
    if (this.at("assigned")) return this.assignedExpr(this.next());
    if (this.eat("true")) return "True";
    if (this.eat("false")) return "False";
    // $.i uses the constructor's base, with the same postfix as G.i.
    if (this.at("$") && this.at(".", 1)) {
      this.next();
      return `_m._ctor_base((${t.line}, ${t.col}))`;
    }
    if (this.eat("$$")) {
      // (in a func< >, the func< > itself)
      const sf = this.shortSelf[this.shortSelf.length - 1];
      if (sf && sf.fns === this.fns.length) {
        sf.used = true;
        return `${sf.name}[0]`;
      }
      const fn = this.fns[this.fns.length - 1];
      if (!fn) this.reject(this.toks[this.i - 1], "Illegal use of $$");
      return fn ? "_mself[0]" : "None";
    }
    if (this.at("(")) {
      const lp = this.next();
      const rest: string[] = [], list = this.listStart(rest);
      const e = this.expr(list);
      if (this.eat(",")) {
        // (a, b): a cycle, made only in a permutation group's context (G!(1, 2), _m._coerce_ctx), as Magma's;
        // elsewhere Magma's error, said at the "("
        rest.push(e);
        do rest.push(this.expr(list));
        while (this.eat(","));
        this.expect(")");
        return `_m._cycle([${rest.join(", ")}], (${lp.line}, ${lp.col}))`;
      }
      this.expect(")");
      // ((f(2)); is all of f(2)'s values, as f(2); is)
      const inner = this.calls.get(e);
      if (inner !== undefined) {
        this.calls.set(`(${e})`, `(${inner})`);
        if (this.directs.has(inner)) this.directs.set(`(${inner})`, this.directs.get(inner)!);
      }
      if (this.parts.has(e)) this.parts.set(`(${e})`, `(${this.look(e)})`);
      return `(${e})`;
    }
    if (this.at("[")) return this.collection("[", "]", "_m._seq");
    if (this.at("{")) return this.collection("{", "}", "_m._set");
    if (this.at("{@")) return this.collection("{@", "@}", "_m._iset");
    if (this.at("{*")) return this.collection("{*", "*}", "_m._mset");
    if (this.at("[*")) return this.listLiteral();
    if (this.eat("<")) {
      if (this.eat(">")) return "_m.MTuple([])";
      const parts: string[] = [], list = this.listStart(parts);
      parts.push(this.expr(list));
      if (this.eat(":")) {
        const { head, loops, cond } = this.comprehension(list, parts[0], ">", true);
        return `_m.MTuple(_m._collect((${head} ${loops}${cond ? ` if _m._bool(${cond})` : ""})))`;
      }
      while (this.eat(",")) parts.push(this.expr(list));
      this.expect(">");
      return `_m.MTuple([${parts.join(", ")}])`;
    }
    if (this.at("&")) {
      // &+ S, &* S, &cat S, &and S, &or S, &join S, &meet S
      const amp = this.next();
      // (Magma's error when no reduction operator follows, at the &; a lexical error there too)
      if (!REDUCE_OPS.has(this.peek().v) || this.peek().t === "bad") throw new MagmaSyntaxError("Bad reduction operator", amp.line, amp.col, true);
      const op = this.next();
      const s = this.unary();
      return `_m._reduce(${JSON.stringify(op.v)}, ${s}, (${amp.line}, ${amp.col}))`;
    }
    if (this.at("func") || this.at("proc")) {
      const frame: Frame = { label: this.fnLabel?.i === this.i ? this.fnLabel.name : null, line: this.peek().line };
      const kind = this.next().v;
      this.expect("<");
      const p0 = this.i, p = this.params("|", kind === "func");
      this.expect("|");
      if (kind === "func") this.noRefs(p.refs, p0);
      const bodyAt = this.peek();
      if (kind === "func") {
        // its free names are captured when it is made, as a function's
        this.capturing++;
        this.bindings.push(new Map([...p.py, ...p.optNames].map((v) => [v, "var"])));
        this.decls.push(new Map());
        const b0 = this.uses.length;
        const self = { name: this.fresh("_msf"), fns: this.fns.length, used: false };
        this.shortSelf.push(self);
        const saveLoopVars = this.loopVars;
        this.loopVars = [];
        const bad = new Map<string, { read: Tok; decl: Tok }>();
        this.facs.push([]);
        let body: string;
        try {
          // (an optional parameter not given: its default read at the call, its parameters bound, as a function's)
          const dflt = this.readDefaults(p.later, false, bad);
          // (all of the body's values, as without defaults; the defaults filled in order, each read with those
          // before it, _m._fill, and the body called with them: two levels however many there are)
          body = this.lambdaSafe(() => {
            const vals: string[] = [], list = this.listStart(vals);
            do vals.push(this.expr(list));
            while (this.eat(","));
            return vals.length === 1 ? this.all(vals[0]) : `_m.Multi([${vals.join(", ")}])`;
          });
          if (dflt.length) {
            const ns = dflt.map((d) => d.name);
            const fills = dflt.map((d, k) => `lambda ${ns.slice(0, k).join(", ")}: ${d.v}`);
            body = `(lambda ${ns.join(", ")}: ${body})(*_m._fill([${ns.join(", ")}], [${fills.join(", ")}]))`;
          }
        } finally {
          this.capturing--;
          this.bindings.pop();
          this.decls.pop();
          this.shortSelf.pop();
          this.loopVars = saveLoopVars;
        }
        const facs = this.facs.pop()!;
        const b1 = this.uses.length;
        const free = this.classify(b0, b1, [...p.py, ...p.optNames], "fn").filter((n) => !bad.has(n));
        // (all of a call's values first: its text as the call was emitted; the lambda bare in _m._func's
        // arguments, so a func< > nests no deeper than its lambda alone)
        body = this.resolveUses(this.all(body), b0, b1);
        const caps = free.map((n) => this.capture(n, b0, b1));
        const checks = this.readCheck(bad);
        if (!this.capturing && !this.compRead) this.uses.length = 0;
        this.expect(">");
        const kwo = [...p.opts, ...caps, ...facs.map((f) => `${f}=${f}`)];
        const sig = [...p.py, ...(kwo.length ? ["*", ...kwo] : [])];
        const lam = `_m._func(lambda ${sig.join(", ")}: ${body}, ${frameLabel(frame)}, ${frame.line}, ${paramNames(p.names)}, ${bodyAt.line}, ${bodyAt.col}, ${JSON.stringify(p.optNames.join(","))})`;
        // ($$ in it: the function made given a cell, which then holds the function itself, _m._short_self; a call
        // through $$ is a call of the function, with its frame)
        const made = self.used ? `_m._short_self(lambda ${self.name}: ${lam})` : lam;
        return checks.length ? `(${checks.join(", ")}, ${made})[-1]` : made;
      }
      this.fail("proc<...> is not supported yet", this.peek(), true);
    }
    if (this.at("function") || this.at("procedure")) {
      const ft = this.peek();
      const start = this.i;
      const frame: Frame = { label: this.fnLabel?.i === start ? this.fnLabel.name : null, line: ft.line };
      const kind = this.next().v as "function" | "procedure";
      const name = this.fresh("_mf");
      const late: Late = { values: [], arm: this.inCase, whole: this.fnLabel?.i === start };
      const lines = this.functionBody(kind, name, undefined, frame, late);
      if (this.ruleDepth) {
        // its definition would be hoisted out of the rule and read later
        // globals: refuse rather than capture wrongly
        return `_m._not_supported("a function expression inside a map rule", (${ft.line}, ${ft.col}))`;
      }
      const hoist = this.hoisted[this.hoisted.length - 1];
      if (!late.off) {
        // Hoist only the factory. Take the function's snapshots where it is: when its case arm is selected, of the
        // variables of the comprehension or the where clause it is in, after what the expression assigned before it.
        const fac = this.fresh("_mfac");
        hoist.push(`def ${fac}(*_mvalues):`, ...lines.map((l) => "    " + l), `    return ${name}`);
        return `${fac}(${late.values.join(", ")})`;
      }
      hoist.push(...lines);
      return name;
    }
    if (this.at("-")) return this.unary();
    this.fail(t.t === "eof" ? "unexpected end of input" : `unexpected '${t.v}'`);
  }

  /** Constructor parameters, including a bare flag (: Optimize). */
  private ctorParams(): string {
    if (!this.eat(":")) return "";
    const params: string[] = [];
    do {
      const name = this.ident();
      params.push(`(${JSON.stringify(name)}, ${this.eat(":=") ? this.expr() : "True"})`);
    } while (this.eat(","));
    return `, [${params.join(", ")}]`;
  }

  /**
   * name< ... >: a constructor (Magma has no `<` operator, so an identifier
   * followed by `<` always starts one).  Unknown constructors are skipped
   * and raise a runtime error when reached.
   */
  ctorExpr(): string {
    const t = this.next();
    const lt = this.expect("<");
    const pos = `(${t.line}, ${t.col})`;
    if (t.v === "recformat") {
      // recformat< name, name : structure or category, ... > (also empty)
      const fields: string[] = [];
      const names = new Set<string>();
      if (!this.at(">")) {
        do {
          const nt = this.peek();
          const name = this.ident();
          if (names.has(name)) this.reject(nt, `Field '${name}' is repeated`);
          names.add(name);
          fields.push(`(${JSON.stringify(name)}, ${this.eat(":") ? this.expr() : "None"})`);
        } while (this.eat(","));
      }
      this.expect(">");
      return `_m._recformat([${fields.join(", ")}], ${pos})`;
    }
    if (t.v === "rec") {
      // rec< F | name := value, ... >
      const fmt = this.expr();
      this.expect("|");
      const assigns: string[] = [];
      if (!this.at(">")) {
        do {
          const name = this.ident();
          this.expect(":=");
          assigns.push(`(${JSON.stringify(name)}, ${this.expr()})`);
        } while (this.eat(","));
      }
      this.expect(">");
      return `_m._rec(${fmt}, [${assigns.join(", ")}], ${pos})`;
    }
    if (t.v === "map" || t.v === "pmap" || t.v === "hom") {
      // Magma points at the '<' of a map constructor (at the name of rec< >)
      return this.mapCtor(t.v, `(${lt.line}, ${lt.col})`);
    }
    if (t.v === "ext") {
      // ext< F | k, ... >: the runtime checks the right-hand side
      // (Magma points at the '<')
      const start = this.i, startW = this.witnessDepths.length, startU = this.uses.length;
      const base = this.expr();
      if (this.eat("|")) {
        const args: string[] = [], list = this.listStart(args);
        // (ext< F | >: none, the polynomial ring over F, as Magma's)
        if (!this.at(">") && !this.at(":")) {
          do {
            args.push(this.expr(list));
          } while (this.eat(","));
        }
        const params = this.ctorParams();
        this.expect(">");
        return this.firstValue(`_m._ext(${base}, [${args.join(", ")}], (${lt.line}, ${lt.col})${params})`);
      }
      this.i = start; this.witnessDepths.length = startW; this.uses.length = startU;
    }
    if (t.v === "MatrixGroup") {
      const start = this.i, startW = this.witnessDepths.length, startU = this.uses.length;
      const n = this.expr();
      if (this.eat(",")) {
        const K = this.expr();
        if (this.eat("|")) {
          const gens: string[] = [], list = this.listStart(gens);
          if (!this.at(">") && !this.at(":")) {
            do {
              gens.push(this.expr(list));
            } while (this.eat(","));
          }
          if (this.eat(">")) return this.firstValue(`_m._matrix_group(${n}, ${K}, [${gens.join(", ")}], (${lt.line}, ${lt.col}))`);
        }
      }
      this.i = start; this.witnessDepths.length = startW; this.uses.length = startU;
    }
    if (["PermutationGroup", "sub", "quo", "ideal", "elt"].includes(t.v)) {
      // These all take a parent (or degree) and a list of generators or entries.
      const start = this.i, startW = this.witnessDepths.length, startU = this.uses.length;
      const first = this.expr();
      if (this.eat("|")) {
        const gens: string[] = [], list = this.listStart(gens);
        const w0 = this.witnessDepths.length, depth = this.capturing;
        if (!this.at(">") && !this.at(":")) {
          do {
            gens.push(this.expr(list));
            // A relation in a presentation is not an expression. Defer
            // the refusal until the constructor is actually evaluated.
            if (t.v === "quo" && this.at("=")) return this.skipCtor(t.v, pos);
          } while (this.eat(","));
        }
        const params = t.v === "sub" || t.v === "ideal" ? this.ctorParams() : "";
        this.expect(">");
        // A quotient or subgroup also returns its natural map in a multiple assignment.
        // (the generators evaluated in a permutation group's context, so that a cycle written there is made: in a
        // lambda; generators that bind names in this scope, a quantifier's witnesses, in place between _ctx_push and
        // _group_ctor_after, as the "!" operand's are, since a lambda would make the names its own)
        const binds = this.witnessDepths.slice(w0).some((d) => d === depth);
        const kind = JSON.stringify(t.v), at = `(${lt.line}, ${lt.col})`;
        const call = binds
          ? `_m._group_ctor_after(${kind}, _m._ctx_push(${first}, ${at}), [${gens.join(", ")}], ${at}${params})`
          : `_m._group_ctor(${kind}, ${first}, lambda: [${gens.join(", ")}], ${at}${params})`;
        return t.v === "elt" ? call : this.firstValue(call);
      }
      this.i = start; this.witnessDepths.length = startW; this.uses.length = startU;
    }
    return this.skipCtor(t.v, pos);
  }

  skipCtor(kind: string, pos: string): string {
    // not implemented yet: skip to the matching '>' (tuples and nested
    // constructors are the only other uses of < and >)
    let depth = 1;
    while (depth > 0) {
      const k = this.next();
      if (k.t === "eof") this.fail("unexpected end of input", k);
      if (k.t === "op" && k.v === "<") depth++;
      else if (k.t === "op" && k.v === ">") depth--;
    }
    return `_m._unsupported(${JSON.stringify(kind)}, ${pos})`;
  }

  /**
   * map< A -> B | x :-> e(x) [, y :-> i(y)] >, map< A -> B | graph > (pairs
   * <x, y> or x -> y, and sets or sequences of pairs, in any order); the same for
   * pmap, and hom with a rule or images of generators.
   */
  mapCtor(kind: string, pos: string): string {
    const dom = this.expr();
    this.expect("->");
    const cod = this.expr();
    this.expect("|");
    if (this.peek().t === "id" && this.at(":->", 1)) {
      const rule = (): string => {
        const v = pyName(this.ident());
        this.expect(":->");
        // Magma's rule takes the values its free variables have when the
        // map is made (a later a := 10 doesn't change it): they are bound
        // as default arguments, copied (value semantics)
        const { value: body, free, toks } = this.freeIn(() => this.expr(), [v]);
        // the snapshot: the value (a name not assigned is Magma's
        // undeclared-identifier error where it is first read); in an
        // enclosing rule, the name read is that rule's own snapshot
        const snap = (n: string) => {
          const t = toks.get(n);
          return `${n}=_m._snap(lambda: ${(this.capturing || this.compRead) ? this.useVar(n, "s", t) : n}, ${JSON.stringify(n)}, ${t ? `(${t.line}, ${t.col})` : "None"})`;
        };
        return `lambda ${[v, ...free.map(snap)].join(", ")}: ${body}`;
      };
      const r = rule();
      const inv = this.eat(",") ? rule() : "None";
      if (kind === "hom" && this.at(":")) return this.skipCtor(kind, pos);
      this.expect(">");
      return `_m._map(${JSON.stringify(kind)}, ${dom}, ${cod}, rule=${r}, inv=${inv}, pos=${pos})`;
    }
    if (kind === "hom") {
      const images: string[] = [], list = this.listStart(images);
      if (!this.at(">") && !this.at(":")) {
        do {
          images.push(this.expr(list));
          if (this.at("->")) return this.skipCtor(kind, pos); // (S.1 -> x: not implemented yet)
        } while (this.eat(","));
      }
      if (this.at(":")) return this.skipCtor(kind, pos);
      this.expect(">");
      return `_m._hom_images(${dom}, ${cod}, [${images.join(", ")}], ${pos})`;
    }
    // (pairs x -> y, tuples <x, y>, and sets or sequences of those, in any order)
    const items: string[] = [], arrows: boolean[] = [], list = this.listStart(items);
    if (!this.at(">")) {
      do {
        items.push(this.expr(list));
        arrows.push(this.eat("->"));
        if (arrows[arrows.length - 1]) {
          items.push(this.expr(list));
          arrows.push(false);
        }
      } while (this.eat(","));
    }
    this.expect(">");
    const pairs: string[] = [];
    for (let k = 0; k < items.length; k++) pairs.push(arrows[k] ? `(${items[k]}, ${items[++k]})` : items[k]);
    return `_m._map(${JSON.stringify(kind)}, ${dom}, ${cod}, pairs=[${pairs.join(", ")}], pos=${pos})`;
  }

  /** assigned x, assigned r`f, assigned s[i]. */
  assignedExpr(kw: Tok): string {
    // assigned r`f: the record r is read before anything in the path (a
    // computed field r``e), in the order free names are taken (classify)
    const id = this.peek();
    const baseUse = (this.capturing || this.compRead) && id.t === "id" && (this.at("`", 1) || this.at("[", 1)) ? this.useVar(pyName(id.v), "r", id) : null;
    const t = this.tryLhs();
    if (!t || t.kind === "gens") this.fail("expected a variable after 'assigned'");
    if (t.kind === "name") return (this.capturing || this.compRead) ? this.useVar(t.py, "a", kw) : `_m._assigned_name(lambda: ${t.read}, ${JSON.stringify(t.read)}, _msess)`;
    const path = t.path!;
    const last = path[path.length - 1];
    const base = this.readPath(baseUse ?? ((this.capturing || this.compRead) ? this.useVar(t.py) : t.py), path.slice(0, -1));
    if (last.kind === "idx") {
      this.reject(kw, "Argument to 'assigned' should be identifier, record field, or attribute");
      return "None";
    }
    return `_m._assigned(${base}, ${last.code})`;
  }

  /** A comprehension's clauses after its ":" (x in S, y, z in T | cond) up
   * to `close`: its loops as Python's (the last clause the outermost: the
   * first variable varies fastest), and its condition.  h0: where the
   * head's uses begin (its loop variables are bound there), w0 its
   * witnesses (witnessDepths): start's.  collect: it
   * builds a collection (not a quantifier's test), so that x, y in S
   * without a condition admits #S^2 elements before iterating
   * (HARD-FCC-1). */
  comprehension(start: ItemList, head: string, close: string, collect = false, ordered = true): { head: string; loops: string; cond: string | null } {
    const h0 = start.uses, w0 = start.witnesses;
    const h1 = this.uses.length, w1 = this.witnessDepths.length, d0 = this.hoisted[this.hoisted.length - 1].length;
    const loops: ((cond: boolean) => string)[] = [];
    const bound: string[] = [];
    const sets: { vars: string[]; from: number; to: number }[] = [];
    const clauses: { vars: string[]; positions: string[]; set: string; from: number; to: number; w: number }[] = [];
    const r0 = this.uses.length;
    do {
      // An iteration error points at the binder, even when the clauses run in reverse order.
      const vars: string[] = [], positions: string[] = [];
      do {
        const binder = this.peek();
        vars.push(pyName(this.ident()));
        positions.push(`${binder.line}, ${binder.col}`);
      } while (this.eat(","));
      bound.push(...vars);
      this.expect("in");
      const from = this.uses.length, w = this.witnessDepths.length;
      let set: string;
      this.compRead++;
      try {
        set = this.expr();
      } finally {
        this.compRead--;
      }
      clauses.push({ vars, positions, set, from, to: this.uses.length, w });
      sets.push({ vars, from, to: this.uses.length });
    } while (this.eat(","));
    // A set sees the variables of the clauses after it (its outer loops),
    // not its own: a read of its own, where nothing in the set binds it
    // again (a nested comprehension, a map rule, a function), is Magma's
    // "Variable 'x' has not been initialized" there, when it is evaluated,
    // and `assigned x` false; a variable of a clause before it is the one
    // outside, the outermost set's undeclared read said at that read
    // (Handbook H10E6, checked against Magma 2.18 and 2.29).
    // (its own variable first: one a later clause binds too is still its own; a read a nested comprehension
    // resolved as its earlier clause's variable, the one outside, is this set's own variable when named so)
    const owns = new Set<number>();
    clauses.forEach((c, k) => {
      const own = new Set(c.vars);
      const before = new Set(clauses.slice(0, k).flatMap((d) => d.vars));
      for (let j = c.from; j < c.to; j++) {
        const u = this.uses[j];
        if (u.bound) continue;
        const at = u.tok ? `(${u.tok.line}, ${u.tok.col})` : "None";
        if (own.has(u.name)) {
          u.res = u.kind === "a" ? "False" : `_m._uninitialized(${JSON.stringify(magmaName(u.name))}, ${at})`;
          u.bound = u.done = true;
          owns.add(k);
        } else if (!u.done && !this.capturing && k === clauses.length - 1 && before.has(u.name) && u.kind === "r") {
          // (not bound: an enclosing comprehension's set may have it as its own)
          u.res = `_m._read_at(lambda: ${u.name}, ${at})`;
          u.done = true;
        }
      }
    });
    // (a variable named as a reference of the procedure this is in gets a Python name of its own: a witness inside
    // may write that reference, as another the call passed the same variable at (aliases), and Python refuses := to
    // a comprehension's variable)
    const refs = this.aliasedRefs();
    const renamed = new Map([...new Set(bound)].filter((v) => refs.includes(v)).map((v) => [v, this.fresh(`_ml${v}_`)]));
    sets.forEach((st, k) => this.bindUses(st.from, st.to, sets.slice(k + 1).flatMap((t) => t.vars), renamed));
    if (!this.capturing && !this.compRead) {
      // (a set reading its own variable reads its other names first, in their order, a nested comprehension's
      // reads from outside it too: an undeclared one is Magma's error, said before the statement runs, not the
      // uninitialized read; never a quantifier's witness, which the set itself assigns)
      clauses.forEach((c, k) => {
        if (!owns.has(k)) return;
        const seen = new Set<string>(), reads: string[] = [];
        for (const u of this.uses.slice(c.from, c.to)) {
          if (u.bound || u.kind !== "r" || seen.has(u.name) || this.witnesses.has(magmaName(u.name))) continue;
          const read = !u.done ? u.name : u.res?.startsWith("_m._read_at(") ? u.res : null;
          if (read === null) continue;
          seen.add(u.name);
          reads.push(read);
        }
        if (reads.length) c.set = `((${reads.join(", ")},), ${c.set})[1]`;
      });
      // (outside functions the reads recorded in the sets are plain names,
      // or the above; resolved here, as a function resolves its own)
      this.resolveTopReads(r0);
      for (const c of clauses) c.set = this.resolveUses(c.set, r0, this.uses.length);
      // (a function ... end function in a set is defined before the statement)
      const defs = this.hoisted[this.hoisted.length - 1];
      for (let k = d0; k < defs.length; k++) defs[k] = this.resolveUses(defs[k], r0, this.uses.length);
      this.uses.length = r0;
    }
    const iter = ordered ? "_iter" : "_iter_set";  // (a set or a yes/no answer doesn't show the order)
    for (const { vars: names, positions, set } of clauses) {
      const vars = names.map((v) => renamed.get(v) ?? v);
      // x, y in S: each over S (evaluated once), x the outer loop, as
      // Magma does ([ <a, b> : a, b in [1..2] ] is <1,1>, <1,2>, <2,1>, <2,2>)
      if (vars.length === 1) loops.push(() => `for ${vars[0]} in _m.${iter}(${set}, ${positions[0]})`);
      else {
        const t = this.fresh();
        const k = vars.length;
        loops.push((cond) => [`for ${t} in (${collect && !cond ? `_m._admit_power(${set}, ${k})` : set},)`,
          ...vars.map((v, i) => `for ${v} in _m.${iter}(${t}, ${positions[i]})`)].join(" "));
      }
    }
    const c0 = this.uses.length, wc = this.witnessDepths.length;
    // (a where in the condition binds in the head too, not in the sets: [y : x in S | IsOdd(y) where y is x^2])
    const items = [head];
    const cond = this.eat("|") ? this.expr({ ...start, items, sets: [h1, c0] }) : null;
    // the loop variables are bound in the head and the condition; a set
    // sees the variables of the loops after it (they are the outer
    // loops), not its own or those before it
    // (a witness in the head or the condition can't be one of the variables, nor in a set its own variable or one of
    // a clause after it)
    for (let k = w0; k < this.witnessDepths.length; k++) {
      if (this.witnessDepths[k] !== this.capturing) continue;
      const set = k < w1 || k >= wc ? -1 : clauses.filter((c) => c.w <= k).length - 1;
      const own = set < 0 ? bound : clauses.slice(set).flatMap((c) => c.vars);
      const bad = this.witnessToks[k].find((w) => own.includes(pyName(w.v)));
      if (bad) this.reject(bad, `Bad use of identifier '${bad.v}'`);
    }
    this.bindUses(h0, h1, bound, renamed);
    this.bindUses(c0, this.uses.length, bound, renamed);
    this.expect(close);
    return { head: items[0], loops: loops.map((l) => l(cond !== null)).reverse().join(" "), cond };
  }

  /** exists{ ... } or forall{ ... }, or with witnesses, exists(t){ ... }
   * (not a call exists(t) of a function of that name). */
  quantifierAhead(): boolean {
    if (this.at("{", 1)) return true;
    if (!this.at("(", 1)) return false;
    let k = this.i + 2;
    while (this.toks[k]?.t === "id" && this.toks[k + 1]?.v === ",") k += 2;
    return this.toks[k]?.t === "id" && this.toks[k + 1]?.v === ")" && this.toks[k + 2]?.v === "{";
  }

  /** exists{ e : x in S | P }: whether some x satisfies P; forall{ ... }:
   * whether all do (true for none).  exists(t){ ... } also assigns the
   * first e that does to t, and forall(t){ ... } the first that doesn't;
   * exists(u, v){ <a, b> : ... } assigns the tuple's parts.  With none, the
   * witnesses aren't assigned.  As Magma 2.18 does. */
  quantifier(): string {
    const kw = this.next().v;
    const wit: Tok[] = [];
    if (this.eat("(")) {
      do {
        const w = this.peek();
        this.ident();
        wit.push(w);
      } while (this.eat(","));
      this.expect(")");
    }
    this.expect("{");
    const list = this.listStart([]), first = this.expr();
    this.expect(":");
    const { head, loops, cond } = this.comprehension(list, first, "}", false, wit.length > 0);
    const test = cond ? `_m._bool(${cond})` : "True";
    if (!wit.length) return `${kw === "exists" ? "any" : "all"}(${test} ${loops})`;
    // the first witness (in a 1-tuple, so that any value is one), assigned
    // with := in the expression, only when there is one
    this.witnessToks[this.witnessDepths.length] = wit;
    this.witnessDepths.push(this.capturing);
    const t = this.fresh();
    const found = `(${t} := _m._witness(((${head},) ${loops} if ${kw === "exists" ? test : `not ${test}`})))`;
    const names = wit.map((w) => pyName(w.v));
    names.forEach((n, k) => this.declareGlobal(n, wit[k]));
    if (this.compRead && !this.capturing) {
      for (const name of names) this.uses.push({ name, kind: "w", bound: false });
    }
    if (this.fns.length === 0) this.topWitnesses.push(...names);
    const assign = names.map((n, k) => `(${n} := _m._own(${names.length === 1 ? `${t}[0]` : `_m._index(${t}[0], ${k + 1})`}))${this.aliases(n)}`).join(", ");
    // (no witness: they are unassigned, as in Magma, not left with old values)
    const unassign = names.map((n) => `(${n} := _m._NOVAL)${this.aliases(n)}`).join(", ");
    return kw === "exists"
      ? `((${found} is not None and (${assign}, True)[-1]) or (${unassign}, False)[-1])`
      : `((${found} is None and (${unassign}, True)[-1]) or (${assign}, False)[-1])`;
  }

  /** [ U | ... ] and { U | ... } with U a permutation group: the elements are evaluated in U's context, so that a
   * cycle written there is made and coerced into U, as in G!(1, 2), in a lambda whose finally leaves the context
   * (lib/_magma.py _universe_ctx). When the elements bind names in this scope (a quantifier's witnesses), which a
   * lambda would make its own, they are evaluated in place without the context, as before (a cycle there is then
   * Magma's "no permutation group context"), so that no context can outlive an error. */
  inUniverse(ctor: string, universe: string, items: string, plain: string, open: string, ot: Tok, w0: number, depth: number, comp: boolean): string {
    if (this.witnessDepths.slice(w0).some((d) => d === depth)) return `${ctor}(${plain}, universe=${universe})`;
    const kind = JSON.stringify((open === "[" ? "seq" : open === "{@" ? "iset" : open === "{*" ? "mset" : "set") + (comp ? "-comp" : ""));
    return `_m._universe_ctx(${universe}, lambda _mu: ${ctor}(${items}, universe=_mu), (${ot.line}, ${ot.col}), ${kind})`;
  }

  /** rep{ e : x in S | P }: the first e, in the order the loops take, for which P holds; Magma's error at rep for
   * none (as Magma 2.18-5 does). */
  rep(): string {
    // (Magma's error points at the word rep)
    const open = this.next();
    this.expect("{");
    const list = this.listStart([]), first = this.expr();
    this.expect(":");
    const { head, loops, cond } = this.comprehension(list, first, "}");
    // (a condition that isn't a boolean is Magma's "Logical expected", at rep)
    const at = `(${open.line}, ${open.col})`;
    return `_m._rep((${head} ${loops}${cond ? ` if _m._rep_test(${cond}, ${at})` : ""}), ${at})`;
  }

  /** [* ... *]: a list, its elements or a comprehension [* e : x in S | cond *] (no universe and no range, as
   * Magma's). */
  listLiteral(): string {
    this.expect("[*");
    if (this.eat("*]")) return "_m._list([])";
    const elems: string[] = [], list = this.listStart(elems);
    const first = this.expr(list);
    if (this.eat(":")) {
      const { head, loops, cond } = this.comprehension(list, first, "*]", true);
      return `_m._list(_m._collect((${head} ${loops}${cond ? ` if _m._bool(${cond})` : ""})))`;
    }
    elems.push(first);
    while (this.eat(",")) elems.push(this.expr(list));
    this.expect("*]");
    return `_m._list([${elems.join(", ")}])`;
  }

  /** [ ... ], { ... }: elements, a range a..b [by c], or a comprehension. */
  collection(open: string, close: string, ctor: string): string {
    const ot = this.peek();
    this.expect(open);
    if (this.eat(close)) return `${ctor}([])`;
    let universe = "None";
    const elems: string[] = [];
    let list = this.listStart(elems);
    let first = this.expr(list);
    // [ U | ... ]: a universe
    // (where the elements' witnesses begin: a collection whose elements bind names in this scope is evaluated in
    // place, not in a lambda)
    let w0 = this.witnessDepths.length;
    const depth = this.capturing;
    if (this.at("|") && !this.at(close, 1)) {
      this.next();
      universe = first;
      if (this.eat(close)) return `${ctor}([], universe=${universe})`;
      w0 = this.witnessDepths.length;
      list = this.listStart(elems);
      first = this.expr(list);
    } else if (this.at("|") && this.at(close, 1)) {
      this.next();
      this.next();
      return `${ctor}([], universe=${first})`;
    }
    if (this.eat("..")) {
      const b = this.expr();
      const by = this.eat("by") ? this.expr() : "1";
      this.expect(close);
      // ([ U | a..b ]: the universe too, which Magma checks)
      return `_m._range(${first}, ${b}, ${by}, ${JSON.stringify(open)}, ${universe}, (${ot.line}, ${ot.col}))`;
    }
    if (this.eat(":")) {
      // [ e : x in S, y in T | cond ]
      // (its elements through one bounded collector (HARD-FCC-1))
      const { head, loops, cond } = this.comprehension(list, first, close, true, open === "[" || open === "{@");
      if (universe !== "None") {
        const tail = `${loops}${cond ? ` if _m._bool(${cond})` : ""}`;
        return this.inUniverse(ctor, universe, `_m._collect((_m._in_ctx(${head}) ${tail}))`, `_m._collect((${head} ${tail}))`, open, ot, w0, depth, true);
      }
      return `${ctor}(_m._collect((${head} ${loops}${cond ? ` if _m._bool(${cond})` : ""})), universe=${universe})`;
    }
    // x -> y: an arrow pair, as in a map's graph [ 1 -> 30, 2 -> 20 ]
    const arrow = (e: string) => (this.eat("->") ? `_m.MTuple([${e}, ${this.expr()}])` : e);
    elems.push(arrow(first));
    while (this.eat(",")) elems.push(arrow(this.expr(list)));
    this.expect(close);
    if (universe !== "None")
      return this.inUniverse(ctor, universe, `[${elems.map((e, k) => `_m._in_ctx(${e}, ${k + 1})`).join(", ")}]`, `[${elems.join(", ")}]`, open, ot, w0, depth, false);
    const pos = open === "{" || elems.length > 1 ? `, pos=(${ot.line}, ${ot.col})` : "";
    return `${ctor}([${elems.join(", ")}], universe=${universe}${pos})`;
  }

}

/** The operators &op S reduces with (lib/_magma.py _reduce). */
const REDUCE_OPS = new Set(["+", "*", "cat", "and", "or", "join", "meet"]);

/** The most calls and indexes one chain such as S[1][2](x) may have: each nests its translation one level, so the
 * chain fits the generated Python's bound (MAX_PY_NEST) at the top level and a few blocks in. */
const MAX_CHAIN = 40;

/** A list of expressions being parsed: the code of the items before the current one, and what had been recorded where
 * it starts (Parser.where). */
interface ItemList {
  items: string[];
  uses: number;
  witnesses: number;
  /** items is the head of a comprehension and the expression its condition, which is evaluated first; these uses, its
   * sets', are between them. */
  sets?: [number, number];
  /** The references among the items (~z, ~z[i]; item -1: the variable x +:= ... changes), which a where doesn't
   * reach: their uses, and the variable's name. */
  refs?: { item: number; from: number; to: number; name: string | null }[];
}

/** What a function ... end function in an expression captures, taken where it is unless `off` (functionBody): in an arm
 * of a case expression always, and never where it is all of an assignment's right side. */
interface Late {
  values: string[];
  arm: boolean;
  whole: boolean;
  off?: boolean;
}

/** A step of an assignment target: x`f (code: the field name's Python) or x[i]. */
type PathEl = { kind: "attr"; code: string; line: number; col: number } | { kind: "idx"; code: string; tok: Tok; multi?: boolean };

/** A user function's frame, as Magma lists the calls being made: its name (null: none, Magma's [file:line]) and the
 * line its definition starts on. */
interface Frame {
  label: string | null;
  line: number;
  decl?: Decl;
}
/** What a function's definition says of its calls: how many arguments and how many of them references, and whether its
 * last statement is a return. */
interface Decl {
  n: number;
  refs: number;
  procedure: boolean;
  returns: boolean;
}
// (a function's parameter names as one string, "a,b", not a list: no nesting the parser's depth bound counts)
const paramNames = (names: string[]) => JSON.stringify(names.join(","));
/** A function's lines (functionBody) with its first frame's handler left out, the body under it one level less deep:
 * the function's own, or then one of a function defined in it (the same lines unchanged when none is left).  A
 * function without its handler lists no frame, as before frames. */
function withoutFrame(lines: string[]): string[] {
  for (let t = 1; t < lines.length; t++) {
    const m = /^( *)try:$/.exec(lines[t]);
    if (!m || lines[t - 1] !== m[1] + "_mpos = None") continue;
    const ind = m[1], x = lines.indexOf(ind + "except Exception as _mfe:", t + 1);
    if (x < 0 || lines[x + 1] !== ind + "    " + lines[x + 1].trimStart() || !lines[x + 1].includes("_m._frame(_mfe,")) continue;
    const body = lines.slice(t + 1, x).map((l) => (l.startsWith(ind + "    ") ? ind + l.slice(ind.length + 4) : l));
    return [...lines.slice(0, t - 1), ...body, ...lines.slice(x + 3)];
  }
  return lines;
}
/** A function's lines with every frame's handler left out, in one pass: each handler's `_mpos = None` and `try:`
 * dropped, the lines under it one level less deep for each handler they are in, and its `except` with its two lines
 * dropped. */
function withoutFrames(lines: string[]): string[] {
  const out: string[] = [], open: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], m = /^( *)_mpos = None$/.exec(l);
    if (m && lines[i + 1] === m[1] + "try:") {
      open.push(m[1]);
      i++;
      continue;
    }
    const top = open[open.length - 1];
    if (top !== undefined && l === top + "except Exception as _mfe:" && (lines[i + 1] ?? "").includes("_m._frame(_mfe,")) {
      open.pop();
      i += 2;
      continue;
    }
    // (a line under k handlers being dropped, its handler's own lines a level deeper: k levels less deep; the
    // handlers' indents end with the function's own, the lines dropped around it start at most there)
    let k = 0;
    for (const ind of open) if (l.startsWith(ind + "    ")) k++;
    out.push(l.slice(4 * k));
  }
  return out;
}
const frameLabel = (f: Frame) => (f.label === null ? "None" : JSON.stringify(f.label));
interface ChainMark {
  c: number;
}

// Intrinsics that change their first argument, P(~S, ...), so that it has a value before the call (Magma's own error
// otherwise); any other procedure may be the one that gives its reference argument one
const IN_PLACE = new Set("Append AssignNames ChangeUniverse Insert Remove Reverse Rotate Undefine".split(" "));
/** The place in toks of the variable whose part S[i], S[i]`f, r``k, r``(e)[i], ... ends at toks[k]. */
function pathHead(toks: Tok[], k: number): number {
  for (;;) {
    let index = false;
    if (toks[k]?.t === "op" && ["]", ")", ">"].includes(toks[k].v)) {
      // (back to what opens it: an index's "[", or a field name's own (e) or case< >)
      for (let depth = 0; k > 0; k--) {
        if (toks[k].t !== "op") continue;
        if (["]", ")", "}", ">"].includes(toks[k].v)) depth++;
        else if (["[", "(", "{", "<"].includes(toks[k].v) && --depth === 0) break;
      }
      if (toks[k].v === "<") k--;
      index = toks[k - 1]?.v !== "`";
    }
    if (index) k--;
    else if (toks[k - 1]?.v === "`") k -= toks[k - 2]?.v === "`" ? 3 : 2;
    else return k;
  }
}
// Those that write into a variable's own sequence, list or set in place (lib/_magma.py _target)
const IN_OWN = new Set("Append Exclude Include Insert Prune Remove".split(" "));
// Intrinsics that only look at their first argument, and give a truth value or a number: S[i] there needs no copy of its own
const LOOKS = new Set("Index IsDefined IsEmpty IsSubsequence Position".split(" "));

interface Target {
  kind: "name" | "path" | "gens";
  py: string;
  read: string;
  tok?: Tok; // the name's token
  path?: PathEl[];
  gens?: string[];
  sequence?: boolean; // R<[t]> binds one sequence of generators
  names?: string[];
  mayBeUnassigned?: boolean; // passed by reference, read as _m._ref_value: it may have no value
  name?: string;
  at?: Tok[]; // a gens target's < and its names' tokens
}

/**
 * How a syntax error is handled.  Without one, magmaToPython throws
 * MagmaSyntaxError and nothing runs.  With "file" (a program file) the
 * statements before the error run, then the error is reported and the
 * program stops; with "session" (input from stdin, like Magma's interactive
 * session) the input goes on after the error's line, as Magma's does, or after
 * the whole statement if it is one Magma reads and Sagebrush refuses; a
 * runtime error does not stop it either (lib/_magma.py).
 */
export type Recover = "file" | "session";

/** What a name is bound to: "fn", the function a function f(...) statement defines; "proc", a procedure's; or "var". */
type MagmaBinding = "var" | "fn" | "proc";

/** What each top-level name is bound to: which calls through it are located (Parser.bindings). */
export type MagmaBindings = Map<string, MagmaBinding>;

/** A session's inputs (prompts, cells, files run one after another in one namespace), each translated on its own:
 * what the earlier ones bound at the top level, so that a call through a variable an earlier input assigned is
 * located at its "(" as in one translation (#3496). */
export class MagmaSession {
  readonly bindings: MagmaBindings = new Map();
  /** the top-level names declared with forward and not resolved yet (Parser.topForwards; magmaSessionRan) */
  readonly forwards = new Set<string>();
  /** the top-level names the last input binds or deletes, checked against what it did once it ran
   * (src/magma-session.ts magmaSessionRan: a statement that didn't run binds nothing) */
  touched: string[] = [];
}

/** Magma source -> Python source (for lib/_magma.py).  `session`: the translation starts from its bindings and
 * leaves this input's in it once it translates; an input that doesn't translate leaves it as it was. */
export function magmaToPython(src: string, filename = "<magma>", opts: { recover?: Recover; session?: MagmaSession } = {}): string {
  const p = new Parser(lex(src), filename, src, opts.recover ?? null);
  const s = opts.session;
  if (!s) return p.program();
  const forwards = [...s.forwards];
  p.useBindings(s.bindings, s.forwards);
  try {
    const py = p.program();
    s.touched = [...p.topPrev.keys()];
    return py;
  } catch (e) {
    for (const [name, prev] of p.topPrev) {
      if (prev === undefined) s.bindings.delete(name);
      else s.bindings.set(name, prev);
    }
    s.forwards.clear();
    for (const name of forwards) s.forwards.add(name);
    throw e;
  }
}

/**
 * Whether interactive input needs more lines before it runs, as Magma's
 * prompt waits. Recover through earlier errors just as stdin does: a
 * later statement on the same line may still be inside a block.
 */
export function magmaIsIncomplete(src: string): boolean {
  if (src.trim() === "") return false;
  // (any other failure, a lexer error or a recursion limit say, isn't "needs more": the input runs and reports it)
  try {
    const toks = lex(src);
    if (toks.length === 1) return false;
    if (toks[toks.length - 2].v !== ";") return true;
    const p = new Parser(toks, "<stdin>", src, "session");
    p.program();
    return p.incomplete;
  } catch {
    return false;
  }
}

/** A Magma syntax error as the command line and a prompt write it, on stdout as Magma does: the line, a caret under
 * the column, and Magma's "User error: bad syntax" line naming `file`. */
export function magmaSyntaxMessage(e: MagmaSyntaxError, src: string, file: string): string {
  const line = src.split("\n")[e.line - 1] ?? "";
  return `\n>> ${line}\n${" ".repeat(e.col + 2)}^\nUser error: bad syntax: ${e.message} (${file}, line ${e.line})\n`;
}
