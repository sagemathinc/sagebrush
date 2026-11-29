# Generated from ../test_preparser_lines.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_2j = ComplexNumber(0, '2'); _sage_const_1p5j = ComplexNumber(0, '1.5'); _sage_const_p5j = ComplexNumber(0, '.5'); _sage_const_3pj = ComplexNumber(0, '3.'); _sage_const_2e3j = ComplexNumber(0, '2e3'); _sage_const_1_0j = ComplexNumber(0, '1_0'); _sage_const_0 = Integer(0); _sage_const_1p0000000000000000000000000001j = ComplexNumber(0, '1.0000000000000000000000000001'); _sage_const_40 = Integer(40); _sage_const_100 = Integer(100)# The preparser on single lines: a comment after a declaration, a declaration or a function definition after other
# statements on its line, names of any script, and imaginary literals (Sage's numbers, not Python complex values).

# a comment after a generator declaration
P = PolynomialRing(QQ, names=('t',)); (t,) = P._first_ngens(1)# comment
print(P.variable_name(), t, t**_sage_const_2  + _sage_const_1 )
Q = QQ['u']; (u,) = Q._first_ngens(1)# a comment
print(Q, u**_sage_const_3 )
R = PolynomialRing(GF(_sage_const_5 ), order='lex', names=('a', 'b',)); (a, b,) = R._first_ngens(2)# two generators
print(R, a*b + _sage_const_1 )
S = QQ[['s']]; (s,) = S._first_ngens(1)# power series
print(S, (_sage_const_1  + s)**-_sage_const_1 )
T = ZZ['x0, x1']; (x0, x1,) = T._first_ngens(2)# z; T.<y> = QQ[] stays a comment
print(T, x0 + x1)
U = QQ['v']; (v,) = U._first_ngens(1); W = GF(_sage_const_2 )['w']; (w,) = W._first_ngens(1)# two declarations, then a comment
print(U, W, v + _sage_const_1 , w + _sage_const_1 )
__tmp__=var("r"); g = symbolic_expression(r**_sage_const_2  + _sage_const_1   ).function(r)# a function, then a comment
print(g(_sage_const_3 ))
h = _sage_const_7   # a plain line with a comment
print(h)

# a declaration or a definition after other statements on its line
z = _sage_const_1 ; P2 = QQ['t2']; (t2,) = P2._first_ngens(1)
print(z, P2, t2**_sage_const_2 )
z = _sage_const_2 ; __tmp__=var("t"); f = symbolic_expression(t**_sage_const_2 ).function(t)
print(z, f(_sage_const_3 ), f)
z = _sage_const_3 ; __tmp__=var("p,q"); F = symbolic_expression(p*q + z).function(p,q); G = GF(_sage_const_7 )['c']; (c,) = G._first_ngens(1)
print(F(_sage_const_2 , _sage_const_5 ), G, c**_sage_const_7 )
z = _sage_const_4 ; __tmp__=var("y"); k = symbolic_expression(y + _sage_const_1  ).function(y)# a comment
print(k(z))
print(_sage_const_5 ); P3 = PolynomialRing(QQ, names=('e',)); (e,) = P3._first_ngens(1)# comment
print(P3, e)
m = [_sage_const_1 , _sage_const_2 ]; m2 = (lambda q: q)(_sage_const_3 ); print(m, m2)

# names of any script
P4 = QQ['α']; (α,) = P4._first_ngens(1)
print(P4, α**_sage_const_2 )
Π = QQ['t3']; (t3,) = Π._first_ngens(1)
print(Π, t3**_sage_const_2 )
__tmp__=var("θ"); f2 = symbolic_expression(θ**_sage_const_2 ).function(θ)
print(f2(_sage_const_3 ), f2)
Ω = GF(_sage_const_3 )['β, γ']; (β, γ,) = Ω._first_ngens(2)
print(Ω, β*γ)
__tmp__=var("λ,μ"); φ = symbolic_expression(λ - μ).function(λ,μ)
print(φ(_sage_const_5 , _sage_const_2 ))

# imaginary literals
print(_sage_const_2j , _sage_const_2j , _sage_const_1p5j , _sage_const_p5j , _sage_const_3pj , _sage_const_2e3j , _sage_const_1_0j )
print(_sage_const_2j  == CC(_sage_const_0 , _sage_const_2 ), (_sage_const_2j ).parent(), (_sage_const_2j ).norm(), (_sage_const_2j )**_sage_const_2 , _sage_const_1  + _sage_const_2j , _sage_const_1p5j  + _sage_const_1 /_sage_const_2 )
z = _sage_const_1p0000000000000000000000000001j
print(z, z.parent())
print(ComplexNumber(_sage_const_0 , '1.' + '0'*_sage_const_40 ).parent(), ComplexNumber('1.5', '2').parent())
print(ComplexNumber(_sage_const_1 , _sage_const_2 ), ComplexNumber(_sage_const_0 , '2', min_prec=_sage_const_100 ).parent())
print(2J , type(2J ), 2J , 2J , 1.5J  + _sage_const_1 )