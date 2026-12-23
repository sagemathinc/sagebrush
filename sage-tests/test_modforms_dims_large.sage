# Sage 10.10: dimensions at levels where only the closed formulas are practical.
for N in (5077, 2^14, 3^9, 2^5*3^4*5):
    G = Gamma0(N)
    print(N, [(G.dimension_cusp_forms(k), G.dimension_eis(k), G.dimension_new_cusp_forms(k)) for k in (2, 3, 4, 12, 26, 1000)])
for N in (100003, 19047851, 2^20, 3^12, 2^5*3^4*5^3*7^2*11, 10^9 + 7, 10007*1000003, 10^12 + 39):
    print(N, [(Gamma0(N).dimension_cusp_forms(k), Gamma0(N).dimension_new_cusp_forms(k)) for k in (2, 4, 14)])
print(ModularForms(1000003).dimension(), CuspForms(100003, 4).dimension())
