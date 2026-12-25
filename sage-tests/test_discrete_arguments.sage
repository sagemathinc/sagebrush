# Arguments that are no integers (rationals, reals, residues, NumPy arrays), named groups and codes over quotient rings, and
# large counts of partitions and set partitions: every row is the output of Sage 10.9 (an exception by its type).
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
T(341, lambda: (vector(GF(2),[1,0])==vector(ZZ,[1,0])))
T(348, lambda: (sorted([vector(QQ,[1,0]),vector(QQ,[0,1])])))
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
    K=GF(9,'a',impl='pari_ffelt')
    return [K.gen()^2, K.gen().minpoly(), K.multiplicative_generator()]
T(409, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return matrix(K,[[1]])*matrix(GF(9,'a'),[[1]])
T(411, f)
def f():
    K=GF(9,'a',impl='pari_ffelt')
    return K.gen()
T(414, f)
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
def r(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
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
