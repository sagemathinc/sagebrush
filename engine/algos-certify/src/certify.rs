//! Exact certificates for linear programs, and exact simplex steps (engine/algo-certify-certify), for lib/_packs/certify_certify.py.

use algohost::*;
use nu_lp_certify::*;

/// The library's errors. `TooLarge` is the budget of the call (its fourth number): the Python file calls again with more.
fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge(_) => own(0),
        Error::BadStatus(w) if w.contains("infinite") => own(2),
        Error::BadStatus(_) => own(1),
        Error::Duplicate { .. } => own(3),
        Error::NotANumber(_) | Error::BadRational(_) => own(4),
        Error::Internal(_) => own(5),
        Error::Shape(_) | Error::Index { .. } => HOST,
    }
}

/// Asks the host every so many numbers, in the loops that only copy.
fn polled(count: &mut usize, work: usize) -> Result<(), i32> {
    *count += work + 1;
    if *count < 1 << 16 {
        return Ok(());
    }
    *count = 0;
    if stop() { Err(STOPPED) } else { Ok(()) }
}

/// The numbers of a call: 32-bit limbs, lowest first, and for each number twice their count, plus 1 if it is negative.
struct Reader {
    limbs: Vec<u32>,
    sizes: Vec<u32>,
    at: usize,
    next: usize,
    count: usize,
}

impl Reader {
    fn int(&mut self) -> Result<BigInt, i32> {
        let &s = self.sizes.get(self.next).ok_or(HOST)?;
        let v = self.limbs.get(self.at..self.at + (s / 2) as usize).ok_or(HOST)?;
        self.next += 1;
        self.at += v.len();
        polled(&mut self.count, v.len())?;
        Ok(if let [x] = v {
            if s & 1 == 1 { -BigInt::from(*x) } else { BigInt::from(*x) }
        } else {
            let words: Vec<u64> = v.chunks(2).map(|c| c[0] as u64 | (c.get(1).copied().unwrap_or(0) as u64) << 32).collect();
            from_limbs(s & 1 == 1, &words)
        })
    }
    /// A numerator and a denominator; the denominator 0 is a missing bound.
    fn bounds(&mut self, n: usize) -> Result<Vec<Option<Q>>, i32> {
        (0..n)
            .map(|_| {
                let (a, b) = (self.int()?, self.int()?);
                Ok((b.bits() != 0).then(|| Q::new_raw(a, b)))
            })
            .collect()
    }
    fn rationals(&mut self, n: usize) -> Result<Vec<Q>, i32> {
        (0..n).map(|_| Ok(Q::new_raw(self.int()?, self.int()?))).collect()
    }
}

/// The answer: numbers as they came in, statuses, and `info`.
#[derive(Default)]
struct Writer {
    limbs: Vec<u32>,
    sizes: Vec<u32>,
    statuses: Vec<u8>,
    info: Vec<f64>,
    count: usize,
}

impl Writer {
    fn int(&mut self, x: &BigInt) -> Result<(), i32> {
        let (sign, words) = x.to_u64_digits();
        let before = self.limbs.len();
        for w in words {
            self.limbs.extend([w as u32, (w >> 32) as u32]);
        }
        while self.limbs.len() > before && self.limbs.last() == Some(&0) {
            self.limbs.pop();
        }
        let n = self.limbs.len() - before;
        self.sizes.push(2 * n as u32 + (sign == Sign::Minus) as u32);
        polled(&mut self.count, n)
    }
    fn q(&mut self, q: &Q) -> Result<(), i32> {
        self.int(q.numer())?;
        self.int(q.denom())
    }
    fn qs(&mut self, v: &[Q]) -> Result<(), i32> {
        v.iter().try_for_each(|q| self.q(q))
    }
    /// The common denominator, then the numerators.
    fn vector(&mut self, v: Vector) -> Result<(), i32> {
        self.int(v.denominator())?;
        v.numerators().iter().try_for_each(|n| self.int(n))
    }
    fn var(&mut self, v: Var) {
        let (row, i) = match v {
            Var::Col(j) => (0.0, j),
            Var::Row(i) => (1.0, i),
        };
        self.info.extend([row, i as f64]);
    }
    fn primal(&mut self, v: &PrimalViolation) -> Result<(), i32> {
        self.var(v.var);
        self.info.push((v.side == Side::Upper) as u32 as f64);
        self.q(&v.amount)
    }
    fn dual(&mut self, v: &DualViolation) -> Result<(), i32> {
        self.var(v.var);
        self.q(&v.multiplier)
    }
    fn basis(&mut self, cols: &[Status], rows: &[Status]) {
        self.statuses.extend(cols.iter().chain(rows).map(|s| match s {
            Status::Basic => 0,
            Status::AtLower => 1,
            Status::AtUpper => 2,
            Status::Zero => 3,
        }));
    }
}

/// One question about the linear program min c'x, rl <= A x <= ru, xl <= x <= xu, answered in exact arithmetic.
///
/// Arrays: the limbs (uint32) and the sizes (uint32) of the numbers, two for each rational (c, the entries of A, rl, ru,
/// xl, xu, then the vectors of the question); the entries' rows and columns (uint32); the statuses of the columns and the
/// rows (uint8: 0 basic, 1 at the lower bound, 2 at the upper, 3 free at 0) or None; the float y of question 6 or None.
/// Numbers: the question (0 is a basis optimal, 1 its solution, 2 do x and y prove each other, 3 does y prove that there is
/// no point, 4 do x and d prove that there is no bound, 5 the bound of y, 6 the same in floats, 7 simplex steps from a basis),
/// columns, rows, the budget in bits, the most steps (negative: none), the degenerate steps before Bland's rule.
/// Results: limbs, sizes, statuses, and float64 numbers that begin with the verdict's.
pub const CERTIFY: Kernel = Kernel {
    name: "certify",
    what: "Exact linear programming",
    // With B the budget (Limits::max_bits) in bytes, no computed structure is larger than B.  Most stand at once in a solve
    // of `repair`: the matrix and its transpose 2, their factorisation, in vectors that grew by doubling, 2, its dense block 1, the
    // point 2, the direction 2, the right-hand side as it is, scaled and in integers 4, the digits 1, a reconstruction with a
    // denominator for each component 3, powers, products and fractions under way 8: 25.  (A new factorisation beside the
    // old one: 16; the answer beside its limbs: 8.)  A dashu integer may have an eighth to spare: 32 with some room.
    // Beside these an entry has three copies as a rational (32 bytes and two blocks of 24), a float interval, and in two
    // factorisations a residue, a place in a column's list and in both matrices: 600.  A row or column has its bounds and
    // cost three times, 12 vectors of rationals, statuses, lists and queues: 2000.  The caller's numbers: their
    // limbs five times.  (Measured: 5 to 8 B, 450 for a row.)
    need: |x, len| {
        let (&[_, n, m, bits, ..], &[limbs, sizes, entries, ..]) = (x, len) else { return Need::default() };
        let budget = bits / 8.0;
        Need {
            work: 32.0 * budget + 600.0 * entries + 2000.0 * (n + m + 1.0) + 20.0 * limbs + 60.0 * sizes,
            largest: 3.0 * budget + 80.0 * entries + 150.0 * (n + m + 1.0) + 8.0 * limbs,
            results: 6.0 * budget + 40.0 * (n + m + 8.0),
        }
    },
    run: |call| {
        let [question, n, m, bits, steps, bland] = call.numbers()?;
        let (n, m) = (n as usize, m as usize);
        let mut r = Reader { limbs: call.u32s(0)?, sizes: call.u32s(1)?, at: 0, next: 0, count: 0 };
        let (rows, cols) = (call.u32s(2)?, call.u32s(3)?);
        if rows.len() != cols.len() {
            return Err(HOST);
        }
        let mut statuses = call.u8s_or_none(4)?.unwrap_or_default().into_iter().map(|s| match s {
            0 => Status::Basic,
            1 => Status::AtLower,
            2 => Status::AtUpper,
            _ => Status::Zero,
        });
        let cs: Vec<Status> = statuses.by_ref().take(n).collect();
        let rs: Vec<Status> = statuses.collect();
        let floats = call.f64s_or_none(5)?.unwrap_or_default();
        let ctl = Ctl { limits: Limits { max_bits: bits as u64 }, cancel: &stop };
        let c = r.rationals(n)?;
        let entries = rows.iter().zip(&cols).map(|(&i, &j)| Ok((i as usize, j as usize, Q::new_raw(r.int()?, r.int()?)))).collect::<Result<_, i32>>()?;
        drop((rows, cols));
        let (rl, ru, xl, xu) = (r.bounds(m)?, r.bounds(m)?, r.bounds(n)?, r.bounds(n)?);
        let (first, second) = match question as u32 {
            2 => (r.rationals(n)?, r.rationals(m)?),
            4 => (r.rationals(n)?, r.rationals(n)?),
            3 | 5 => (r.rationals(m)?, vec![]),
            _ => (vec![], vec![]),
        };
        if r.next != r.sizes.len() || r.at != r.limbs.len() {
            return Err(HOST);
        }
        drop(r);
        let lp = Lp::new(c, entries, rl, ru, xl, xu, &ctl).map_err(code)?;
        let mut w = Writer::default();
        match question as u32 {
            0 => match check_basis(&lp, &cs, &rs, &ctl).map_err(code)? {
                BasisVerdict::ProvedOptimal { objective, x, y } => {
                    w.info.push(0.0);
                    w.q(&objective)?;
                    w.vector(x)?;
                    w.vector(y)?;
                }
                BasisVerdict::NotPrimalFeasible { primal, dual } => {
                    w.info.push(1.0);
                    w.primal(&primal)?;
                    if let Some(d) = dual {
                        w.dual(&d)?;
                    }
                }
                BasisVerdict::NotDualFeasible(d) => {
                    w.info.push(2.0);
                    w.dual(&d)?;
                }
                BasisVerdict::Singular { null } => {
                    w.info.push(3.0);
                    w.qs(&null)?;
                }
            },
            1 => match basic_solution(&lp, &cs, &rs, &ctl).map_err(code)? {
                BasicSolution::Regular { x, y } => {
                    w.info.push(0.0);
                    w.vector(x)?;
                    w.vector(y)?;
                }
                BasicSolution::Singular { null } => {
                    w.info.push(3.0);
                    w.qs(&null)?;
                }
            },
            2 => match check_pair(&lp, &first, &second, &ctl).map_err(code)? {
                PairVerdict::ProvedOptimal { objective } => {
                    w.info.push(0.0);
                    w.q(&objective)?;
                }
                PairVerdict::NotPrimalFeasible(v) => {
                    w.info.push(1.0);
                    w.primal(&v)?;
                }
                PairVerdict::InfiniteSide(d) => {
                    w.info.push(2.0);
                    w.dual(&d)?;
                }
                PairVerdict::Gap { primal, dual } => {
                    w.info.push(3.0);
                    w.q(&primal)?;
                    w.q(&dual)?;
                }
            },
            3 => match check_farkas(&lp, &first, &ctl).map_err(code)? {
                FarkasVerdict::ProvedInfeasible { value } => {
                    w.info.push(0.0);
                    w.q(&value)?;
                }
                FarkasVerdict::NotPositive { value } => {
                    w.info.push(1.0);
                    w.q(&value)?;
                }
                FarkasVerdict::InfiniteSide(d) => {
                    w.info.push(2.0);
                    w.dual(&d)?;
                }
            },
            4 => match check_ray(&lp, &first, &second, &ctl).map_err(code)? {
                RayVerdict::ProvedUnbounded { slope } => {
                    w.info.push(0.0);
                    w.q(&slope)?;
                }
                RayVerdict::NotPrimalFeasible(v) => {
                    w.info.push(1.0);
                    w.primal(&v)?;
                }
                RayVerdict::NotRecession { var, value } => {
                    w.info.push(2.0);
                    w.var(var);
                    w.q(&value)?;
                }
                RayVerdict::NotDescending { slope } => {
                    w.info.push(3.0);
                    w.q(&slope)?;
                }
            },
            5 => match exact_bound(&lp, &first, &ctl).map_err(code)? {
                BoundVerdict::Bound(q) => {
                    w.info.push(0.0);
                    w.q(&q)?;
                }
                BoundVerdict::InfiniteSide(d) => {
                    w.info.push(2.0);
                    w.dual(&d)?;
                }
            },
            6 => {
                let data = FloatLp::new(&lp, &ctl).map_err(code)?;
                let b = safe_bound(&lp, &data, &floats, &ctl).map_err(code)?;
                let (column, upper) = b.missing.map_or((-1.0, 0.0), |(j, s)| (j as f64, (s == Side::Upper) as u32 as f64));
                w.info.extend([0.0, b.lower, column, upper, b.projected as f64, b.exact_columns as f64]);
            }
            7 => {
                let options = RepairOptions { max_pivots: if steps < 0.0 { usize::MAX } else { steps as usize }, bland_after: bland as usize };
                let got = repair(&lp, &cs, &rs, options, &ctl).map_err(code)?;
                let counts = [got.pivots as f64, got.degenerate as f64];
                match got.outcome {
                    Outcome::Optimal { cols, rows, objective, x, y } => {
                        w.info.push(0.0);
                        w.basis(&cols, &rows);
                        w.q(&objective)?;
                        w.vector(x)?;
                        w.vector(y)?;
                    }
                    Outcome::Infeasible { y } => {
                        w.info.push(1.0);
                        w.qs(&y)?;
                    }
                    Outcome::Unbounded { x, ray } => {
                        w.info.push(2.0);
                        w.qs(&x)?;
                        w.qs(&ray)?;
                    }
                    Outcome::CrossedBounds { var } => {
                        w.info.push(3.0);
                        w.var(var);
                    }
                    Outcome::PivotLimit { cols, rows } => {
                        w.info.push(4.0);
                        w.basis(&cols, &rows);
                    }
                }
                w.info.extend(counts);
            }
            _ => return Err(HOST),
        }
        let (a, b, c) = (w.limbs.len(), w.sizes.len(), w.statuses.len());
        call.give(Array::U32(w.limbs), &[a])?;
        call.give(Array::U32(w.sizes), &[b])?;
        call.give(Array::U8(w.statuses), &[c])?;
        call.give_f64s(w.info)
    },
};
