"""Exact covers as Sage has them: dlx_solver, DLXCPP, DLXMatrix, AllExactCovers and OneExactCover, on sagebrush.exact_cover.

Written from Sage's reference manual (Dancing Links internal pyx code; Dancing links C++ wrapper; Exact cover problem via dancing
links).  Two things differ on purpose: a row that has a column twice is refused (Sage gives a solution twice then), and the solutions
are always found one after the other, whatever ncpus is.

EXAMPLES::

    sage: from sage.combinat.matrices.dancing_links import dlx_solver
    sage: # the ways to lay dominoes on two rows of three squares, 0, 1, 2 and 3, 4, 5
    sage: d = dlx_solver([[0,1], [1,2], [3,4], [4,5], [0,3], [1,4], [2,5]]); d
    Dancing links solver for 6 columns and 7 rows
    sage: list(d.solutions_iterator())
    [[0, 6, 2], [4, 1, 3], [4, 5, 6]]
"""

import operator as _operator


def _sa():
    import sage_all
    return sage_all


def _covers(rows, columns=None):
    """The solutions, each in the order of the search; none for a matrix without columns, as in Sage."""
    from sagebrush.exact_cover import _Problem
    p = _Problem(rows, columns)
    return p.solutions(False) if p.primary else iter(())


class dancing_linksWrapper:
    """Rows, given as lists of columns 0, 1, 2, ..., of which some are to cover every column exactly once.

    EXAMPLES::

        sage: from sage.combinat.matrices.dancing_links import dlx_solver
        sage: x = dlx_solver([[0,1], [2,3], [0,2], [1,3]])
        sage: while x.search():
        ....:     print(x.get_solution())
        [0, 1]
        [2, 3]
        sage: dlx_solver([[0, 0], [1]])
        Traceback (most recent call last):
        ...
        ValueError: option 0 has the item 0 twice
    """

    def __init__(self, rows):
        from sagebrush.exact_cover import _Problem
        self._rows = [[_operator.index(i) for i in row] for row in rows]
        self._ncols = _Problem(self._rows).primary  # (which checks the rows too)
        self.reinitialize()

    def __repr__(self):
        return "Dancing links solver for %s columns and %s rows" % (self._ncols, len(self._rows))

    def __reduce__(self):
        return dlx_solver, (self._rows,)

    def ncols(self):
        """The number of columns: one more than the largest in a row.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: x = dlx_solver([[0,2], [4], [1,3,4], [1,3]]); x.ncols(), x.nrows()
            (5, 4)
        """
        return self._ncols

    def nrows(self):
        """The number of rows.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver([[0], [1], []]).nrows()
            3
        """
        return len(self._rows)

    def rows(self):
        """The rows, as lists of columns.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver([[1], [0,3], [2,1]]).rows()
            [[1], [0, 3], [2, 1]]
        """
        return [list(row) for row in self._rows]

    def reinitialize(self):
        """Let search() begin again with the first solution.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: x = dlx_solver([[0], [0]]); x.search(), x.search(), x.search()
            (1, 1, 0)
            sage: x.reinitialize(); x.search(), x.get_solution()
            (1, [0])
        """
        self._found, self._solution = None, []

    def search(self):
        """Go to the next solution: 1 if there is one, which get_solution()
        gives then, and 0 otherwise.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: x = dlx_solver([[0, 1], [1]]); x.search(), x.get_solution(), x.search()
            (1, [0], 0)
        """
        if self._found is None:
            self._found = self.solutions_iterator()
        got = next(self._found, None)
        if got is None:
            return 0
        self._solution = got
        return 1

    def get_solution(self):
        """The numbers of the rows of the solution that search() found last.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: x = dlx_solver([[0,1], [2,3], [0,2], [1,3]]); x.search(); x.get_solution()
            1
            [0, 1]
        """
        return list(self._solution)

    def solutions_iterator(self):
        """An iterator over all solutions, which leaves search() alone.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: list(dlx_solver([[0,1], [2,3], [0,2], [1,3]]).solutions_iterator())
            [[0, 1], [2, 3]]
        """
        return _covers(self._rows, self._ncols)

    def _split_column(self, column):
        if column is None:
            return None
        column = _operator.index(column)
        if not 0 <= column < self._ncols:
            raise ValueError("column(=%s) must be in range(ncols) where ncols=%s" % (column, self._ncols))
        return column

    def all_solutions(self, ncpus=None, column=None):
        """The list of all solutions. (They are found one after the other
        whatever ncpus and column say.)

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver([[0,1], [1,2], [3,4], [4,5], [0,3], [1,4], [2,5]]).all_solutions()
            [[0, 6, 2], [4, 1, 3], [4, 5, 6]]
        """
        self._split_column(column)
        return list(self.solutions_iterator())

    def number_of_solutions(self, ncpus=None, column=None):
        """The number of solutions, counted without listing them.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver(map(list, Subsets(range(5)))).number_of_solutions()
            52
            sage: dlx_solver([[i] for i in range(100) for j in range(2)]).number_of_solutions() == 2^100
            True
        """
        from sagebrush.exact_cover import _Problem
        self._split_column(column)
        return _sa().Integer(_Problem(self._rows, self._ncols).count() if self._ncols else 0)

    def one_solution(self, ncpus=None, column=None):
        """The first solution, or None.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver([[0,1], [1,2], [0,2]]).one_solution() is None
            True
        """
        self._split_column(column)
        return next(self.solutions_iterator(), None)

    def one_solution_using_milp_solver(self, solver=None, integrality_tolerance=1e-3):
        """A solution, or None. (There is one search, which is exact: no
        other solver is asked.)

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: sorted(dlx_solver([[0,1], [2,3], [0,2], [1,3]]).one_solution_using_milp_solver())
            [0, 1]
        """
        return self.one_solution()

    def one_solution_using_sat_solver(self, solver=None):
        """A solution, or None. (There is one search: no other solver is
        asked.)

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: sorted(dlx_solver([[0,1], [2,3], [0,2], [1,3]]).one_solution_using_sat_solver())
            [0, 1]
        """
        return self.one_solution()

    def restrict(self, indices):
        """The solver for the solutions that have all these rows: each of
        them gets a new column of its own.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: d = dlx_solver([[0,1], [1,2], [3,4], [4,5], [0,3], [1,4], [2,5]])
            sage: r = d.restrict([1]); r; r.rows()[1]; r.all_solutions()
            Dancing links solver for 7 columns and 7 rows
            [1, 2, 6]
            [[1, 4, 3]]
            sage: d.restrict([0, 1]).all_solutions()
            []
        """
        rows = self.rows()
        for k, i in enumerate(indices):
            i = _operator.index(i)
            if not 0 <= i < len(rows):
                raise ValueError("there is no row %s: the rows are 0, ..., %s" % (i, len(rows) - 1) if rows else "there are no rows")
            rows[i].append(self._ncols + k)
        return dancing_linksWrapper(rows)

    def split(self, column):
        """{i: the solver for the solutions with row i}, for the rows i that
        have the column.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: D = dlx_solver([[0,1], [1,2], [3,4], [4,5], [0,3], [1,4], [2,5]]).split(0)
            sage: {i: d.all_solutions() for i, d in D.items()}
            {0: [[0, 6, 2]], 4: [[4, 1, 3], [4, 5, 6]]}
        """
        column = self._split_column(_operator.index(column))
        return {i: self.restrict([i]) for i, row in enumerate(self._rows) if column in row}

    def to_milp(self, solver=None):
        """(program, x): the integer program with a binary variable x[i] for
        every row and an equation for every column.

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: p, x = dlx_solver([[0,1], [2,3], [0,2], [1,3]]).to_milp(); p; x
            Boolean Program (no objective, 4 variables, 4 constraints)
            MIPVariable with 4 binary components
            sage: p.solve(); [i for i in range(4) if p.get_values(x[i]) > 1/2] in ([0, 1], [2, 3])
            0.0
            True
        """
        p = _sa().MixedIntegerLinearProgram(solver=solver)
        x = p.new_variable(binary=True)
        holders = [[] for _ in range(self._ncols)]
        for i, row in enumerate(self._rows):
            x[i]
            for j in row:
                holders[j].append(i)
        for j, holder in enumerate(holders):
            p.add_constraint(p.sum(x[i] for i in holder), min=1, max=1, name="one 1 in %s-th column" % j)
        return p, x

    def to_sat_solver(self, solver=None):
        """Not available: Sagebrush has no SAT solver. (Ask one_solution().)

        EXAMPLES::

            sage: from sage.combinat.matrices.dancing_links import dlx_solver
            sage: dlx_solver([[0]]).to_sat_solver()  # sagebrush only
            Traceback (most recent call last):
            ...
            NotImplementedError: sagebrush has no SAT solver; one_solution() and solutions_iterator() give the solutions
        """
        raise NotImplementedError("sagebrush has no SAT solver; one_solution() and solutions_iterator() give the solutions")


def dlx_solver(rows):
    """The solver of the exact cover problem with these rows, each a list of columns 0, 1, 2, ...

    EXAMPLES::

        sage: from sage.combinat.matrices.dancing_links import dlx_solver
        sage: dlx_solver([[0,1], [2,3], [0,2], [1,3]]).number_of_solutions()
        2
    """
    return dancing_linksWrapper(rows)


def DLXCPP(rows):
    """An iterator over the exact covers: lists of row numbers. A row is the list of its columns 0, 1, 2, ...

    EXAMPLES::

        sage: list(DLXCPP([[0,1], [2,3], [0,2], [1,3]]))
        [[0, 1], [2, 3]]
    """
    return _covers(rows)


def AllExactCovers(M):
    """An iterator over the ways to choose rows of the matrix M that have in every column exactly one entry that isn't 0.

    EXAMPLES::

        sage: list(AllExactCovers(matrix([[1,1,0,0], [0,0,5,1], [1,0,1,0], [0,2,0,1]])))
        [[(1, 1, 0, 0), (0, 0, 5, 1)], [(1, 0, 1, 0), (0, 2, 0, 1)]]
        sage: list(AllExactCovers(matrix([[1,1,0], [0,1,1]])))
        []
    """
    rows = M.rows()
    for cover in _covers([[j for j, x in enumerate(row) if x != 0] for row in rows], M.ncols()):
        yield [rows[i] for i in cover]


def OneExactCover(M):
    """The first of AllExactCovers(M), or None.

    EXAMPLES::

        sage: OneExactCover(matrix([[1,1,0,0], [0,0,5,1], [1,0,1,0], [0,2,0,1]]))
        [(1, 1, 0, 0), (0, 0, 5, 1)]
        sage: print(OneExactCover(matrix([[1,1,0], [0,1,1]])))
        None
    """
    return next(AllExactCovers(M), None)


class DLXMatrix:
    """An iterator over the exact covers with rows given as [number, columns], where rows and columns count from 1. The rows of
    initialsolution are in every cover, and come first.

    EXAMPLES::

        sage: ones = [[10, [1,2]], [20, [3,4]], [30, [1,3]], [40, [2,4]], [50, [1]]]
        sage: list(DLXMatrix(ones, [20]))
        [[20, 10]]
        sage: D = DLXMatrix(ones); next(D) == D.next()
        False
    """

    def __init__(self, ones, initialsolution=None):
        names, rows = [], []
        for name, columns in ones:
            names.append(name)
            rows.append([_operator.index(j) - 1 for j in columns])
        first = list(initialsolution or ())
        if len(set(names)) != len(names):
            raise ValueError("two rows have the same number")
        if any(j < 0 for row in rows for j in row):
            raise ValueError("the columns count from 1")
        place = {name: i for i, name in enumerate(names)}
        missing = [name for name in first if name not in place]
        if missing:
            raise ValueError("there is no row %s for the initial solution" % (missing[0],))
        columns = max((j for row in rows for j in row), default=-1) + 1
        done = [j for name in first for j in rows[place[name]]]
        covered = set(done)
        self._found = iter(())
        if len(covered) < len(done) or not columns:
            return  # (two of the first rows meet: no cover has both)
        # what is left: the open columns, renumbered, and the rows that meet none of the first ones
        new = {j: k for k, j in enumerate(j for j in range(columns) if j not in covered)}
        left = [i for i, row in enumerate(rows) if not covered.intersection(row) and names[i] not in first]
        if not new:
            self._found = iter([first])
            return
        covers = _covers([[new[j] for j in rows[i]] for i in left], len(new))
        self._found = (first + [names[left[i]] for i in cover] for cover in covers)

    def __iter__(self):
        return self

    def __next__(self):
        return next(self._found)

    next = __next__
