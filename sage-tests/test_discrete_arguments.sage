# Arguments that are no integers (rationals, reals, residues, NumPy arrays), named groups and codes over quotient rings, the
# order of the elements of a finite field for every field implementation, and of vectors over GF(2), and large counts of
# partitions and set partitions: every row is the output of Sage 10.9 (an exception by its type).
import sys
sys.tracebacklimit = int(0)

def T(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

T(1, lambda: (Partitions(5,max_part=3/2).list()))
T(2, lambda: (Partitions(5,max_part=1.5).list()))
T(3, lambda: (Partitions(5,min_part=3/2).list()))
T(4, lambda: (Partitions(5,max_slope=-1/2).list()))
T(5, lambda: (Partitions(1/2)))
T(6, lambda: (Compositions(1/2)))
T(7, lambda: (Compositions(5,length=1/2).list()))
T(8, lambda: (Compositions(5,max_part=3/2).list()))
T(9, lambda: (Partition([3/2,1])))
T(10, lambda: (Partition([2.5,1])))
T(11, lambda: (Partition([3,1/2])))
T(12, lambda: (Permutation([1/2,1])))
T(13, lambda: (Permutation([1,3])))
T(14, lambda: (Permutation([(1/2,1)])))
T(15, lambda: (Permutation(3)))
T(16, lambda: (stirling_number2(5,1/2)))
T(17, lambda: (stirling_number2(5/2,1)))
T(18, lambda: (stirling_number1(5,1/2)))
T(19, lambda: (stirling_number2(5,1.5)))
T(20, lambda: (stirling_number1(5.0,2.0)))
T(21, lambda: (bell_number(1/2)))
T(22, lambda: (bell_number(1.5)))
T(23, lambda: (Permutations(3,1.5)))
T(24, lambda: (Permutations(3,1.5).list()))
T(25, lambda: (Combinations(3,1.5).list()))
T(26, lambda: (Combinations(3,'2').list()))
T(27, lambda: (Subsets(3,2.0).list()))
T(28, lambda: (Subsets(3,1.5)))
T(29, lambda: (Subsets(3,SR(2)).list()))
T(30, lambda: (Combinations(3,SR(2)).list()))
T(31, lambda: (Subsets(3,GF(5)(2)).list()))
T(32, lambda: (Permutations(3)[1/2]))
T(33, lambda: (Permutations(3)[1.5]))
T(34, lambda: (Partitions(5)[1/2]))
T(35, lambda: (Permutations(GF(2)(1))))
T(36, lambda: (Partitions(GF(7)(3))))
T(37, lambda: (Compositions(GF(7)(3))))
T(38, lambda: (Partitions(Mod(3,8)).list()))
T(39, lambda: (Partitions(5,length=GF(7)(2)).list()))
T(40, lambda: (Partitions(SR(3)).list()))
T(41, lambda: (Partitions(True).list()))
T(42, lambda: (SymmetricGroup(1/2)))
T(43, lambda: (SymmetricGroup(1.5)))
T(44, lambda: (SymmetricGroup(3.0)))
T(45, lambda: (SymmetricGroup(-1)))
T(46, lambda: (SymmetricGroup(3)('(1,2,3)')^GF(3)(2)))
T(47, lambda: (SymmetricGroup(3)('(1,2,3)')^SR(2)))
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.bool_(True)
T(48, f)
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.bool_(False)
T(49, f)
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.int64(3)
T(50, f)
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.uint8(2)
T(51, f)
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.float64(3)
T(52, f)
def f():
    import numpy as np
    return SymmetricGroup(3)('(1,2)')^np.array(3)
T(53, f)
T(54, lambda: (SymmetricGroup(3)('(1,2)')^False))
T(55, lambda: (SymmetricGroup(3)('(1,2)')^None))
T(56, lambda: (SymmetricGroup(3)('(1,2)')^'2'))
T(57, lambda: (SymmetricGroup(3)('(1,2,3)')^(-1/2)))
T(58, lambda: (SymmetricGroup(3)('(1,2,3)')^SymmetricGroup(3)('(1,2)')))
T(59, lambda: (SymmetricGroup(3).orbit([1,2])))
T(60, lambda: (SymmetricGroup(3).orbit((1,2))))
T(61, lambda: (SymmetricGroup(3).orbit('1')))
T(62, lambda: (SymmetricGroup(3).orbit(None)))
T(63, lambda: (SymmetricGroup(3).stabilizer([1])))
T(64, lambda: (SymmetricGroup(3).stabilizer(7)))
T(65, lambda: (SymmetricGroup(3).stabilizer(0)))
def f():
    F=GF(2)
    return lfsr_autocorrelation([],3,1)
T(66, f)
T(67, lambda: (lfsr_autocorrelation([],0,0)))
T(68, lambda: (lfsr_autocorrelation([],0,1)))
T(69, lambda: (lfsr_autocorrelation([],-1,1)))
T(70, lambda: (lfsr_autocorrelation([],1,0)))
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],3,1)
T(71, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0)],3,1)
T(72, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],3/2,1)
T(73, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],3.0,1)
T(74, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],2.5,1)
T(75, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],'3',1)
T(76, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],SR(3),1)
T(77, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],0,1)
T(78, f)
def f():
    F=GF(2)
    return lfsr_autocorrelation(iter([F(1),F(0),F(1)]),3,1)
T(79, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],5/2)
T(80, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],6/2)
T(81, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],2.5)
T(82, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],3.0)
T(83, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],SR(3))
T(84, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],SR(5/2))
T(85, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],-1/2)
T(86, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],'3')
T(87, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],None)
T(88, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],True)
T(89, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],GF(7)(3))
T(90, f)
def f():
    import numpy as np;F=GF(2)
    return lfsr_sequence([F(1),F(1)],[F(1),F(0)],np.int64(4))
T(91, f)
def f():
    import numpy as np;F=GF(2)
    return lfsr_autocorrelation([F(1),F(0),F(1)],np.int64(3),np.int64(1))
T(92, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1)],[F(1),F(0)],5)
T(93, f)
def f():
    F=GF(2)
    return lfsr_sequence([F(1),F(1),F(0)],[F(1),F(0)],5)
T(94, f)
def f():
    F=GF(2)
    return lfsr_connection_polynomial([F(1),F(0),F(1)])
T(95, f)
T(96, lambda: ([(n, SymmetricGroup(n)) for n in (3.0, 0, 1)]))
T(97, lambda: (SymmetricGroup(3.0).degree()))
T(98, lambda: (SymmetricGroup(4/2)))
T(99, lambda: (SymmetricGroup('3')))
T(100, lambda: (SymmetricGroup(True)))
T(101, lambda: (SymmetricGroup(GF(7)(3))))
T(102, lambda: (SymmetricGroup(SR(3))))
T(103, lambda: (SymmetricGroup(None)))
T(104, lambda: (SymmetricGroup([1,2,3])))
T(105, lambda: (AlternatingGroup(1/2)))
T(106, lambda: (AlternatingGroup(3/2)))
T(107, lambda: (AlternatingGroup(3.5)))
T(108, lambda: (AlternatingGroup(4/2)))
T(109, lambda: (AlternatingGroup(4.0)))
T(110, lambda: (AlternatingGroup(-1)))
T(111, lambda: (AlternatingGroup('4')))
T(112, lambda: (CyclicPermutationGroup(1/2)))
T(113, lambda: (CyclicPermutationGroup(5/2)))
T(114, lambda: (CyclicPermutationGroup(2.5)))
T(115, lambda: (CyclicPermutationGroup(3.0)))
T(116, lambda: (CyclicPermutationGroup(6/2)))
T(117, lambda: (CyclicPermutationGroup('3')))
T(118, lambda: (CyclicPermutationGroup(0)))
T(119, lambda: (DihedralGroup(5/2)))
T(120, lambda: (DihedralGroup(2.5)))
T(121, lambda: (DihedralGroup(3.0)))
T(122, lambda: (DihedralGroup(6/2)))
T(123, lambda: (DihedralGroup('3')))
T(124, lambda: (DihedralGroup(0)))
T(125, lambda: (DihedralGroup(-1)))
T(126, lambda: (SymmetricGroup(3/2)))
T(127, lambda: (SymmetricGroup(-1/2)))
T(128, lambda: (SymmetricGroup(2.5)))
T(129, lambda: (SymmetricGroup(-1.5)))
T(130, lambda: (SymmetricGroup(-2)))
T(131, lambda: (MathieuGroup(11.5)))
T(132, lambda: (MathieuGroup(23/2)))
T(133, lambda: (MathieuGroup(11)))
T(134, lambda: ([1/2] in Partitions(5)))
T(135, lambda: ([1/2, 9/2] in Partitions(5)))
T(136, lambda: ([5/1] in Partitions(5)))
T(137, lambda: ([5.0] in Partitions(5)))
T(138, lambda: ([3/2,3/2] in Compositions(3)))
T(139, lambda: ([2.0,1] in Compositions(3)))
T(140, lambda: ({1/2} in Subsets(3)))
T(141, lambda: ({1/2} in Subsets([1/2,2])))
T(142, lambda: ([1/2] in Combinations(3)))
T(143, lambda: ([1/2,1] in Permutations(2)))
T(144, lambda: ([1.0,2.0] in Permutations(2)))
T(145, lambda: ([1/2] in Permutations([1/2])))
T(146, lambda: (Partitions(5).unrank(1/2)))
T(147, lambda: (Partitions(5).unrank(1.5)))
T(148, lambda: (Partitions(5).unrank(2.0)))
T(149, lambda: (Subsets(3).unrank(1/2)))
T(150, lambda: (Subsets(3).unrank(1.5)))
T(151, lambda: (Permutations(3).unrank(1.5)))
T(152, lambda: (Compositions(3).unrank(1/2)))
T(153, lambda: (Compositions(3).unrank(1.5)))
T(154, lambda: (Compositions(3).unrank(1.0)))
T(155, lambda: (Partitions(5).unrank(-1)))
T(156, lambda: (Permutations(3).unrank(6)))
T(157, lambda: (lfsr_autocorrelation([1,0],2,None)))
T(158, lambda: (lfsr_autocorrelation([GF(3)(2),GF(3)(1)],2,0)))
T(159, lambda: (lfsr_autocorrelation([1,2,3,4,5],3,2)))
T(160, lambda: (lfsr_autocorrelation([1,2,3,4,5],3,3)))
T(161, lambda: (lfsr_autocorrelation([1,2,3],3,2)))
T(162, lambda: (lfsr_autocorrelation([1,2],3,2)))
T(163, lambda: (lfsr_autocorrelation([1,2],3,0)))
T(164, lambda: (bell_number(-1/2)))
T(165, lambda: (number_of_partitions(-1)))
T(166, lambda: (number_of_partitions('3')))
T(167, lambda: (number_of_partitions(4/2)))
T(168, lambda: (catalan_number(1/2)))
T(169, lambda: (catalan_number(1.5)))
T(170, lambda: (fibonacci(1/2)))
T(171, lambda: (fibonacci(1.5)))
T(172, lambda: (fibonacci(3.0)))
T(173, lambda: (lucas_number1(1/2,1,-1)))
T(174, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),1/2)))
T(175, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),1.5)))
T(176, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),1.0).number_errors()))
T(177, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),(1,))))
T(178, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),())))
T(179, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),'1')))
T(180, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),None)))
T(181, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),SR(1)).number_errors()))
T(182, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),int(2)).number_errors()))
T(183, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),-1/2)))
T(184, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),-1).number_errors()))
T(185, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),(-1,1)).number_errors()))
T(186, lambda: (channels.StaticErrorRateChannel(VectorSpace(GF(7),3),4)))
T(187, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),1/2,0)))
T(188, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),1.5,0)))
T(189, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),0,1/2)))
T(190, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),0,1.5)))
T(191, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),1,1.0).number_erasures()))
T(192, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),-1,1).number_errors()))
T(193, lambda: (channels.ErrorErasureChannel(VectorSpace(GF(7),3),'1',1)))
T(194, lambda: (crystals.KirillovReshetikhin(['A',2,1],1/2,1)))
T(195, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,2.0)))
T(196, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,4/2)))
T(197, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,0).list()))
T(198, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,0).cardinality()))
T(199, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,-1)))
T(200, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,-1).list()))
T(201, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,-1).cardinality()))
T(202, lambda: (crystals.KirillovReshetikhin(['A',2,1],0,1)))
T(203, lambda: (crystals.KirillovReshetikhin(['A',2,1],3,1)))
T(204, lambda: (crystals.KirillovReshetikhin(['A',2,1],-1,1)))
T(205, lambda: (crystals.KirillovReshetikhin(['B',2,1],1,1/2)))
T(206, lambda: (crystals.KirillovReshetikhin(['B',2,1],1,0)))
T(207, lambda: (crystals.KirillovReshetikhin(['B',2,1],1,0).cardinality()))
T(208, lambda: (crystals.KirillovReshetikhin(['B',2,1],3,1)))
T(209, lambda: (crystals.KirillovReshetikhin(['B',2,1],0,1)))
T(210, lambda: (crystals.KirillovReshetikhin(['C',2,1],1,1/2)))
T(211, lambda: (crystals.KirillovReshetikhin(['D',4,1],1,1/2)))
T(212, lambda: (crystals.KirillovReshetikhin(['E',6,1],1,1/2)))
T(213, lambda: (crystals.KirillovReshetikhin(['E',6,1],1,0)))
T(214, lambda: (crystals.KirillovReshetikhin(['E',6,1],1,0).cardinality()))
T(215, lambda: (crystals.KirillovReshetikhin(['E',6,1],1,2.5)))
T(216, lambda: (crystals.KirillovReshetikhin(['E',6,1],7,1)))
T(217, lambda: (crystals.KirillovReshetikhin(['A',4,2],1,1/2)))
T(218, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,SR(2))))
T(219, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,True)))
T(220, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,int(2)).cardinality()))
T(221, lambda: (crystals.KirillovReshetikhin(['A',2,1],1,GF(7)(2))))
def f():
    import numpy as np
    return crystals.KirillovReshetikhin(['A',2,1],1,np.int64(2)).cardinality()
T(222, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x^2+2),2)
T(223, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x^2+2),2).dimension()
T(224, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x^2+1),2)
T(225, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x),2).dimension()
T(226, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x),2)
T(227, f)
def f():
    R.<x>=GF(2)[]
    return codes.HammingCode(R.quotient(x^2+x+1),2).dimension()
T(228, f)
def f():
    R.<x>=GF(2)[]
    return codes.HammingCode(R.quotient(x^2+x+1),2).minimum_distance()
T(229, f)
def f():
    R.<x>=GF(2)[]
    return codes.HammingCode(R.quotient(x^2+x+1),2).generator_matrix()
T(230, f)
def f():
    R.<x>=GF(2)[]
    return codes.HammingCode(R.quotient(x^2+x+1),2).parity_check_matrix()
T(231, f)
def f():
    R.<x>=GF(3)[]
    return codes.HammingCode(R.quotient(x^2+1),2).length()
T(232, f)
def f():
    R.<x>=QQ[]
    return codes.HammingCode(R.quotient(x^2+2),2)
T(233, f)
def f():
    R.<x>=ZZ[]
    return codes.HammingCode(R.quotient(x^2+2),2)
T(234, f)
T(235, lambda: (codes.HammingCode(CC,2)))
T(236, lambda: (codes.HammingCode(RR,2)))
T(237, lambda: (codes.HammingCode(QuadraticField(2),2)))
T(238, lambda: (codes.HammingCode(GF(3)['t'],2)))
T(239, lambda: (codes.HammingCode(GF(3)['t'].fraction_field(),2)))
T(240, lambda: (codes.HammingCode(Zmod(9),2)))
T(241, lambda: (codes.HammingCode(GF(5),1).dimension()))
T(242, lambda: (codes.HammingCode(GF(5),0)))
T(243, lambda: (codes.HammingCode(GF(5),-1)))
T(244, lambda: (codes.HammingCode(GF(5),1/2)))
T(245, lambda: (codes.HammingCode(GF(5),1.5)))
T(246, lambda: (codes.HammingCode(GF(5),2.0).dimension()))
T(247, lambda: (codes.HammingCode(5,2)))
def f():
    R.<x>=GF(5)[]
    return R.quotient(x^2+2).is_finite()
T(248, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(x^2+2).is_field()
T(249, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(x^2+1).is_finite()
T(250, f)
def f():
    R.<x>=QQ[]
    return R.quotient(x^2+1).is_finite()
T(251, f)
def f():
    R.<x>=QQ[]
    return R.quotient(R(1)).is_finite()
T(252, f)
def f():
    R.<x>=ZZ[]
    return R.quotient(x^2+1).is_finite()
T(253, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(R(1)).is_finite()
T(254, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(x^2+2).order()
T(255, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(x^2+2).cardinality()
T(256, f)
def f():
    import numpy as np
    return Combinations(np.array([1,2,3]),2).list()
T(257, f)
def f():
    import numpy as np
    return Combinations(np.array([5]),1).list()
T(258, f)
def f():
    import numpy as np
    return Subsets(np.array([1,2,3]),2).cardinality()
T(259, f)
def f():
    import numpy as np
    return Subsets(np.array([5])).list()
T(260, f)
def f():
    import numpy as np
    return Permutations(np.array([1,2,3])).cardinality()
T(261, f)
def f():
    import numpy as np
    return Permutations(np.array([5])).list()
T(262, f)
def f():
    import numpy as np
    return Permutations(np.array([5,6]),1).list()
T(263, f)
def f():
    import numpy as np
    return Permutations(np.array([5]),1).list()
T(264, f)
def f():
    import numpy as np
    return Permutations(np.array([])).list()
T(265, f)
def f():
    import numpy as np
    return Combinations(np.array([])).list()
T(266, f)
def f():
    import numpy as np
    return Subsets(np.array([])).list()
T(267, f)
def f():
    import numpy as np
    return Subsets(np.array([[1,2],[3,4]])).list()
T(268, f)
def f():
    import numpy as np
    return Combinations(np.bool_(True)).list()
T(269, f)
def f():
    import numpy as np
    return Combinations(np.float64(3)).list()
T(270, f)
def f():
    import numpy as np
    return Combinations([1,2,3],np.int64(2)).list()
T(271, f)
def f():
    import numpy as np
    return Combinations([1,2,3],np.array([2])).list()
T(272, f)
def f():
    import numpy as np
    return Permutations(3,np.int64(2)).cardinality()
T(273, f)
def f():
    import numpy as np
    return Partitions(np.array([3])).list()
T(274, f)
def f():
    import numpy as np
    return Compositions(np.array([3])).list()
T(275, f)
T(276, lambda: (Permutations(1/2)))
T(277, lambda: (Permutations(1/2).list()))
T(278, lambda: (Permutations(1/2,1)))
T(279, lambda: (Permutations(-1/2)))
T(280, lambda: (Permutations(3,1/2)))
T(281, lambda: (Permutations(3,1/2).list()))
T(282, lambda: (Permutations([1,2],1/2)))
T(283, lambda: (Permutations([1,2],-1).list()))
T(284, lambda: (Combinations(1/2).list()))
T(285, lambda: (Combinations(-1/2).list()))
T(286, lambda: (Combinations(1/2,1).list()))
T(287, lambda: (Combinations(1/2)))
T(288, lambda: (Combinations(1/2).cardinality()))
T(289, lambda: (Combinations(4/2).list()))
T(290, lambda: (Combinations(3,1/2).list()))
T(291, lambda: (Combinations(3,-1).list()))
T(292, lambda: (Combinations(QQ(-3)).list()))
T(293, lambda: (Subsets(1/2).list()))
T(294, lambda: (Subsets(1/2)))
T(295, lambda: (Subsets(1/2,1).list()))
T(296, lambda: (Subsets(4/2).list()))
T(297, lambda: (Subsets(4/2)))
T(298, lambda: (Subsets(-1)))
T(299, lambda: (Subsets(QQ(-1))))
T(300, lambda: (Subsets(QQ(-1)).list()))
T(301, lambda: (Subsets(3,1/2).list()))
T(302, lambda: (Subsets(3,1/2)))
T(303, lambda: (Subsets(3,-1).list()))
T(304, lambda: (Subsets(RR(1.5))))
T(305, lambda: (Subsets(1.0).list()))
T(306, lambda: (Combinations(1.0).list()))
T(307, lambda: (Combinations(1.5)))
def f():
    x=SR.var('x')
    return Combinations(x).list()
T(308, f)
def f():
    x=SR.var('x')
    return Subsets(x).list()
T(309, f)
T(310, lambda: (Combinations(SR(3)).list()))
T(311, lambda: (Subsets(SR(3)).list()))
T(312, lambda: (Permutations(SR(3)).list()))
T(313, lambda: (Combinations(SR(1/2)).list()))
T(314, lambda: (Combinations(GF(7)(3)).list()))
T(315, lambda: (Subsets(GF(7)(3)).list()))
T(316, lambda: (Permutations(GF(7)(3)).list()))
T(317, lambda: (Combinations(Mod(3,8)).list()))
T(318, lambda: (Combinations(None)))
T(319, lambda: (Combinations((3,1),1).list()))
T(320, lambda: (Combinations({3},1).list()))
T(321, lambda: (Combinations(QQ['x'](1/2)).list()))
T(322, lambda: (Combinations(Fraction(3))))
def f():
    from fractions import Fraction
    return Combinations(Fraction(3)).list()
T(323, f)
def f():
    from fractions import Fraction
    return Combinations(Fraction(int(1),int(2))).list()
T(324, f)
def f():
    from fractions import Fraction
    return Subsets(Fraction(int(1),int(2))).list()
T(325, f)
def f():
    n=130;s=lambda i:vector(GF(2),[int(j==i) for j in range(n)])
    return [(i,j) for i in (0,1,62,63,64,65,127,128,129) for j in (0,1,62,63,64,65,127,128,129) if s(i)<s(j)]
T(326, f)
def f():
    n=130;s=lambda *t:vector(GF(2),[int(j in t) for j in range(n)])
    return [s(*a)<s(*b) for a in ((0,129),(1,2),(64,),(63,65),(5,70)) for b in ((0,129),(1,2),(64,),(63,65),(5,70))]
T(327, f)
T(328, lambda: (sorted(GF(2)^2)))
T(329, lambda: (sorted(GF(2)^3)))
T(330, lambda: (sorted(GF(3)^2)))
T(331, lambda: (sorted(GF(4,'a')^2)))
T(332, lambda: (sorted(GF(8,'a')^1)))
T(333, lambda: (sorted(vector(Zmod(4),[i,j]) for i in range(4) for j in range(2))))
T(334, lambda: (sorted(vector(Zmod(2),[i,j]) for i in range(2) for j in range(2))))
T(335, lambda: (max(vector(GF(2),[1,0]),vector(GF(2),[0,1]))))
T(336, lambda: ([vector(GF(2),[1,0])<vector(GF(2),[0,1]),vector(GF(2),[1,0])>vector(GF(2),[0,1]),vector(GF(2),[1,0])<=vector(GF(2),[0,1]),vector(GF(2),[1,0])>=vector(GF(2),[0,1]),vector(GF(2),[1,1])<=vector(GF(2),[1,1]),vector(GF(2),[1,1])<vector(GF(2),[1,1])]))
T(337, lambda: (vector(GF(2),[1,0])<vector(GF(3),[0,1])))
T(338, lambda: (vector(GF(2),[1,0])<vector(GF(2),[0,1,1])))
T(339, lambda: (vector(GF(2),[1,0])<[0,1]))
T(340, lambda: (vector(GF(2),[1,0])<1))
T(341, lambda: (vector(GF(2),[1,0])==vector(ZZ,[1,0])))
T(342, lambda: (sorted(LinearCode(matrix(GF(2),[[1,1,0],[0,1,1]])))))
T(343, lambda: (sorted(codes.HammingCode(GF(2),3))[:6]))
T(344, lambda: (min(codes.HammingCode(GF(2),3)),max(codes.HammingCode(GF(2),3))))
T(345, lambda: (sorted(matrix(GF(2),[[1,0,1],[0,1,1],[1,1,0]]).rows())))
T(346, lambda: (sorted(matrix(GF(2),[[1,0,1],[0,1,1],[1,1,0]]).columns())))
T(347, lambda: (sorted((GF(2)^3).subspace([(1,0,1),(0,1,0)]))))
T(348, lambda: (sorted([vector(QQ,[1,0]),vector(QQ,[0,1])])))
T(349, lambda: (sorted([vector(GF(101),[100,0]),vector(GF(101),[0,1])])))
T(350, lambda: (sorted([vector(GF(2^20,'a'),[1,0]),vector(GF(2^20,'a'),[0,1]),vector(GF(2^20,'a'),[GF(2^20,'a').gen(),0])])))
T(351, lambda: (sorted([vector(GF(2),[]),vector(GF(2),[])])))
def f():
    R.<x>=GF(2)[];K=GF(2^64,'a',modulus=sum(x^i for i in [0, 1, 3, 4, 64]));a=K.gen();V=[0, 1, 2, 3, 182047146331078656, 3125140389427113411, 3433768247134474666, 4927760411464392432, 6161655336973386967, 6241004153072892496, 8554152435637441414, 9223372036854775808, 9223372036854775809, 11154724468997675805, 11311824479506114158, 12481870810729348949, 12914534235823195896, 13375095327146017364, 13432775802013361423, 17273270491546954567, 17454594004151126631];E=[sum([a^i for i in range(64) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(352, f)
def f():
    R.<x>=GF(2)[];K=GF(2^64,'a',modulus=sum(x^i for i in [0, 1, 3, 4, 64]),impl='pari_ffelt');a=K.gen();V=[0, 1, 2, 3, 182047146331078656, 3125140389427113411, 3433768247134474666, 4927760411464392432, 6161655336973386967, 6241004153072892496, 8554152435637441414, 9223372036854775808, 9223372036854775809, 11154724468997675805, 11311824479506114158, 12481870810729348949, 12914534235823195896, 13375095327146017364, 13432775802013361423, 17273270491546954567, 17454594004151126631];E=[sum([a^i for i in range(64) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(353, f)
def f():
    R.<x>=GF(2)[];K=GF(2^64,'a',modulus=sum(x^i for i in [0, 1, 3, 4, 64]),impl='ntl');a=K.gen();V=[0, 1, 2, 3, 182047146331078656, 3125140389427113411, 3433768247134474666, 4927760411464392432, 6161655336973386967, 6241004153072892496, 8554152435637441414, 9223372036854775808, 9223372036854775809, 11154724468997675805, 11311824479506114158, 12481870810729348949, 12914534235823195896, 13375095327146017364, 13432775802013361423, 17273270491546954567, 17454594004151126631];E=[sum([a^i for i in range(64) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(354, f)
def f():
    R.<x>=GF(2)[];K=GF(2^65,'a',modulus=sum(x^i for i in [0, 18, 65]),impl='pari_ffelt');a=K.gen();V=[1, 2, 3, 97243840119510984, 476838305652015104, 3679815936586469158, 3871789536653616896, 4390550230527776901, 5371287560318396856, 9223372036854775808, 14251589919669768589, 16367131263061989517, 18446744073709551616, 18446744073709551617, 19614931608314204634, 20889564718729465513, 22584368574316067596, 24749254255585244084, 25524111196991366913, 26226757895626802007, 35488395712015197619];E=[sum([a^i for i in range(65) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(355, f)
def f():
    R.<x>=GF(2)[];K=GF(2^65,'a',modulus=sum(x^i for i in [0, 18, 65]),impl='ntl');a=K.gen();V=[1, 2, 3, 97243840119510984, 476838305652015104, 3679815936586469158, 3871789536653616896, 4390550230527776901, 5371287560318396856, 9223372036854775808, 14251589919669768589, 16367131263061989517, 18446744073709551616, 18446744073709551617, 19614931608314204634, 20889564718729465513, 22584368574316067596, 24749254255585244084, 25524111196991366913, 26226757895626802007, 35488395712015197619];E=[sum([a^i for i in range(65) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(356, f)
def f():
    R.<x>=GF(2)[];K=GF(2^100,'a',modulus=sum(x^i for i in [0, 15, 100]));a=K.gen();V=[1, 2, 3, 58732343824744448, 9223372036854775808, 17677992768162104352, 18446744073709551616, 54228178842912854955, 47286983572213514256595751034, 112512502040383470523086132178, 165072162018972821111481095935, 204392825653538102297448037016, 239545015158374622306666336776, 283533848738342429884628408011, 412228344103432804106226539342, 633825300114114700748351602688, 633825300114114700748351602689, 635209007319675762324446008446, 673181228126729017186139494751, 1001342366908380562445594012152, 1059979040074540387723414777044, 1101779360851350431407720287473];E=[sum([a^i for i in range(100) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(357, f)
def f():
    R.<x>=GF(2)[];K=GF(2^100,'a',modulus=sum(x^i for i in [0, 15, 100]),impl='ntl');a=K.gen();V=[1, 2, 3, 58732343824744448, 9223372036854775808, 17677992768162104352, 18446744073709551616, 54228178842912854955, 47286983572213514256595751034, 112512502040383470523086132178, 165072162018972821111481095935, 204392825653538102297448037016, 239545015158374622306666336776, 283533848738342429884628408011, 412228344103432804106226539342, 633825300114114700748351602688, 633825300114114700748351602689, 635209007319675762324446008446, 673181228126729017186139494751, 1001342366908380562445594012152, 1059979040074540387723414777044, 1101779360851350431407720287473];E=[sum([a^i for i in range(100) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(358, f)
def f():
    R.<x>=GF(2)[];K=GF(2^128,'a',modulus=sum(x^i for i in [0, 1, 2, 7, 128]),impl='pari_ffelt');a=K.gen();V=[1, 2, 3, 1480387932979200, 9223372036854775808, 11210949193954984106, 18446744073709551616, 18785548388759119473, 14642601699625072787300698709882816061, 80574133790197198606578687954361880599, 91301349366392016889207287096842902982, 118145410363059065364830814928582344807, 136851463434331460969669853495478838251, 170141183460469231731687303715884105728, 170141183460469231731687303715884105729, 195470416395499005016219029071068314557, 198772483231597993155162056579304831424, 206340699485668935271796901261216734259, 229392763959009484345503432163856103185, 240058411186235057340140879892481037573, 263591227200656105695774921313525016442, 339589645431093818321628388947692639103];E=[sum([a^i for i in range(128) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(359, f)
def f():
    R.<x>=GF(2)[];K=GF(2^130,'a',modulus=sum(x^i for i in [0, 3, 130]),impl='pari_ffelt');a=K.gen();V=[1, 2, 3, 67773888836141056, 219050221860569377, 9223372036854775808, 18446744073709551616, 39111935671680721322, 250997976766136151199396874424151755189, 322083795473107804583250484157959178881, 370505076914076109028896044982689264523, 415724977423566291025143331526067264356, 680564733841876926926749214863536422912, 680564733841876926926749214863536422913, 727910173831225996858649822791653818677, 798329200116898916279052827732303648194, 946230436770989768627196201121494283689, 1053437647184597678443367118562462089869, 1147762022796906597079531403402622782852, 1196944657647729342195223478047515055133, 1307798275688096736398669627893182688989, 1340532560546124367849061938484327485317];E=[sum([a^i for i in range(130) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(360, f)
def f():
    R.<x>=GF(2)[];K=GF(2^130,'a',modulus=sum(x^i for i in [0, 3, 130]),impl='ntl');a=K.gen();V=[1, 2, 3, 67773888836141056, 219050221860569377, 9223372036854775808, 18446744073709551616, 39111935671680721322, 250997976766136151199396874424151755189, 322083795473107804583250484157959178881, 370505076914076109028896044982689264523, 415724977423566291025143331526067264356, 680564733841876926926749214863536422912, 680564733841876926926749214863536422913, 727910173831225996858649822791653818677, 798329200116898916279052827732303648194, 946230436770989768627196201121494283689, 1053437647184597678443367118562462089869, 1147762022796906597079531403402622782852, 1196944657647729342195223478047515055133, 1307798275688096736398669627893182688989, 1340532560546124367849061938484327485317];E=[sum([a^i for i in range(130) if (int(v)>>i)&1],K(0)) for v in V]
    return [V[E.index(e)] for e in sorted(E)]
T(361, f)
def f():
    R.<x>=GF(65537)[];f=x^2-3 if (x^2-3).is_irreducible() else R.irreducible_element(2,algorithm='first_lexicographic');K=GF(65537^2,'a',modulus=f);a=K.gen();V=[[27341, 50971], [1939, 46469], [18434, 63034], [17996, 11349], [15457, 8597], [59165, 18680], [22161, 35934], [45727, 13005], [36287], [22718], [21263], [1705], [23049], [59860, 50893], [1], [2], [0, 1], [0, 2]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)]
T(362, f)
def f():
    R.<x>=GF(2305843009213693951)[];f=x^2-7
    return f.is_irreducible()
T(363, f)
def f():
    R.<x>=GF(3)[];f=x^41+2*x+1
    return f.is_irreducible()
T(364, f)
def f():
    R.<x>=GF(3)[];f=x^30+x+2
    return f.is_irreducible()
T(365, f)
def f():
    p=9223372036854775837;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[8589727616586344453, 3406382097061735289], [3434298343398869075, 8238189578454333843], [1672576148184018844, 772555797688975202], [8356280309292621240, 1165187156084522678], [3508723071049566821], [554925806036488741], [8126364788730623507, 9219187472956490868], [1567766003366382319], [5131199888064844944, 5815838151729859751], [5331846002016807034], [1990900198924841328], [7129916304139001011, 10052296588488942], [1], [9223372036854775836], [0, 1], [9223372036854775836, 1], [1, 9223372036854775836]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(366, f)
def f():
    p=9223372036854775783;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[8550454566321130068], [3463036814297732616], [673659823974740751, 5805696824752027662], [6224938380246678735], [803763380971019245, 3067560992413806398], [3782052186709406456], [2272527734455724568], [552419148925104815], [4490152341592971806, 6291053987529248840], [4693455265587687375], [6750532611685967610], [5937224085822156941], [1], [9223372036854775782], [0, 1], [9223372036854775782, 1], [1, 9223372036854775782]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(367, f)
def f():
    p=18446744073709551557;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[7283759034045527999, 18263240433858946014], [4976838816470850702], [16322880327761960503, 3886917580166169791], [18369926596744130238], [18249395222901920757], [8145006363648925211], [14253608974870087113, 6068156439539403604], [1353964389905729750, 1662368496690140242], [11742965031043472267], [11091729157673477901], [11476627635596427016, 2346814830205563457], [10598968826032127645, 15984577260665420000], [1], [18446744073709551556], [0, 1], [18446744073709551556, 1], [1, 18446744073709551556]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(368, f)
def f():
    p=36893488147419103363;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[11570625764312075274, 16757460109551031308], [3501204325738428651], [35973657059242379059], [19894773123119134697, 1915504055000662630], [36205083507152240731], [31443941024462104891], [27504086331163804689, 18025756523525378908], [19814387016309864048], [16877809717174869453], [23412495535479986432], [1115208544606660872, 23648022724884756415], [6680399064671577896], [1], [36893488147419103362], [0, 1], [36893488147419103362, 1], [1, 36893488147419103362]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(369, f)
def f():
    p=4611686018427388039;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[3052612868420771316, 4379191531736970962], [2875890734109738347, 309368976662079809], [4447839527576816761], [2869050315917879925], [694177748839229514, 3245096772849370385], [4365223137020066212], [279188318042738216], [134038935266624296, 3497285192377211951], [666380323371529112], [3582692802972398555], [4266936898209322248, 2861412697119936100], [205595117248052330], [1], [4611686018427388038], [0, 1], [4611686018427388038, 1], [1, 4611686018427388038]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(370, f)
def f():
    p=2147483647;p=p if is_prime(p) else next_prime(p);R.<x>=GF(p)[];c=[c for c in range(1,99) if kronecker(-c,p)==-1][0];K=GF(p^2,'a',modulus=x^2+c);a=K.gen();V=[[2055991745], [1067837481], [549391204, 1925043976], [790169509], [307563418, 1456288075], [1113243979], [1618711510], [1417317730, 1997807119], [1070114804, 1914968990], [702142591], [1430007344, 538157906], [1361876430], [1], [2147483646], [0, 1], [2147483646, 1], [1, 2147483646]];E=[sum([c*a^i for i,c in enumerate(v)],K(0)) for v in V]
    return [E.index(e) for e in sorted(E)],[parent(E[0]) is K]
T(371, f)
def f():
    R.<x>=ZZ[]
    return R.quotient(R(2)).is_finite()
T(372, f)
def f():
    R.<x>=ZZ[]
    return R.quotient(R(1)).is_finite()
T(373, f)
def f():
    R.<x>=ZZ[]
    return R.quotient(R(-1)).is_finite()
T(374, f)
def f():
    R.<x>=QQ[]
    return R.quotient(R(2)).is_finite()
T(375, f)
def f():
    R.<x>=QQ[]
    return R.quotient(R(0))
T(376, f)
def f():
    R.<x>=GF(5)[]
    return R.quotient(R(0))
T(377, f)
def f():
    R.<x>=Zmod(4)[]
    return R.quotient(2*x+1).is_finite()
T(378, f)
def f():
    R.<x>=Zmod(4)[]
    return R.quotient(x+1).is_finite()
T(379, f)
def f():
    R.<x>=Zmod(4)[]
    return R.quotient(R(2)).is_finite()
T(380, f)
def f():
    R.<x>=GF(9,'a')[]
    return R.quotient(x^2+2).is_finite()
T(381, f)
def f():
    R.<x>=QQ[]
    return R.quotient(x^2+2).is_finite()
T(382, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,3)
    return (C,C.length(),C.dimension(),C.base_ring(),C.minimum_distance())
T(383, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,2)
    return C.parity_check_matrix()
T(384, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,2)
    return C.generator_matrix()
T(385, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,2)
    return C==codes.HammingCode(K,2)
T(386, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,2)
    return C.is_perfect()
T(387, f)
def f():
    R.<x>=GF(5)[]
    K=R.quotient(x^2+2);C=codes.HammingCode(K,2)
    return C.cardinality()
T(388, f)
def f():
    R.<x>=GF(5)[]
    return codes.HammingCode(R.quotient(x^2+2),0).dimension()
T(389, f)
T(390, lambda: (fibonacci(None)))
T(391, lambda: (fibonacci('5')))
T(392, lambda: (fibonacci(-3)))
T(393, lambda: (fibonacci(-3/2)))
T(394, lambda: (fibonacci(4/2)))
T(395, lambda: (fibonacci(2.5)))
T(396, lambda: (fibonacci(True)))
T(397, lambda: (fibonacci(SR(5))))
def f():
    import numpy as np
    return fibonacci(np.int64(7))
T(398, f)
T(399, lambda: (fibonacci(GF(7)(3))))
T(400, lambda: (fibonacci(10^5)%10007))
T(401, lambda: (MathieuGroup('11')))
T(402, lambda: (MathieuGroup(13)))
T(403, lambda: (MathieuGroup(None)))
T(404, lambda: (SymmetricGroup(range(1,4)).order()))
T(405, lambda: (SymmetricGroup('ab')))
T(406, lambda: (SymmetricGroup('3').order()))
def f():
    K=GF(5^8,'a')
    return sorted([K.gen()^i for i in range(30)])
T(407, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.list()
T(408, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return [K.gen()^2, K.gen().minpoly(), K.multiplicative_generator()]
T(409, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.gen()<GF(9,'a').gen()
T(410, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return matrix(K,[[1]])*matrix(GF(9,'a'),[[1]])
T(411, f)
T(412, lambda: ([list(GF(p^n,'a'))[:7] for p,n in ((3,11),(3,10),(5,7),(5,6),(7,6),(101,3),(257,2),(2,8),(2,16),(2,17))]))
T(413, lambda: ([list(GF(p^n,'a',impl='pari_ffelt'))[:7] for p,n in ((3,2),(3,11),(5,2),(2,3),(2,8),(2,17))]))
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.gen()
T(414, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return [K[i] for i in range(9)]
T(415, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return list(LinearCode(matrix(K,[[1]])))
T(416, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return [e.log(K.gen()) for e in K if e]
T(417, f)
def f():
    K=GF(4,'a',impl='pari_ffelt')
    return list(K^2)[:6]
T(418, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.gen()+1, K(5), K('a+1'), 2*K.gen(), GF(3)(1)+K.gen()
T(419, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.gen().charpoly('x'), K.gen().trace(), K.gen().norm(), K.gen().is_square(), K.gen().multiplicative_order()
T(420, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    R.<x>=K[]
    return (x^2-K.gen()).factor()
T(421, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return matrix(K,[[K.gen(),1],[1,1]]).inverse()
T(422, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return matrix(K,[[K.gen(),1],[1,1]]).charpoly()
T(423, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return vector(K,[1,K.gen()])*vector(K,[K.gen(),1])
T(424, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return vector(K,[1,K.gen()])+vector(GF(3),[1,1])
T(425, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    E=EllipticCurve(K,[0,1,0,0,1])
    return E.order(), E.j_invariant()
T(426, f)
def f():
    K=GF(16,'a',impl='pari_ffelt')
    return K.subfields()
T(427, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return Hom(GF(9,'a'),K)
T(428, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.is_isomorphic(GF(9,'a'))
T(429, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K(GF(9,'b').gen())
T(430, f)
def f():
    K=GF(81,'a',impl='pari_ffelt')
    return [K.degree(),K.characteristic(),K.polynomial(),K.prime_subfield()]
T(431, f)
def f():
    K=GF(3^11,'a');E=[[0], [1], [2], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [2, 1, 2, 1, 2, 2, 2, 2, 0, 1, 0], [2, 0, 0, 0, 1, 1, 0, 1, 2, 0, 2], [0, 0, 2, 0, 1, 1, 0, 1, 0, 0, 0], [2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0], [1, 1, 0, 2, 2, 2, 0, 0, 2, 0, 1], [1, 0, 1, 1, 0, 0, 1, 0, 1, 1, 2], [2, 0, 2, 2, 2, 1, 0, 1, 1, 1, 1], [2, 1, 0, 1, 1, 2, 0, 0, 1, 0, 2], [1, 0, 2, 1, 1, 1], [0, 1, 0, 2, 0, 2, 0, 0, 0, 1], [2, 1, 2, 1, 1, 0], [2, 1, 1, 0, 1, 0, 0, 1, 2, 2], [0, 1, 1, 2, 2, 0], [2, 1, 1, 0, 0]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*3^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(432, f)
def f():
    K=GF(5^7,'a');E=[[0], [1], [4], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 0, 0, 0, 0, 1], [4, 4, 4, 4, 4, 4, 4], [1, 0, 0, 0, 0, 0, 1], [3, 1, 2, 0, 1, 3, 0], [3, 4, 4, 2, 1, 3, 0], [1, 3, 2, 1, 2, 2, 3], [4, 3, 4, 4, 0, 0, 1], [2, 2, 4, 2, 4, 2, 4], [0, 3, 2, 2, 4, 1, 0], [0, 2, 4, 3, 0, 4, 1], [0, 3, 3, 4, 4, 3, 3], [3, 1, 2, 3], [0, 2, 0, 3, 4, 2, 3], [1, 1, 3], [4, 3, 2, 4, 1, 3], [4, 0, 0, 1, 2], [0, 0, 0, 2, 3, 0, 3]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*5^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(433, f)
def f():
    K=GF(7^6,'a');E=[[0], [1], [6], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 0, 0, 0, 1], [6, 6, 6, 6, 6, 6], [1, 0, 0, 0, 0, 1], [5, 2, 5, 2, 1, 3], [2, 2, 0, 5, 5, 3], [1, 6, 1, 1, 5, 1], [0, 5, 4, 3, 5, 2], [0, 3, 0, 3, 6, 5], [3, 1, 0, 0, 4, 6], [6, 4, 4, 2, 0, 5], [0, 1, 6, 3, 0, 3], [5], [5, 0], [3, 6, 0, 0], [6, 3, 3], [5, 0, 0], [1, 5]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*7^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(434, f)
def f():
    K=GF(101^3,'a');E=[[0], [1], [100], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 1], [100, 100, 100], [1, 0, 1], [54, 73, 85], [31, 35, 7], [63, 89, 31], [6, 90, 25], [36, 47, 12], [9, 53, 98], [40, 48, 96], [98, 71, 0], [83, 97], [73], [56], [88], [100, 2, 93], [89]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*101^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(435, f)
def f():
    K=GF(257^2,'a');E=[[0], [1], [256], [0, 1], [1, 1], [0, 2], [0, 0], [0, 1], [256, 256], [1, 1], [219, 64], [185, 103], [169, 183], [6, 83], [83, 48], [137, 87], [73, 228], [222, 219], [170], [228, 116], [222, 87], [24, 82], [251, 0], [64]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*257^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(436, f)
def f():
    K=GF(2^16,'a');E=[[0], [1], [1], [0, 1], [1, 1], [0, 0], [0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 1], [1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 0, 1], [1, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 0, 0, 0, 1], [1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 0, 1], [1, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1], [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0], [0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0, 1, 1], [0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 1, 1, 1, 0], [1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1, 1], [1, 0, 0], [0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1], [0, 0, 0, 1, 0], [1], [1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 0, 1]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*2^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(437, f)
def f():
    K=GF(2^20,'a');E=[[0], [1], [1], [0, 1], [1, 1], [0, 0], [0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 1, 0], [0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1, 0, 0], [1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0], [1, 1, 0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0], [1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 1, 0], [0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 1], [0, 1, 1, 0, 1, 1, 1, 0, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 1], [1, 0, 1], [1, 1, 0, 1], [0, 1, 0, 0, 1, 1, 1, 1, 1, 0, 1], [0, 1, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 0, 0], [1], [1, 0, 0, 0, 0]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*2^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(438, f)
def f():
    K=GF(3^2,'a');E=[[0], [1], [2], [0, 1], [1, 1], [0, 2], [0, 0], [0, 1], [2, 2], [1, 1], [1, 0], [2, 2], [0, 0], [0, 0], [0, 0], [1, 0], [2, 1], [0, 2], [2, 0], [1, 2], [2], [2, 0], [2], [1]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*3^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(439, f)
def f():
    K=GF(3^2,'a',impl='pari_ffelt');E=[[0], [1], [2], [0, 1], [1, 1], [0, 2], [0, 0], [0, 1], [2, 2], [1, 1], [0, 0], [2, 2], [1, 2], [2, 1], [1, 1], [2, 1], [0, 2], [1, 1], [1], [0, 1], [1, 1], [0, 0], [0, 1], [1]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*3^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(440, f)
def f():
    K=GF(3^11,'a',impl='pari_ffelt');E=[[0], [1], [2], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [2, 1, 0, 0, 2, 0, 0, 0, 1, 1, 1], [2, 1, 2, 0, 2, 1, 1, 0, 2, 1, 1], [2, 2, 2, 0, 0, 2, 0, 0, 1, 1, 0], [2, 0, 0, 0, 0, 1, 1, 1, 2, 1, 2], [1, 1, 0, 0, 0, 2, 1, 2, 0, 0, 2], [1, 1, 2, 0, 0, 2, 1, 0, 2, 1, 0], [1, 0, 1, 1, 1, 1, 1, 1, 2, 2, 0], [2, 0, 1, 2, 2, 0, 1, 2, 0, 0, 0], [0, 2, 0, 1, 1], [0], [1, 2, 0, 1, 1, 0, 0, 1, 0, 1, 1], [1, 2, 0, 1], [1, 0, 2, 2, 1, 0, 0, 1, 1], [2, 0, 0, 0, 0, 1, 2, 2, 0, 2]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*3^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(441, f)
def f():
    K=GF(5^7,'a',impl='pari_ffelt');E=[[0], [1], [4], [0, 1], [1, 1], [0, 2], [0, 0, 1], [0, 0, 0, 0, 0, 0, 1], [4, 4, 4, 4, 4, 4, 4], [1, 0, 0, 0, 0, 0, 1], [3, 2, 2, 4, 2, 0, 0], [2, 3, 3, 0, 1, 0, 1], [4, 0, 3, 1, 2, 4, 1], [2, 4, 2, 1, 2, 3, 3], [0, 0, 1, 2, 1, 0, 2], [1, 0, 3, 3, 3, 2, 1], [0, 3, 4, 3, 0, 3, 3], [3, 3, 3, 1, 2, 0, 2], [4, 1, 1], [4, 3], [2, 4, 3, 2, 3, 3, 2], [1, 4, 1, 4, 1, 1], [0, 2, 0, 1, 1], [1, 3, 0]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*5^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(442, f)
def f():
    K=GF(2^2,'a',impl='pari_ffelt');E=[[0], [1], [1], [0, 1], [1, 1], [0, 0], [0, 0], [0, 1], [1, 1], [1, 1], [1, 1], [1, 0], [1, 1], [0, 0], [0, 0], [0, 0], [1, 0], [0, 1], [1, 0], [1], [0, 1], [0], [0], [0, 1]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*2^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(443, f)
def f():
    K=GF(2^16,'a',impl='pari_ffelt');E=[[0], [1], [1], [0, 1], [1, 1], [0, 0], [0, 0, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], [0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 0, 0], [0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1], [1, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 0], [1, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0], [0, 0, 1, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0], [0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1], [0, 1, 1, 0, 1, 1, 1, 0], [1, 0, 1, 0], [1, 1, 0, 1, 1, 0, 0, 1, 1, 1], [0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1], [0, 0], [1, 0, 1, 0, 0]]
    return sorted(range(len(E)),key=None) and [int(sum(int(c)*2^int(i) for i,c in enumerate(e.polynomial().list()))) for e in sorted(K(e) for e in E)]
T(444, f)
T(445, lambda: ([Partitions(10^7,length=k).cardinality() for k in (0,1,2)]))
T(446, lambda: ([Partitions(10^7,max_part=k).cardinality() for k in (1,2)]))
T(447, lambda: (Partitions(10^5,length=4).cardinality()))
T(448, lambda: (Partitions(10^4,max_part=100).cardinality()%10007))
T(449, lambda: ([Partitions(10^7,length=10^7-k).cardinality() for k in (0,1,5)]))
T(450, lambda: ([Partitions(10^7,min_part=10^7-3).cardinality(), Partitions(10^7,min_part=4*10^6).cardinality()]))
T(451, lambda: (Partitions(1000,min_length=2,max_length=3,min_part=5,max_part=700).cardinality()))
T(452, lambda: ([[Partitions(30,length=k,max_part=m).cardinality() for k in (3,4,8,20)] for m in (4,7,12,28)]))
T(453, lambda: ([[Partitions(40,min_part=a).cardinality() for a in (2,3,5,9)],[Partitions(40,max_length=k).cardinality() for k in (4,15,20,21,39)]]))
T(454, lambda: ([stirling_number2(n,k)%(10^9+7) for n,k in ((10000,9935),(10000,9936),(10000,9900),(1000,900),(1000,500),(10000,10),(50000,49990))]))
T(455, lambda: (sum(stirling_number2(300,k) for k in range(301))==bell_number(300)))
T(456, lambda: ([stirling_number2(100,k)%(10^9+7) for k in range(0,101,7)]))
K=GF(9,'a'); a=K.gen()
def r(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
def cmp4(u,v):
    return [r(lambda: u<v), r(lambda: u<=v), r(lambda: u>v), r(lambda: u>=v)]
T(457, lambda: ([cmp4(GF(3)(i),t) for i in range(3) for t in K]))
T(458, lambda: ([cmp4(t,GF(3)(i)) for i in range(3) for t in K]))
T(459, lambda: (cmp4(GF(5)(1),a)))
T(460, lambda: (cmp4(a,GF(5)(1))))
T(461, lambda: (cmp4(GF(2)(1),GF(4,'b').gen())))
T(462, lambda: (sorted([a,GF(3)(2),GF(3)(1),a+1])))
T(463, lambda: (cmp4(GF(3)(1),GF(3^11,'c').gen())))
T(464, lambda: (cmp4(vector(GF(3),[1,2]),vector(K,[1,a]))))
T(465, lambda: (cmp4(vector(K,[1,a]),vector(GF(3),[1,2]))))
T(466, lambda: (cmp4(vector(GF(3),[1,2]),vector(K,[1,2]))))
T(467, lambda: (cmp4(vector(GF(5),[1,2]),vector(ZZ,[1,3]))))
T(468, lambda: (cmp4(vector(ZZ,[1,3]),vector(GF(5),[1,2]))))
T(469, lambda: (cmp4(vector(ZZ,[1,7]),vector(GF(5),[1,2]))))
T(470, lambda: (cmp4(vector(QQ,[1,7]),vector(GF(5),[1,2]))))
T(471, lambda: (cmp4(vector(GF(5),[1,2]),vector(GF(7),[1,3]))))
T(472, lambda: (cmp4(vector(GF(3),[1,2]),vector(K,[1,2,0]))))
T(473, lambda: (cmp4(vector(GF(2),[1,0]),vector(ZZ,[0,1]))))
T(474, lambda: (cmp4(vector(GF(2),[1,0]),vector(GF(4,'b'),[0,1]))))
T(475, lambda: (cmp4(vector(Zmod(6),[1,5]),vector(GF(3),[2,1]))))
T(476, lambda: (sorted([vector(K,[a,1]),vector(GF(3),[1,2]),vector(ZZ,[1,1])])))
T(477, lambda: ([r(lambda: Permutation(s)) for s in ('(+1,2)','(1_0,2)','(001,2)','(+0,1)','(+-1,2)','(1__0,2)','(_1,2)','(1_,2)','(+ 1,2)','(-1,2)','(1 2)','(0x1,2)')]))
T(478, lambda: ([r(lambda: codes.LinearRankMetricCode(matrix(GF(8,'a'),[[1]]),R)) for R in (QQ,ZZ,GF(2))]))
T(479, lambda: ([Partitions(1000,min_part=m).cardinality() for m in (5,6,30)]))
T(480, lambda: ([stirling_number1(20000,k)%(10^9+7) for k in (1,2)]))
T(481, lambda: ([stirling_number1(3000,40)%(10^9+7), stirling_number2(3000,2500)%(10^9+7)]))
T(482, lambda: (bell_number(200)))
T(483, lambda: (Partitions(2,max_length=1)))
T(484, lambda: (Partitions(1,min_length=1)))
T(485, lambda: (Partitions(1,length=1,max_part=4)))
T(486, lambda: (Partitions(1,max_length=4)))
T(487, lambda: (Partitions(2,max_part=4,min_part=2)))
T(488, lambda: (Partitions(2,min_length=2,max_length=4)))
T(489, lambda: (Partitions(4,max_length=4,max_part=9)))
T(490, lambda: (Partitions(5,min_length=0,max_length=9)))
T(491, lambda: (Partitions(5,min_length=1,max_length=1)))
T(492, lambda: (Partitions(5,min_length=5)))
T(493, lambda: (Partitions(5,length=5,max_part=1)))
T(494, lambda: (Partitions(5,min_part=5)))
T(495, lambda: (Partitions(5,max_part=1)))
T(496, lambda: (Partitions(4,length=3,max_part=9)))
T(497, lambda: (Partitions(4,min_length=1,max_part=2)))
