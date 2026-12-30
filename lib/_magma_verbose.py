"""The verbose flags of Magma mode, loaded on first use: SetVerbose, GetVerbose, IsVerbose, and the test that vprint,
vprintf and vtime make.  The flags and their highest levels are those Magma 2.18-5 accepts.  Sagebrush's own functions
print no workings at any level: the flags matter to the vprint statements of a program."""

from _magma import MagmaError, _BARE, _arg_error, _bad_types, _int

# (User1 .. User5 are for programs; the others name parts of Magma)
_TOP = {k: int(v) for k, v in (x.split("=") for x in """
AGCode=2 AbelianQuotient=1 AddRelation=1 Adjoint=1 AnalyticRank=1 AutomorphismGroup=3 BaseChange=1 Blocks=1
CasselsTate=3 Centraliser=2 Chabauty=3 Characteristic=1 ChiefSeries=1 ClassField=5 ClassGroup=5 ClassTwo=1 Classes=3
Cohomology=2 Collect=1 CommutatorSubgroup=1 Complete=2 CompositionFactors=1 CompositionTree=10 Conic=3 CosetTable=1
Cunningham=1 Decomposition=2 Determinant=1 Divisor=1 Divisors=2 DoubleCosets=3 EARNS=1 ECM=2 ECPP=2 EightDescent=4
ElementaryAbelianSeries=1 Enum=1 Factorisation=3 Factorization=3 FourDescent=3 GModule=1 Galois=1 GaloisGroup=5
GeneratepGroups=2 Genus=2 Groebner=4 HKZ=1 Heegner=3 Height=3 HeightPairing=1 Hom=2 IndexFormEquation=5
IntegralPoints=2 Intersection=1 Invariants=4 Inverse=1 IsAltsym=1 IsotropicSubspace=3 LLL=3 LSeries=3 LargeReeSylow=10
Lattice=1 LinearSystem=1 LocalRing=2 MPQS=2 MaximalOrder=5 MaximalSubmodules=1 Meataxe=1 ModularCurve=2
ModularDegree=1 ModularForms=2 ModularSymbols=3 NFS=3 Newton=2 NilpotentQuotient=3 NormEquation=3 NormalClosure=1
NormalLattice=1 Nullspace=2 Orbits=2 Partition=3 PointSearch=2 PolyFact=3 PowerMap=2 Presentation=4
PrincipalUnitGroup=4 QuarticMinimise=2 QuarticReduce=2 Quaternion=3 Quotient=1 Radical=2 Random=1 RandomSchreier=2
Rank=2 Reduce=3 Reduction=4 ReeSylow=10 RegularModel=3 RegularRepresentation=1 Representation=1 Resolution=2
Resultant=1 RightHandFactors=2 RoundFour=6 SEA=5 Saturation=2 Selmer=4 SixDescent=1 SmallRoots=2 SmallerField=1
Smith=1 Socle=1 SparseMatrix=3 Spin=2 Splice=1 Stabiliser=1 Subfields=4 SubgroupLattice=2 Subgroups=4 Sublattices=1
SubmoduleLattice=2 SupersingularModule=2 SuzukiSylow=10 Sylow=1 Tate=4 Tensor=1 Theta=2 ThreeDescent=3 Transvection=4
TwelveDescent=1 TwoDescent=2 UnitGroup=6 User1=1 User2=1 User3=1 User4=1 User5=1 Variety=1 Verify=2 Voronoi=1
""".split())}

_level = {}


def _flag(name, flag):
    if flag not in _TOP:
        raise _arg_error(name, 'Unknown verbose flag "%s"' % flag)
    return _level.get(flag, 0)


def SetVerbose(*args):
    if not _BARE[1]:
        # (a procedure: it has no value, x := SetVerbose("LLL", 1))
        e = _bad_types("SetVerbose", args)
        e.args = (str(e).replace("types\n", "types (possibly calling function \nsignature of intrinsic as a procedure)\n", 1),)
        raise e
    if len(args) != 2 or not isinstance(args[0], str) or not (isinstance(args[1], bool) or _int(args[1])):
        raise _bad_types("SetVerbose", args)
    flag, n = args[0], int(args[1])
    _flag("SetVerbose", flag)
    if not 0 <= n <= _TOP[flag]:
        raise _arg_error("SetVerbose", "Argument 2 (%d) should be in the range [0 .. %d]" % (n, _TOP[flag]))
    _level[flag] = n  # (no value)


def GetVerbose(*args):
    if len(args) != 1 or not isinstance(args[0], str):
        raise _bad_types("GetVerbose", args)
    return _flag("GetVerbose", args[0])


def IsVerbose(*args, name="IsVerbose"):
    if not 1 <= len(args) <= 2 or not isinstance(args[0], str) or len(args) == 2 and not _int(args[1]):
        raise _bad_types(name, args)
    n = args[1] if len(args) == 2 else 1
    have = _flag(name, args[0])
    if n < 0:
        raise _arg_error(name, "Argument 2 (%d) should be >= 0" % n)
    return have >= n


def shown(word, flag, level):
    """The test of a vprint, vprintf or vtime statement; an error in it is IsVerbose's, as Magma says it, or vtime's own."""
    if word == "vtime" and flag not in _TOP:
        raise MagmaError('Unknown verbose flag "%s"' % flag, "vtime", False)
    return IsVerbose(flag, level)
