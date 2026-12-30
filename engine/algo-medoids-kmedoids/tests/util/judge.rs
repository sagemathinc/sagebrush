//! Hands every output to check/.
#![allow(dead_code)]
use crate::util::*;
use kmedoids as km;
use kmedoids_check as ck;

#[derive(Clone, Debug)]
pub enum Data {
    F(Vec<f64>),
    I(Vec<i64>),
}
impl Data {
    pub fn v(&self) -> km::Values<'_> {
        match self {
            Data::F(x) => km::Values::Float(x),
            Data::I(x) => km::Values::Int(x),
        }
    }
    pub fn c(&self) -> Vec<ck::Num> {
        match self {
            Data::F(x) => x.iter().map(|&x| ck::Num::F(x)).collect(),
            Data::I(x) => x.iter().map(|&x| ck::Num::I(x)).collect(),
        }
    }
}

pub fn claim(c: &km::Clustering) -> ck::Claim {
    let status = match c.status {
        km::Status::Evaluated => ck::End::Evaluated,
        km::Status::SwapOptimal => ck::End::SwapOptimal,
        km::Status::Stable => ck::End::Stable,
        km::Status::Optimal => ck::End::Optimal,
        km::Status::Limit => ck::End::Limit,
    };
    ck::Claim { medoids: c.medoids.clone(), labels: c.labels.clone(), td: c.td, td_int: c.td_int, status, swaps: c.swaps.iter().map(|s| (s.removed, s.added, s.td)).collect(), passes: c.passes }
}

/// Everything the crate can do on one matrix, each output checked.
pub fn everything(n: usize, d: &Data, w: Option<&Data>, r: &mut Rng, what: &str) {
    let p = km::Problem::new(d.v(), n, w.map(|w| w.v()), &mut never()).expect(what);
    let wc = w.map(|w| w.c());
    let g = ck::Input::matrix(n, &d.c(), wc.as_deref());
    for k in 1..=n.min(5) {
        let ok = |v: ck::Verdict, mode: &str| assert_eq!(v, Ok(()), "{what}, n = {n}, k = {k}, {mode}: {d:?} {w:?}");
        let given = r.subset(n, k);
        ok(ck::build(&g, k, &p.build(k, &mut never()).unwrap()), "build");
        ok(ck::evaluated(&g, &given, &claim(&p.evaluate(&given, &mut never()).unwrap())), "evaluate");
        let gap = p.gap(&given, &mut never()).unwrap();
        ok(ck::gap(&g, &given, &gap.values, gap.mean), "gap");
        for start in [None, Some(&given[..])] {
            let s = || start.map_or(km::Start::Build(k), km::Start::Given);
            for max in [r.below(3) as u64, u64::MAX] {
                let slow = p.pam(s(), max, &mut never()).unwrap();
                ok(ck::swapped(&g, k, start, ck::Rule::Best, max, &claim(&slow)), "pam");
                assert_eq!(slow, p.fast_pam1(s(), max, &mut never()).unwrap(), "{what}: PAM and FastPAM1");
                ok(ck::swapped(&g, k, start, ck::Rule::Eager, max, &claim(&p.faster_pam(s(), max, &mut never()).unwrap())), "faster_pam");
                ok(ck::alternated(&g, k, start, max, &claim(&p.alternate(s(), max, &mut never()).unwrap())), "alternate");
            }
        }
        if n <= 9 {
            ok(ck::exact(&g, k, 1 << 20, &claim(&p.exact(k, 1 << 20, &mut never()).unwrap())), "exact");
        }
        let samples: Vec<Vec<usize>> = (0..3).map(|_| k + r.below(n - k + 1)).collect::<Vec<_>>().into_iter().map(|m| r.subset(n, m)).collect();
        let (q, c) = p.clara(k, &samples, 99, &mut never()).unwrap();
        ok(ck::clara(&g, k, &samples, 99, q, &claim(&c)), "clara");
    }
}
