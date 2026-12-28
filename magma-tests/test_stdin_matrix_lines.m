// Rewritten from public sources: Magma 2.18's printed answers.
// SwapRows, SwapColumns, AddRow, AddColumn, MultiplyRow, MultiplyColumn, RemoveRow, RemoveColumn: as functions and with ~.
A := Matrix(3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
SwapRows(A, 1, 3); SwapRows(A, 2, 2); SwapColumns(A, 1, 3);
AddRow(A, 10, 1, 2); AddRow(A, 10, 2, 2); AddColumn(A, -1, 3, 1);
MultiplyRow(A, 0, 2); MultiplyColumn(A, 3, 3); RemoveRow(A, 2); RemoveColumn(A, 2); A;
B := A; SwapRows(~B, 1, 3); B; SwapColumns(~B, 1, 2); B; AddRow(~B, 10^6, 1, 2); B; A;
B := A; AddColumn(~B, -2, 1, 3); MultiplyRow(~B, -1, 1); MultiplyColumn(~B, 2, 2); B; RemoveRow(~B, 1); B; RemoveColumn(~B, 3); B; A;
// other rings; the scalar goes into the matrix's ring
F<w> := GF(4); C := Matrix(F, 2, 2, [1, w, 0, w^2]); AddRow(C, w, 1, 2); MultiplyColumn(C, w, 1); SwapColumns(C, 1, 2); RemoveRow(C, 1);
Q := Matrix(Rationals(), 2, 3, [1/2, 1, 3, 0, -1/3, 5]); MultiplyRow(Q, 2/5, 2); AddColumn(Q, 1/2, 1, 3); SwapRows(Q, 1, 2);
G := Matrix(GF(7), 2, 2, [1, 2, 3, 4]); AddRow(G, 1/2, 1, 2); MultiplyRow(G, 10, 1); AddRow(A, 4/2, 1, 2); MultiplyRow(A, 2.0, 1); AddRow(A, Integers(5)!7, 1, 2); MultiplyRow(A, GF(7)!3, 1);
// a function's square result is in the matrix algebra, one changed in place keeps its kind; the products of large entries are exact
R := Matrix(2, 3, [1..6]); Type(RemoveColumn(R, 1)); Type(R); RemoveColumn(~R, 1); Type(R); RemoveColumn(R, 1); Type(RemoveRow(A, 1));
M := Matrix(2, 2, [10^20, 1, 0, 3]); AddRow(M, 10^20 + 1, 1, 2)[2, 1]; MultiplyColumn(M, 10^25, 1)[1, 1]; M := Matrix(1, 1, [5]); SwapRows(M, 1, 1); MultiplyRow(M, 3, 1);
V := Vector([1, 2, 3]); SwapColumns(V, 1, 3); AddColumn(V, 2, 1, 3); MultiplyRow(V, 2, 1); RemoveColumn(V, 2);
// errors: the matrix stays as it was
SwapRows(A, 1, 4);
SwapRows(A, 0, 4);
SwapColumns(A, 4, 1);
AddRow(A, 1, 1, 4);
AddRow(A, 1, -1, 2);
AddColumn(A, 1, 5, 1);
MultiplyRow(A, 2, 4);
MultiplyColumn(A, 2, 0);
RemoveRow(A, 4);
RemoveColumn(A, 0);
AddRow(A, 1/2, 1, 2);
MultiplyRow(A, 1.5, 1);
MultiplyRow(Q, 2.0, 1);
AddRow(G, 1/7, 1, 2);
AddRow(G, w, 1, 2);
AddRow(A, 1/2, 1, 9);
MultiplyRow(A, "a", 1);
SwapRows(A, 1);
SwapRows(A, 1, 2, 3);
SwapRows([1, 2], 1, 2);
AddRow(A, 1, 2);
RemoveRow(A, 1, 2);
B := A; SwapRows(~B, 1, 4);
B := A; AddColumn(~B, 1/3, 1, 2);
B := A; RemoveRow(~B, 7);
SwapRows(~never, 1, 2);
MultiplyColumn(~never, 1, 2);
RemoveRow(~never, 1);
A; Q; G;
