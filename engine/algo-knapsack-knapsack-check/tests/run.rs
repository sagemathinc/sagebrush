//! Runs the solver and checks its results with the independent methods.
use knapsack::{fptas, solve, Bound, Error, Method, Options, Solution, Status, Used};
use knapsack_check::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    /// Uniform in lo..=hi.
    fn range(&mut self, lo: u64, hi: u64) -> u64 {
        lo + self.next() % (hi - lo + 1)
    }
}

const METHODS: [Method; 4] = [Method::Auto, Method::Core, Method::WeightTable, Method::ProfitTable];

fn bounds(inst: &Instance) -> Vec<Bound> {
    inst.bounds.iter().map(|b| b.map_or(Bound::Unbounded, Bound::Finite)).collect()
}
fn run(inst: &Instance, opt: &Options) -> Result<Solution, Error> {
    solve(&inst.profits, &inst.weights, &bounds(inst), inst.capacity, opt, &mut || false)
}
fn claim(s: &Solution) -> Claim {
    let label = match s.status {
        Status::Optimal => Label::Optimal,
        Status::Approximate => Label::Approximate,
        Status::Limit => Label::Limit,
    };
    Claim { value: s.value, x: s.x.clone(), weight: s.weight, label, upper_bound: s.upper_bound, canonical: s.canonical, method: how(s.method), work: s.work }
}
fn how(u: Used) -> How {
    match u {
        Used::Greedy => How::Greedy,
        Used::Core => How::Core,
        Used::WeightTable => How::WeightTable,
        Used::ProfitTable => How::ProfitTable,
    }
}
fn request(o: &Options, eps: Option<(u64, u64)>) -> Request {
    let method = match o.method {
        Method::Auto => None,
        Method::Core => Some(How::Core),
        Method::WeightTable => Some(How::WeightTable),
        Method::ProfitTable => Some(How::ProfitTable),
    };
    let limited = o.work_limit < u64::MAX || o.memory_limit < Options::default().memory_limit;
    Request { canonical: o.canonical, method, work_limit: o.work_limit, limited, eps, cancelled: false }
}
fn outcome(r: &Result<Solution, Error>) -> Result<Claim, Refusal> {
    match r {
        Ok(s) => Ok(claim(s)),
        Err(Error::Unbounded(j)) => Err(Refusal::Unbounded(*j)),
        Err(Error::Overflow) => Err(Refusal::Overflow),
        Err(Error::Length) => Err(Refusal::Length),
        Err(Error::TooManyItems) => Err(Refusal::TooManyItems),
        Err(Error::Epsilon) => Err(Refusal::Epsilon),
        Err(Error::Cancelled) => Err(Refusal::Cancelled),
        Err(e) => panic!("unexpected {e}"),
    }
}
/// Run and judge.
fn exact(inst: &Instance, o: &Options, truth: Option<&Truth>) -> Result<Solution, Error> {
    let r = run(inst, o);
    judge(inst, &request(o, None), &outcome(&r), truth).unwrap_or_else(|e| panic!("{e}\n{o:?}\n{inst:?}\n{r:?}\n{truth:?}"));
    r
}
fn approx(inst: &Instance, eps: (u64, u64), o: &Options, truth: Option<&Truth>) -> Result<Solution, Error> {
    let r = fptas(&inst.profits, &inst.weights, &bounds(inst), inst.capacity, eps, o, &mut || false);
    judge(inst, &request(o, Some(eps)), &outcome(&r), truth).unwrap_or_else(|e| panic!("{e}\n{eps:?} {o:?}\n{inst:?}\n{r:?}\n{truth:?}"));
    r
}
fn opts(method: Method, canonical: bool) -> Options {
    Options { method, canonical, ..Options::default() }
}
/// All methods, both modes, no limit: optimal, and canonical when asked.
fn full(inst: &Instance, truth: &Truth) {
    for m in METHODS {
        for canonical in [false, true] {
            let s = exact(inst, &opts(m, canonical), Some(truth)).unwrap();
            assert_eq!((s.status, s.canonical), (Status::Optimal, canonical), "{m:?} {inst:?}");
        }
    }
}

/// The classes of Pisinger 2003, section 3, with range r.
fn class(rng: &mut Rng, kind: u64, r: u64) -> (u64, u64) {
    let w = rng.range(1, r);
    match kind {
        0 => (rng.range(1, r), w),
        1 => (rng.range(w.saturating_sub(r / 10).max(1), w + r / 10), w),
        2 => (w + r / 10, w),
        3 => (w, w + r / 10),
        4 => (rng.range(w + r / 10 - r / 500, w + r / 10 + r / 500), w),
        5 => (w, w),
        6 => (3 * w.div_ceil(3), w),
        _ => (rng.range(0, r), rng.range(0, r)),
    }
}
/// kind 0..=7, shape 0: 0/1, 1: bounded, 2: unbounded, 3: mixed
fn random(rng: &mut Rng, n: usize, kind: u64, r: u64, shape: u64, percent: u64) -> Instance {
    let mut inst = Instance { profits: vec![], weights: vec![], bounds: vec![], capacity: 0 };
    let mut sum = 0;
    for _ in 0..n {
        let (p, w) = class(rng, kind, r);
        let b = match if shape == 3 { rng.range(0, 2) } else { shape } {
            0 => Some(1),
            1 => Some(rng.range(0, 6)),
            _ if w == 0 && p > 0 => Some(3),
            _ => None,
        };
        sum += w * b.unwrap_or(2);
        inst.profits.push(p);
        inst.weights.push(w);
        inst.bounds.push(b);
    }
    inst.capacity = (sum as u128 * percent as u128 / 100) as u64;
    inst
}

#[test]
fn every_tiny_instance() {
    // All pairs and triples of items with p, w in 0..=3 and bounds 0, 1, 2, none, for C in 0..=7.
    let mut items = Vec::new();
    for p in 0..=3 {
        for w in 0..=3 {
            for b in [Some(1), Some(2), None] {
                items.push((p, w, b));
            }
        }
    }
    let mut count = 0;
    let mut go = |list: &[(u64, u64, Option<u64>)], caps: std::ops::RangeInclusive<u64>| {
        for capacity in caps {
            let inst = Instance {
                profits: list.iter().map(|t| t.0).collect(),
                weights: list.iter().map(|t| t.1).collect(),
                bounds: list.iter().map(|t| t.2).collect(),
                capacity,
            };
            count += 1;
            match list.iter().position(|t| t.0 > 0 && t.1 == 0 && t.2.is_none()) {
                Some(j) => {
                    assert_eq!(exact(&inst, &Options::default(), None), Err(Error::Unbounded(j)));
                    assert_eq!(approx(&inst, (1, 2), &Options::default(), None), Err(Error::Unbounded(j)));
                }
                None => full(&inst, &by_enumeration(&inst)),
            }
        }
    };
    go(&[], 0..=1);
    for &a in &items {
        go(&[a], 0..=7);
        for &b in &items {
            go(&[a, b], 0..=7);
            for &c in &items {
                go(&[a, b, c], 5..=5);
            }
        }
    }
    assert_eq!(count, 2 + 48 * 8 + 48 * 48 * 8 + 48 * 48 * 48);
}

#[test]
fn small_random_against_table() {
    let mut rng = Rng(1);
    for t in 0..12000u64 {
        let n = rng.range(1, 9) as usize;
        let r = [4, 10, 30][(t % 3) as usize];
        let percent = rng.range(1, 110);
        let mut inst = random(&mut rng, n, t % 8, r, t / 8 % 4, percent);
        inst.capacity = inst.capacity.min(150);
        let truth = by_table(&inst);
        full(&inst, &truth);
        if t % 10 == 0 && inst.capacity < 40 {
            assert_eq!(by_enumeration(&inst), truth);
        }
    }
}

#[test]
fn all_subsets_of_twenty() {
    let mut rng = Rng(2);
    for t in 0..24 {
        let inst = random(&mut rng, 20, t % 8, 1000, 0, 25 + 25 * (t / 8));
        full(&inst, &by_enumeration(&inst));
    }
}

#[test]
fn halves_with_large_numbers() {
    let mut rng = Rng(3);
    for t in 0..160u64 {
        let n = rng.range(18, 25) as usize;
        let r = [1 << 20, 1 << 40, 1 << 55, 1 << 58][(t / 7 % 4) as usize];
        let percent = rng.range(10, 90);
        let inst = random(&mut rng, n, t % 7, r, 0, percent);
        let truth = by_halves(&inst);
        for canonical in [false, true] {
            let s = exact(&inst, &opts(Method::Auto, canonical), Some(&truth)).unwrap();
            assert_eq!((s.status, s.canonical), (Status::Optimal, canonical), "kind {} n {n} r {r}", t % 7);
        }
    }
    let inst = random(&mut rng, 40, 0, 1 << 58, 0, 50);
    exact(&inst, &opts(Method::Auto, true), Some(&by_halves(&inst))).unwrap();
}

#[test]
fn full_range_of_u64() {
    // Numbers near 2^64: the 128-bit states. Scale-free classes, capacity up to u64::MAX.
    let mut rng = Rng(4);
    for t in 0..400u64 {
        let n = rng.range(2, 22) as usize;
        let mut inst = Instance { profits: vec![], weights: vec![], bounds: vec![Some(1); n], capacity: 0 };
        for _ in 0..n {
            let w = rng.next() >> rng.range(0, 6);
            let p = match t % 4 {
                0 => rng.next(),
                1 => w.saturating_add(1 << 40),
                2 => w,
                _ => rng.next() >> rng.range(0, 63),
            };
            inst.profits.push(p);
            inst.weights.push(w);
        }
        inst.capacity = if t % 3 == 0 { u64::MAX } else { rng.next() };
        let truth = by_halves(&inst);
        let s = exact(&inst, &opts(Method::Auto, true), Some(&truth)).unwrap();
        assert_eq!((s.status, s.canonical), (Status::Optimal, true));
    }
}

/// The same optimum from the instance expanded to 0/1 items, and with explicit bounds floor(C/w).
#[test]
fn bounded_and_unbounded_against_expansions() {
    let mut rng = Rng(5);
    for t in 0..600u64 {
        let n = rng.range(5, 60) as usize;
        let percent = rng.range(5, 95);
        let inst = random(&mut rng, n, t % 8, 100, 1 + t / 8 % 3, percent);
        let s = run(&inst, &opts(Method::Core, true)).unwrap();
        assert_eq!(s.status, Status::Optimal);
        certificate(&inst, &claim(&s)).unwrap();
        let mut plain = inst.clone();
        for j in 0..n {
            if plain.bounds[j].is_none() {
                plain.bounds[j] = Some(plain.limit(j).unwrap());
            }
        }
        let a = run(&plain, &opts(Method::Core, true)).unwrap();
        assert_eq!((a.value, a.weight, &a.x), (s.value, s.weight, &s.x), "{inst:?}");
        let mut ones = Instance { profits: vec![], weights: vec![], bounds: vec![], capacity: inst.capacity };
        for j in 0..n {
            for _ in 0..plain.limit(j).unwrap().min(400) {
                ones.profits.push(inst.profits[j]);
                ones.weights.push(inst.weights[j]);
                ones.bounds.push(Some(1));
            }
        }
        if (0..n).all(|j| plain.limit(j).unwrap() <= 400) {
            let b = run(&ones, &opts(Method::WeightTable, false)).unwrap();
            assert_eq!(b.value, s.value, "{inst:?}");
        }
    }
}

#[test]
fn unbounded_periodicity() {
    // Capacities far beyond w_b * w_max, against the table for a capacity just above it.
    let mut rng = Rng(6);
    for t in 0..1500u64 {
        let n = rng.range(1, 5) as usize;
        let mut inst = random(&mut rng, n, t % 7, 7, if t % 3 == 0 { 3 } else { 2 }, 50);
        inst.capacity = rng.range(60, 200);
        full(&inst, &by_table(&inst));
        // One more period adds copies of the best item when that item is unbounded.
        let best = (0..n).max_by(|&a, &b| {
            (inst.profits[a] * inst.weights[b]).cmp(&(inst.profits[b] * inst.weights[a]))
                .then(inst.bounds[a].is_none().cmp(&inst.bounds[b].is_none()))
        });
        let i = best.unwrap();
        if inst.bounds[i].is_none() {
            let far = Instance { capacity: inst.capacity + (1 << 50) * inst.weights[i], ..inst.clone() };
            let (a, b) = (run(&inst, &Options::default()).unwrap(), run(&far, &Options::default()).unwrap());
            assert_eq!(b.value, a.value + (inst.profits[i] as u128) * (1 << 50), "{inst:?}");
            certificate(&far, &claim(&b)).unwrap();
        }
    }
}

/// A total weight of exactly u64::MAX, which must not be confused with a mark for "impossible".
#[test]
fn exact_fill_of_the_largest_capacity() {
    let mut rng = Rng(9);
    for _ in 0..3000 {
        let n = rng.range(2, 8) as usize;
        let mut inst = Instance { profits: vec![], weights: vec![], bounds: vec![Some(1); n], capacity: u64::MAX };
        let mut left = u64::MAX;
        for j in 0..n {
            let w = if j + 1 == n { left } else { rng.range(1, left / 2) };
            left -= w;
            inst.profits.push(rng.range(1, 9));
            inst.weights.push(w);
        }
        // One more item, so that not everything fits.
        inst.profits.push(rng.range(1, 9));
        inst.weights.push(rng.next() | 1);
        inst.bounds.push(Some(1));
        let truth = by_halves(&inst);
        for m in [Method::Auto, Method::Core, Method::ProfitTable] {
            let s = exact(&inst, &opts(m, true), Some(&truth)).unwrap();
            assert_eq!((s.status, s.canonical), (Status::Optimal, true));
        }
    }
}

#[test]
fn limits_are_never_optimal() {
    let mut rng = Rng(7);
    let (mut limited, mut open_x) = (0, 0);
    for t in 0..6000u64 {
        let n = rng.range(4, 30) as usize;
        let percent = rng.range(5, 95);
        let mut inst = random(&mut rng, n, t % 8, 40, t / 8 % 4, percent);
        inst.capacity = inst.capacity.min(400);
        let truth = by_table(&inst);
        let opt = Options {
            method: METHODS[(t % 4) as usize],
            canonical: t % 5 < 2,
            work_limit: if t % 2 == 0 { rng.range(0, 4000) } else { u64::MAX },
            memory_limit: if t % 2 == 1 { rng.range(0, 40000) } else { 1 << 30 },
        };
        let s = exact(&inst, &opt, Some(&truth)).unwrap();
        approx(&inst, (1, 20), &opt, Some(&truth)).unwrap();
        limited += (s.status == Status::Limit) as u32;
        open_x += (opt.canonical && s.status == Status::Optimal && !s.canonical) as u32;
    }
    assert!(limited > 500 && open_x > 50, "{limited} {open_x}");
}

#[test]
fn approximation_ratio() {
    let mut rng = Rng(8);
    let mut below = 0;
    for t in 0..6000u64 {
        let n = rng.range(1, 30) as usize;
        let percent = rng.range(5, 95);
        let mut inst = random(&mut rng, n, t % 8, 60, t / 8 % 4, percent);
        inst.capacity = inst.capacity.min(500);
        // Large profits with small weights, so that K is large.
        let f = [1, 1000, 1 << 40][(t % 3) as usize];
        inst.profits.iter_mut().for_each(|p| *p = *p * f + if *p > 0 { rng.next() % f } else { 0 });
        let truth = by_table(&inst);
        for (num, den) in [(1, 100), (1, 10), (1, 3), (9, 10), (u64::MAX / 7, u64::MAX)] {
            let s = approx(&inst, (num, den), &Options::default(), Some(&truth)).unwrap();
            below += (s.value < truth.value) as u32;
        }
    }
    assert!(below > 1000, "the approximation was exact nearly always: {below}");
}

/// Long inputs, and capacities where a full table per item is too large.
#[test]
fn long_inputs() {
    let mut rng = Rng(10);
    for t in 0..32u64 {
        let n = [100, 300, 1000][(t % 3) as usize];
        let mut inst = random(&mut rng, n, t % 8, 200, t / 8 % 4, 40);
        inst.capacity = inst.capacity.min(30000);
        let truth = by_row(&inst);
        for m in [Method::Auto, Method::Core] {
            exact(&inst, &opts(m, false), Some(&truth)).unwrap();
        }
        approx(&inst, (1, 100), &Options::default(), Some(&truth)).unwrap();
    }
    // The canonical solution against the table by items.
    for t in 0..24u64 {
        let mut inst = random(&mut rng, 80, t % 8, 100, t / 8, 40);
        inst.capacity = inst.capacity.min(3000);
        let truth = by_table(&inst);
        let row = by_row(&inst);
        assert_eq!((truth.value, truth.weight), (row.value, row.weight));
        exact(&inst, &opts(Method::Core, true), Some(&truth)).unwrap();
    }
    // 200000 items, checked by the certificate only.
    for kind in 0..7 {
        let inst = random(&mut rng, 200_000, kind, 1000, kind % 4, 30);
        exact(&inst, &Options::default(), None).unwrap();
        approx(&inst, (1, 1000), &Options::default(), None).unwrap();
    }
}

#[test]
fn approximation_of_large_numbers() {
    let mut rng = Rng(11);
    let mut below = 0;
    for t in 0..400 {
        let n = rng.range(5, 22) as usize;
        let mut inst = Instance { profits: vec![], weights: vec![], bounds: vec![Some(1); n], capacity: rng.next() | 1 << 63 };
        for _ in 0..n {
            let w = rng.next() >> rng.range(1, 4);
            inst.weights.push(w);
            inst.profits.push(if t % 2 == 0 { w.saturating_add(w / 8) } else { rng.next() });
        }
        let truth = by_halves(&inst);
        for eps in [(1, 50), (1, 5), (1 << 62, u64::MAX), (1, u64::MAX)] {
            for m in [Method::Auto, Method::ProfitTable] {
                let limited = Options { work_limit: u64::MAX - 1, ..opts(m, true) };
                let s = approx(&inst, eps, &limited, Some(&truth)).unwrap();
                assert!(s.status != Status::Limit || eps.0 == 1 && eps.1 == u64::MAX, "{eps:?} {m:?} {inst:?}");
                below += (s.value < truth.value) as u32;
            }
        }
    }
    assert!(below > 100, "{below}");
}

#[test]
fn checker_refuses_broken_results() {
    let inst = Instance {
        profits: vec![70, 120, 135, 0],
        weights: vec![14, 25, 32, 6],
        bounds: vec![Some(1); 4],
        capacity: 57,
    };
    let truth = by_table(&inst);
    let good = claim(&run(&inst, &opts(Method::Auto, true)).unwrap());
    against(&inst, &good, &truth).unwrap();
    let bad = |f: &dyn Fn(&mut Claim, &mut Instance)| {
        let (mut c, mut i) = (good.clone(), inst.clone());
        f(&mut c, &mut i);
        against(&i, &c, &truth).unwrap_err()
    };
    // Over the capacity by 1.
    assert!(bad(&|_, i| i.capacity = 56).contains("over capacity"));
    // A true solution one group below the optimum, and the optimum minus 1.
    let lower = |c: &mut Claim, _: &mut Instance| {
        *c = Claim { value: 205, x: vec![1, 0, 1, 0], weight: 46, label: Label::Optimal, upper_bound: 205, canonical: false, method: How::Core, work: 9 }
    };
    assert!(bad(&lower).contains("labelled optimal"));
    assert!(bad(&|c, _| c.value -= 1).contains("does not match"));
    let by_one = Instance { profits: vec![5, 6], weights: vec![1, 1], bounds: vec![Some(1); 2], capacity: 1 };
    let c = Claim { value: 5, x: vec![1, 0], weight: 1, label: Label::Optimal, upper_bound: 5, canonical: false, method: How::Core, work: 9 };
    assert!(against(&by_one, &c, &by_table(&by_one)).unwrap_err().contains("labelled optimal"));
    // A result at a limit relabelled optimal, with its open bound and with a closed one.
    let mut limit = claim(&run(&inst, &Options { work_limit: 0, method: Method::WeightTable, ..Options::default() }).unwrap());
    if limit.value == truth.value {
        limit = Claim { value: 190, x: vec![1, 1, 0, 0], weight: 39, label: Label::Limit, upper_bound: 265, canonical: false, method: How::Core, work: 9 };
    }
    against(&inst, &limit, &truth).unwrap();
    limit.label = Label::Optimal;
    assert!(against(&inst, &limit, &truth).is_err());
    limit.upper_bound = limit.value;
    assert!(against(&inst, &limit, &truth).is_err());
    // Bound below the optimum, item with profit 0, item over its bound, wrong length, wrong tie.
    assert!(bad(&|c, _| { *c = Claim { value: 205, x: vec![1, 0, 1, 0], weight: 46, label: Label::Limit, upper_bound: 254, canonical: false, method: How::Core, work: 9 } })
        .contains("below the optimum"));
    assert!(bad(&|c, i| { c.x[3] = 1; c.weight += 6; i.capacity = 65 }).contains("must not be taken"));
    assert!(bad(&|c, _| c.x[1] = 2).contains("over its bound"));
    assert!(bad(&|c, _| { c.x.pop(); }).contains("length"));
    let tie = Instance { profits: vec![1, 1], weights: vec![1, 1], bounds: vec![Some(1); 2], capacity: 1 };
    let c = Claim { value: 1, x: vec![0, 1], weight: 1, label: Label::Optimal, upper_bound: 1, canonical: true, method: How::Core, work: 9 };
    assert!(against(&tie, &c, &by_table(&tie)).unwrap_err().contains("not the canonical"));
}

/// Each field of the result, each error and each mode: one wrong output, refused for the right reason.
#[test]
fn checker_refuses_broken_answers_to_the_request() {
    let inst = Instance { profits: vec![5, 6, 9], weights: vec![2, 3, 4], bounds: vec![Some(2), None, Some(1)], capacity: 9 };
    let truth = by_table(&inst);
    let good = claim(&run(&inst, &opts(Method::Core, true)).unwrap());
    let req = Request { canonical: true, method: Some(How::Core), work_limit: 1000, limited: false, eps: None, cancelled: false };
    judge(&inst, &req, &Ok(good.clone()), Some(&truth)).unwrap();
    let no = |req: Request, f: &dyn Fn(&mut Claim), why: &str| {
        let mut c = good.clone();
        f(&mut c);
        let e = judge(&inst, &req, &Ok(c), Some(&truth)).unwrap_err();
        assert!(e.contains(why), "{e} / {why}");
    };
    no(req, &|c| c.canonical = false, "none was set");
    no(req, &|c| c.label = Label::Approximate, "canonical, but not optimal");
    no(Request { canonical: false, ..req }, &|_| (), "canonical, but not asked for");
    no(Request { canonical: false, ..req }, &|c| { c.canonical = false; c.label = Label::Approximate }, "approximate, but not");
    no(Request { canonical: false, ..req }, &|c| { c.canonical = false; c.label = Label::Limit }, "none was set");
    no(Request { eps: Some((1, 2)), ..req }, &|_| (), "canonical from the approximation");
    no(req, &|c| c.work = 1001, "more work");
    no(req, &|c| c.method = How::WeightTable, "another method");
    no(req, &|c| c.weight -= 1, "does not match");
    no(req, &|c| c.upper_bound += 1, "open");
    no(req, &|c| c.upper_bound = 0, "upper bound below value");
    let low = Claim { value: 9, x: vec![0, 0, 1], weight: 4, label: Label::Approximate, upper_bound: 99, canonical: false, method: How::Core, work: 1 };
    let half = Request { canonical: false, eps: Some((1, 2)), ..req };
    assert!(judge(&inst, &half, &Ok(low), Some(&truth)).unwrap_err().contains("ratio"));
    // errors: wrong kind, wrong index, an error without cause, a result where an error was due
    for e in [Refusal::Overflow, Refusal::Unbounded(1)] {
        assert!(judge(&inst, &req, &Err(e), None).is_err());
    }
    let open = Instance { profits: vec![0, 1, 1], weights: vec![0; 3], bounds: vec![None; 3], capacity: 9 };
    judge(&open, &req, &Err(Refusal::Unbounded(1)), None).unwrap();
    assert!(judge(&open, &req, &Err(Refusal::Unbounded(2)), None).is_err());
    let c = Claim { value: 0, x: vec![0; 3], weight: 0, label: Label::Optimal, upper_bound: 0, canonical: true, method: How::Greedy, work: 0 };
    assert!(judge(&open, &req, &Ok(c), None).unwrap_err().contains("was due"));
    let big = Instance { profits: vec![u64::MAX; 2], weights: vec![0; 2], bounds: vec![Some(u64::MAX); 2], capacity: 0 };
    judge(&big, &req, &Err(Refusal::Overflow), None).unwrap();
    // the ratio at full size: 2^128 - 1 against itself, and one below a half
    let m = u128::MAX;
    assert!(ratio_holds(m, m, 1, u64::MAX) && ratio_holds(m / 2 + 1, m, 1, 2) && !ratio_holds(m / 2, m, 1, 2));
}

#[test]
fn errors_and_cancelling_are_judged() {
    let good = Instance { profits: vec![5, 6, 9], weights: vec![2, 3, 4], bounds: vec![Some(2), None, Some(1)], capacity: 9 };
    let mut short = good.clone();
    short.weights.pop();
    let mut no_bound = good.clone();
    no_bound.bounds.pop();
    let o = Options::default();
    for inst in [&short, &no_bound] {
        assert_eq!(exact(inst, &o, None), Err(Error::Length));
        assert_eq!(approx(inst, (0, 0), &o, None), Err(Error::Length));
    }
    for eps in [(0, 1), (1, 1), (5, 4), (0, 0)] {
        assert_eq!(approx(&good, eps, &o, None), Err(Error::Epsilon));
    }
    let req = |eps, cancelled| Request { cancelled, ..request(&o, eps) };
    let fine = outcome(&run(&good, &o));
    judge(&good, &req(None, false), &fine, None).unwrap();
    judge(&good, &req(None, true), &Err(Refusal::Cancelled), None).unwrap();
    assert!(judge(&good, &req(None, true), &fine, None).is_err());
    assert!(judge(&good, &req(None, false), &Err(Refusal::Cancelled), None).is_err());
    assert!(judge(&good, &req(Some((1, 1)), false), &fine, None).is_err());
    assert!(judge(&short, &req(None, false), &fine, None).is_err());
    for e in [Refusal::Length, Refusal::TooManyItems, Refusal::Epsilon, Refusal::Overflow, Refusal::Unbounded(0)] {
        assert!(judge(&good, &req(Some((1, 2)), false), &Err(e), None).is_err());
    }
}

/// Every work limit from 0 to what is needed, and many memory limits, on instances with many ties.
#[test]
fn every_work_limit() {
    let mut rng = Rng(12);
    let mut open_x = 0;
    for t in 0..500u64 {
        let n = rng.range(4, 12) as usize;
        let mut inst = random(&mut rng, n, t % 8, 12, t / 8 % 4, 50);
        inst.capacity = inst.capacity.min(80);
        let truth = by_table(&inst);
        for m in METHODS {
            let all = exact(&inst, &opts(m, true), Some(&truth)).unwrap().work;
            for k in 0..=all.min(300) {
                let work = Options { work_limit: all - k, ..opts(m, true) };
                let s = exact(&inst, &work, Some(&truth)).unwrap();
                assert!(k > 0 || s.canonical);
                open_x += (s.status == Status::Optimal && !s.canonical) as u32;
                let memory = Options { memory_limit: 40 * k, ..opts(m, true) };
                exact(&inst, &memory, Some(&truth)).unwrap();
            }
        }
    }
    assert!(open_x > 10000, "{open_x}");
}
