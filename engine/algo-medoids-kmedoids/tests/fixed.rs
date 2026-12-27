//! Fixed numbers for every public function and every output field. This file needs nothing of check/.
//! The numbers in data/fixed.rs are not the crate's own: tools/fixed.py works them out from the definitions in exact fractions.
use kmedoids::*;
use Status::*;
use Values::*;

pub struct Out {
    medoids: &'static [usize],
    labels: &'static [u32],
    td: f64,
    td_int: Option<i128>,
    status: Status,
    swaps: &'static [(usize, usize, f64)],
    passes: u64,
}
pub struct Run {
    k: usize,
    given: &'static [usize],
    build: &'static [usize],
    /// From BUILD, from `given`, from `given` with at most 1 swap (or round), with none.
    pam: [Out; 4],
    faster_pam: [Out; 4],
    alternate: [Out; 4],
    exact: Out,
    evaluate: Out,
    samples: &'static [&'static [usize]],
    clara: (usize, Out),
    /// Without swaps.
    clara_0: (usize, Out),
    gap: (&'static [f64], Option<f64>),
}
pub struct Case {
    name: &'static str,
    n: usize,
    d: Values<'static>,
    w: Option<Values<'static>>,
    runs: &'static [Run],
}
pub struct Line {
    name: &'static str,
    x: Values<'static>,
    w: Option<Values<'static>>,
    k: usize,
    only: bool,
    out: Out,
}
// Written by tools/fixed.py. Do not edit.
pub const CASES: &[Case] = &[
    Case {
        name: "whole numbers with ties",
        n: 12,
        d: Int(&[0, 1, 4, 5, 1, 1, 5, 2, 1, 4, 5, 2, 1, 0, 5, 5, 5, 5, 5, 2, 5, 1, 2, 2, 4, 5, 0, 1, 3, 2, 1, 1, 1, 5, 2, 2, 5, 5, 1, 0, 3, 2, 1, 4, 3, 5, 2, 5, 1, 5, 3, 3, 0, 2, 5, 4, 1, 2, 4, 5, 1, 5, 2, 2, 2, 0, 5, 3, 3, 4, 3, 5, 5, 5, 1, 1, 5, 5, 0, 2, 2, 3, 5, 1, 2, 2, 1, 4, 4, 3, 2, 0, 3, 1, 3, 3, 1, 5, 1, 3, 1, 3, 2, 3, 0, 5, 1, 3, 4, 1, 5, 5, 2, 4, 3, 1, 5, 0, 1, 2, 5, 2, 2, 2, 4, 3, 5, 3, 1, 1, 0, 4, 2, 2, 2, 5, 5, 5, 1, 3, 3, 2, 4, 0]),
        w: None,
        runs: &[
        Run {
            k: 1,
            given: &[1],
            build: &[2],
            pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: SwapOptimal, swaps: &[(1, 2, 27.0)], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: SwapOptimal, swaps: &[(1, 2, 27.0)], passes: 2 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38.0, td_int: Some(38), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: SwapOptimal, swaps: &[(1, 0, 31.0), (0, 2, 27.0)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 31.0, td_int: Some(31), status: Limit, swaps: &[(1, 0, 31.0)], passes: 1 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38.0, td_int: Some(38), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38.0, td_int: Some(38), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 27.0, td_int: Some(27), status: Optimal, swaps: &[], passes: 11 },
            evaluate: Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38.0, td_int: Some(38), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 9, 10, 1], &[0, 2], &[7, 1, 4]],
            clara: (2, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 28.0, td_int: Some(28), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 28.0, td_int: Some(28), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[4, 5, 3],
            build: &[2, 0, 9],
            pam: [Out { medoids: &[0, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 2, 0, 2, 2, 1], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(2, 6, 9.0)], passes: 2 }, Out { medoids: &[0, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 2, 0, 2, 2, 1], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(5, 9, 11.0), (4, 0, 10.0), (3, 6, 9.0)], passes: 4 }, Out { medoids: &[3, 4, 9], labels: &[1, 2, 0, 0, 1, 0, 0, 2, 1, 2, 2, 2], td: 11.0, td_int: Some(11), status: Limit, swaps: &[(5, 9, 11.0)], passes: 2 }, Out { medoids: &[3, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 2, 1, 1, 0, 0], td: 21.0, td_int: Some(21), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 2, 0, 2, 2, 1], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(2, 6, 9.0)], passes: 2 }, Out { medoids: &[0, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 2, 0, 2, 2, 1], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(5, 0, 13.0), (4, 1, 12.0), (3, 2, 11.0), (1, 9, 10.0), (2, 6, 9.0)], passes: 3 }, Out { medoids: &[0, 3, 4], labels: &[0, 0, 1, 1, 2, 0, 1, 0, 0, 2, 1, 0], td: 13.0, td_int: Some(13), status: Limit, swaps: &[(5, 0, 13.0)], passes: 1 }, Out { medoids: &[3, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 2, 1, 1, 0, 0], td: 21.0, td_int: Some(21), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 2, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 1, 0, 2, 2, 0], td: 10.0, td_int: Some(10), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 0, 0, 1, 0, 0], td: 16.0, td_int: Some(16), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 0, 0, 1, 0, 0], td: 16.0, td_int: Some(16), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[3, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 2, 1, 1, 0, 0], td: 21.0, td_int: Some(21), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 1, 2, 0, 2, 2, 1], td: 9.0, td_int: Some(9), status: Optimal, swaps: &[], passes: 140 },
            evaluate: Out { medoids: &[3, 4, 5], labels: &[1, 0, 0, 0, 1, 2, 0, 2, 1, 1, 0, 0], td: 21.0, td_int: Some(21), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 5, 9, 4, 0, 3, 11], &[3, 4, 8, 0, 5], &[1, 7, 10, 8, 3, 11, 5, 2]],
            clara: (0, Out { medoids: &[0, 1, 3], labels: &[0, 1, 2, 2, 0, 0, 2, 0, 0, 1, 1, 0], td: 12.0, td_int: Some(12), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 3], labels: &[0, 1, 2, 2, 0, 0, 2, 0, 0, 1, 1, 0], td: 12.0, td_int: Some(12), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.0, 0.0, 0.5, 1.0, 1.0, 1.0, 0.8, 0.25, 0.6666666666666666, 0.5, 0.3333333333333333, 0.0], Some(0.5041666666666667)),
        },
        Run {
            k: 4,
            given: &[3, 2, 5, 4],
            build: &[2, 0, 9, 6],
            pam: [Out { medoids: &[0, 2, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 2, 1, 0, 3, 3, 2], td: 8.0, td_int: Some(8), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[4, 5, 6, 9], labels: &[0, 3, 2, 2, 0, 1, 2, 3, 0, 3, 3, 2], td: 8.0, td_int: Some(8), status: SwapOptimal, swaps: &[(3, 9, 9.0), (2, 6, 8.0)], passes: 3 }, Out { medoids: &[2, 4, 5, 9], labels: &[1, 3, 0, 0, 1, 2, 0, 0, 0, 3, 3, 0], td: 9.0, td_int: Some(9), status: Limit, swaps: &[(3, 9, 9.0)], passes: 2 }, Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 2, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 2, 1, 0, 3, 3, 2], td: 8.0, td_int: Some(8), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[1, 2, 5, 8], labels: &[0, 0, 1, 1, 3, 2, 1, 1, 3, 0, 3, 0], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(3, 0, 11.0), (0, 1, 10.0), (4, 8, 9.0)], passes: 2 }, Out { medoids: &[0, 2, 4, 5], labels: &[0, 0, 1, 1, 2, 3, 1, 1, 0, 2, 1, 0], td: 11.0, td_int: Some(11), status: Limit, swaps: &[(3, 0, 11.0)], passes: 1 }, Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 2, 6, 9], labels: &[0, 0, 1, 1, 0, 0, 2, 1, 0, 3, 3, 2], td: 8.0, td_int: Some(8), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 6, 9], labels: &[0, 1, 2, 2, 0, 0, 2, 3, 0, 3, 3, 2], td: 8.0, td_int: Some(8), status: Optimal, swaps: &[], passes: 317 },
            evaluate: Out { medoids: &[2, 3, 4, 5], labels: &[2, 0, 0, 1, 2, 3, 0, 0, 0, 2, 0, 0], td: 15.0, td_int: Some(15), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[5, 11, 7, 3, 10], &[5, 9, 1, 4, 2, 6, 7, 10], &[11, 1, 7, 9]],
            clara: (1, Out { medoids: &[2, 4, 5, 9], labels: &[1, 3, 0, 0, 1, 2, 0, 0, 0, 3, 3, 0], td: 9.0, td_int: Some(9), status: Evaluated, swaps: &[(7, 5, 4.0)], passes: 2 }),
            clara_0: (1, Out { medoids: &[2, 4, 7, 9], labels: &[1, 3, 0, 0, 1, 0, 0, 2, 0, 3, 3, 0], td: 10.0, td_int: Some(10), status: Limit, swaps: &[], passes: 1 }),
            gap: (&[0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.6666666666666666, 0.0, 0.5, 0.0, 0.6], Some(0.48055555555555557)),
        },
        ],
    },
    Case {
        name: "whole numbers with ties and weights",
        n: 13,
        d: Int(&[0, 7, 3, 0, 4, 2, 7, 6, 7, 3, 7, 1, 1, 7, 0, 0, 3, 4, 3, 3, 6, 2, 6, 6, 2, 1, 3, 0, 0, 4, 5, 7, 0, 5, 7, 4, 1, 5, 5, 0, 3, 4, 0, 6, 3, 0, 5, 1, 1, 5, 7, 4, 4, 4, 5, 6, 0, 4, 4, 2, 7, 6, 0, 0, 5, 2, 3, 7, 3, 4, 0, 4, 4, 6, 0, 2, 1, 1, 7, 3, 0, 0, 4, 4, 0, 0, 4, 0, 3, 6, 3, 6, 6, 5, 5, 2, 4, 0, 0, 5, 5, 1, 1, 0, 7, 2, 7, 1, 7, 6, 4, 5, 0, 6, 2, 4, 4, 3, 6, 4, 1, 6, 0, 0, 5, 6, 0, 2, 4, 2, 7, 6, 1, 5, 0, 2, 3, 1, 2, 2, 0, 3, 7, 1, 2, 5, 7, 0, 1, 6, 1, 4, 4, 3, 0, 0, 1, 1, 5, 4, 5, 1, 3, 0, 4, 2, 7, 0, 0]),
        w: Some(Int(&[3, 3, 2, 1, 1, 2, 3, 3, 1, 3, 0, 3, 0])),
        runs: &[
        Run {
            k: 1,
            given: &[8],
            build: &[12],
            pam: [Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: SwapOptimal, swaps: &[(8, 12, 46.0)], passes: 2 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: SwapOptimal, swaps: &[(8, 12, 46.0)], passes: 2 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 118.0, td_int: Some(118), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: SwapOptimal, swaps: &[(8, 0, 93.0), (0, 1, 87.0), (1, 2, 81.0), (2, 3, 69.0), (3, 6, 64.0), (6, 12, 46.0)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 93.0, td_int: Some(93), status: Limit, swaps: &[(8, 0, 93.0)], passes: 1 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 118.0, td_int: Some(118), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 118.0, td_int: Some(118), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46.0, td_int: Some(46), status: Optimal, swaps: &[], passes: 13 },
            evaluate: Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 118.0, td_int: Some(118), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[11, 6, 2, 8, 3, 1], &[7, 0, 9], &[5, 12, 8, 4]],
            clara: (2, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 69.0, td_int: Some(69), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 69.0, td_int: Some(69), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[1, 4, 8],
            build: &[12, 6, 3],
            pam: [Out { medoids: &[1, 6, 11], labels: &[2, 0, 0, 1, 2, 2, 1, 1, 0, 1, 1, 2, 2], td: 7.0, td_int: Some(7), status: SwapOptimal, swaps: &[(12, 11, 9.0), (3, 1, 7.0)], passes: 3 }, Out { medoids: &[1, 6, 11], labels: &[2, 0, 0, 1, 2, 2, 1, 1, 0, 1, 1, 2, 2], td: 7.0, td_int: Some(7), status: SwapOptimal, swaps: &[(8, 3, 16.0), (4, 11, 9.0), (3, 6, 7.0)], passes: 4 }, Out { medoids: &[1, 3, 4], labels: &[1, 0, 0, 1, 2, 0, 1, 2, 1, 1, 2, 2, 0], td: 16.0, td_int: Some(16), status: Limit, swaps: &[(8, 3, 16.0)], passes: 2 }, Out { medoids: &[1, 4, 8], labels: &[1, 0, 0, 2, 1, 0, 0, 1, 2, 0, 1, 1, 0], td: 52.0, td_int: Some(52), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[1, 6, 11], labels: &[2, 0, 0, 1, 2, 2, 1, 1, 0, 1, 1, 2, 2], td: 7.0, td_int: Some(7), status: SwapOptimal, swaps: &[(12, 11, 9.0), (3, 1, 7.0)], passes: 3 }, Out { medoids: &[2, 3, 11], labels: &[1, 0, 0, 1, 2, 2, 0, 2, 1, 1, 0, 2, 2], td: 9.0, td_int: Some(9), status: SwapOptimal, swaps: &[(8, 0, 30.0), (1, 2, 26.0), (0, 3, 16.0), (4, 7, 15.0), (7, 11, 9.0)], passes: 2 }, Out { medoids: &[0, 1, 4], labels: &[0, 1, 1, 0, 2, 0, 1, 2, 1, 0, 2, 2, 0], td: 30.0, td_int: Some(30), status: Limit, swaps: &[(8, 0, 30.0)], passes: 1 }, Out { medoids: &[1, 4, 8], labels: &[1, 0, 0, 2, 1, 0, 0, 1, 2, 0, 1, 1, 0], td: 52.0, td_int: Some(52), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[3, 6, 12], labels: &[0, 2, 1, 0, 1, 2, 0, 1, 0, 1, 1, 2, 2], td: 10.0, td_int: Some(10), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[1, 6, 11], labels: &[2, 0, 0, 1, 2, 2, 1, 1, 0, 1, 1, 2, 2], td: 7.0, td_int: Some(7), status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[6, 8, 11], labels: &[2, 1, 0, 0, 2, 2, 0, 0, 1, 0, 1, 2, 2], td: 11.0, td_int: Some(11), status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[1, 4, 8], labels: &[1, 0, 0, 2, 1, 0, 0, 1, 2, 0, 1, 1, 0], td: 52.0, td_int: Some(52), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[1, 6, 11], labels: &[2, 0, 0, 1, 2, 2, 1, 1, 0, 1, 1, 2, 2], td: 7.0, td_int: Some(7), status: Optimal, swaps: &[], passes: 166 },
            evaluate: Out { medoids: &[1, 4, 8], labels: &[1, 0, 0, 2, 1, 0, 0, 1, 2, 0, 1, 1, 0], td: 52.0, td_int: Some(52), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 1, 10, 5, 12, 2], &[7, 9, 12], &[12, 5, 9]],
            clara: (1, Out { medoids: &[7, 9, 12], labels: &[2, 2, 1, 1, 0, 1, 0, 0, 2, 1, 0, 2, 0], td: 21.0, td_int: Some(21), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[7, 9, 12], labels: &[2, 2, 1, 1, 0, 1, 0, 0, 2, 1, 0, 2, 0], td: 21.0, td_int: Some(21), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.42857142857142855, 1.0, 1.0, 0.6666666666666666, 1.0, 0.25, 0.25, 0.6, 1.0, 0.0, 1.0, 1.0, 0.75], Some(0.6000952380952381)),
        },
        Run {
            k: 4,
            given: &[7, 4, 8, 1],
            build: &[12, 6, 3, 4],
            pam: [Out { medoids: &[3, 4, 6, 12], labels: &[0, 3, 2, 0, 1, 3, 0, 2, 0, 2, 1, 1, 3], td: 6.0, td_int: Some(6), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[1, 3, 6, 11], labels: &[1, 0, 0, 1, 3, 3, 1, 2, 1, 2, 2, 3, 3], td: 3.0, td_int: Some(3), status: SwapOptimal, swaps: &[(8, 3, 10.0), (4, 5, 6.0), (7, 11, 4.0), (5, 6, 3.0)], passes: 5 }, Out { medoids: &[1, 3, 4, 7], labels: &[1, 0, 0, 1, 2, 0, 1, 3, 1, 1, 2, 2, 3], td: 10.0, td_int: Some(10), status: Limit, swaps: &[(8, 3, 10.0)], passes: 2 }, Out { medoids: &[1, 4, 7, 8], labels: &[1, 0, 0, 3, 1, 0, 2, 2, 3, 2, 1, 1, 2], td: 34.0, td_int: Some(34), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[3, 4, 6, 12], labels: &[0, 3, 2, 0, 1, 3, 0, 2, 0, 2, 1, 1, 3], td: 6.0, td_int: Some(6), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[1, 3, 6, 11], labels: &[1, 0, 0, 1, 3, 3, 1, 2, 1, 2, 2, 3, 3], td: 3.0, td_int: Some(3), status: SwapOptimal, swaps: &[(8, 0, 15.0), (0, 3, 10.0), (4, 5, 6.0), (7, 11, 4.0), (5, 6, 3.0)], passes: 3 }, Out { medoids: &[0, 1, 4, 7], labels: &[0, 1, 1, 0, 2, 0, 3, 3, 1, 0, 2, 2, 3], td: 15.0, td_int: Some(15), status: Limit, swaps: &[(8, 0, 15.0)], passes: 1 }, Out { medoids: &[1, 4, 7, 8], labels: &[1, 0, 0, 3, 1, 0, 2, 2, 3, 2, 1, 1, 2], td: 34.0, td_int: Some(34), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[3, 4, 6, 12], labels: &[0, 3, 2, 0, 1, 3, 0, 2, 0, 2, 1, 1, 3], td: 6.0, td_int: Some(6), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[1, 6, 8, 11], labels: &[3, 0, 0, 1, 3, 3, 1, 1, 2, 1, 2, 3, 3], td: 5.0, td_int: Some(5), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 6, 8, 11], labels: &[3, 0, 0, 1, 3, 3, 1, 1, 2, 1, 2, 3, 3], td: 5.0, td_int: Some(5), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 4, 7, 8], labels: &[1, 0, 0, 3, 1, 0, 2, 2, 3, 2, 1, 1, 2], td: 34.0, td_int: Some(34), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[1, 3, 6, 11], labels: &[1, 0, 0, 1, 3, 3, 1, 2, 1, 2, 2, 3, 3], td: 3.0, td_int: Some(3), status: Optimal, swaps: &[], passes: 171 },
            evaluate: Out { medoids: &[1, 4, 7, 8], labels: &[1, 0, 0, 3, 1, 0, 2, 2, 3, 2, 1, 1, 2], td: 34.0, td_int: Some(34), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 10, 9, 12, 11, 6, 2, 4], &[11, 2, 3, 5, 0, 12], &[10, 6, 9, 3]],
            clara: (1, Out { medoids: &[0, 2, 5, 11], labels: &[0, 1, 1, 0, 3, 2, 1, 3, 3, 2, 1, 3, 3], td: 7.0, td_int: Some(7), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[0, 2, 5, 11], labels: &[0, 1, 1, 0, 3, 2, 1, 3, 3, 2, 1, 3, 3], td: 7.0, td_int: Some(7), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.3333333333333333, 1.0, 1.0, 0.6666666666666666, 1.0, 0.25, 1.0, 1.0, 1.0, 0.16666666666666666, 1.0, 1.0, 1.0], Some(0.7466666666666667)),
        },
        ],
    },
    Case {
        name: "squares of distances in the plane",
        n: 16,
        d: Int(&[0, 1394, 1621, 205, 181, 529, 1594, 1234, 421, 2250, 1073, 2482, 73, 482, 512, 1865, 1394, 0, 25, 2173, 685, 313, 2900, 3328, 445, 104, 65, 212, 2105, 260, 370, 145, 1621, 25, 0, 2340, 900, 356, 2785, 3321, 650, 61, 170, 101, 2378, 401, 565, 52, 205, 2173, 2340, 0, 720, 872, 853, 477, 1130, 3145, 1922, 3233, 146, 1109, 1261, 2440, 181, 685, 900, 720, 0, 296, 2245, 2061, 50, 1321, 410, 1601, 458, 101, 85, 1192, 529, 313, 356, 872, 296, 0, 1433, 1625, 306, 709, 314, 757, 970, 137, 305, 416, 1594, 2900, 2785, 853, 2245, 1433, 0, 148, 2705, 3604, 3085, 3272, 1685, 2320, 2810, 2465, 1234, 3328, 3321, 477, 2061, 1625, 148, 0, 2621, 4264, 3329, 4052, 1145, 2372, 2770, 3121, 421, 445, 650, 1130, 50, 306, 2705, 2621, 0, 961, 200, 1261, 808, 41, 5, 962, 2250, 104, 61, 3145, 1321, 709, 3604, 4264, 961, 0, 293, 52, 3133, 692, 842, 125, 1073, 65, 170, 1922, 410, 314, 3085, 3329, 200, 293, 0, 505, 1696, 117, 145, 394, 2482, 212, 101, 3233, 1601, 757, 3272, 4052, 1261, 52, 505, 0, 3393, 904, 1138, 61, 73, 2105, 2378, 146, 458, 970, 1685, 1145, 808, 3133, 1696, 3393, 0, 925, 937, 2650, 482, 260, 401, 1109, 101, 137, 2320, 2372, 41, 692, 117, 904, 925, 0, 34, 625, 512, 370, 565, 1261, 85, 305, 2810, 2770, 5, 842, 145, 1138, 937, 34, 0, 873, 1865, 145, 52, 2440, 1192, 416, 2465, 3121, 962, 125, 394, 61, 2650, 625, 873, 0]),
        w: None,
        runs: &[
        Run {
            k: 1,
            given: &[7],
            build: &[5],
            pam: [Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: SwapOptimal, swaps: &[(7, 5, 9338.0)], passes: 2 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: SwapOptimal, swaps: &[(7, 5, 9338.0)], passes: 2 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 35868.0, td_int: Some(35868), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: SwapOptimal, swaps: &[(7, 0, 15916.0), (0, 1, 14524.0), (1, 4, 12306.0), (4, 5, 9338.0)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 15916.0, td_int: Some(15916), status: Limit, swaps: &[(7, 0, 15916.0)], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 35868.0, td_int: Some(35868), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 35868.0, td_int: Some(35868), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Optimal, swaps: &[], passes: 15 },
            evaluate: Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 35868.0, td_int: Some(35868), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[11, 8, 12, 6], &[6, 12, 2, 14, 1], &[6, 5, 0, 11, 13, 14]],
            clara: (2, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 9338.0, td_int: Some(9338), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[10, 1, 2],
            build: &[5, 3, 2],
            pam: [Out { medoids: &[2, 3, 13], labels: &[1, 0, 0, 1, 2, 2, 1, 1, 2, 0, 2, 0, 1, 2, 2, 0], td: 2350.0, td_int: Some(2350), status: SwapOptimal, swaps: &[(5, 13, 2350.0)], passes: 2 }, Out { medoids: &[2, 3, 13], labels: &[1, 0, 0, 1, 2, 2, 1, 1, 2, 0, 2, 0, 1, 2, 2, 0], td: 2350.0, td_int: Some(2350), status: SwapOptimal, swaps: &[(1, 3, 3106.0), (10, 13, 2350.0)], passes: 3 }, Out { medoids: &[2, 3, 10], labels: &[1, 0, 0, 1, 2, 2, 1, 1, 2, 0, 2, 0, 1, 2, 2, 0], td: 3106.0, td_int: Some(3106), status: Limit, swaps: &[(1, 3, 3106.0)], passes: 2 }, Out { medoids: &[1, 2, 10], labels: &[2, 0, 1, 2, 2, 0, 1, 1, 2, 1, 2, 1, 2, 2, 2, 1], td: 12196.0, td_int: Some(12196), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 4, 7], labels: &[1, 0, 0, 2, 1, 1, 2, 2, 1, 0, 0, 0, 1, 1, 1, 0], td: 2205.0, td_int: Some(2205), status: SwapOptimal, swaps: &[(5, 4, 2598.0), (3, 6, 2448.0), (6, 7, 2205.0)], passes: 2 }, Out { medoids: &[2, 4, 7], labels: &[1, 0, 0, 2, 1, 1, 2, 2, 1, 0, 0, 0, 1, 1, 1, 0], td: 2205.0, td_int: Some(2205), status: SwapOptimal, swaps: &[(1, 0, 4302.0), (0, 3, 3106.0), (10, 4, 2598.0), (3, 6, 2448.0), (6, 7, 2205.0)], passes: 2 }, Out { medoids: &[0, 2, 10], labels: &[0, 1, 1, 0, 0, 2, 0, 0, 2, 1, 2, 1, 0, 2, 2, 1], td: 4302.0, td_int: Some(4302), status: Limit, swaps: &[(1, 0, 4302.0)], passes: 1 }, Out { medoids: &[1, 2, 10], labels: &[2, 0, 1, 2, 2, 0, 1, 1, 2, 1, 2, 1, 2, 2, 2, 1], td: 12196.0, td_int: Some(12196), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 3, 13], labels: &[1, 0, 0, 1, 2, 2, 1, 1, 2, 0, 2, 0, 1, 2, 2, 0], td: 2350.0, td_int: Some(2350), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2, 3, 13], labels: &[1, 0, 0, 1, 2, 2, 1, 1, 2, 0, 2, 0, 1, 2, 2, 0], td: 2350.0, td_int: Some(2350), status: Stable, swaps: &[], passes: 5 }, Out { medoids: &[1, 4, 15], labels: &[1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 2, 1, 1, 1, 2], td: 6452.0, td_int: Some(6452), status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[1, 2, 10], labels: &[2, 0, 1, 2, 2, 0, 1, 1, 2, 1, 2, 1, 2, 2, 2, 1], td: 12196.0, td_int: Some(12196), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 4, 7], labels: &[1, 0, 0, 2, 1, 1, 2, 2, 1, 0, 0, 0, 1, 1, 1, 0], td: 2205.0, td_int: Some(2205), status: Optimal, swaps: &[], passes: 248 },
            evaluate: Out { medoids: &[1, 2, 10], labels: &[2, 0, 1, 2, 2, 0, 1, 1, 2, 1, 2, 1, 2, 2, 2, 1], td: 12196.0, td_int: Some(12196), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[5, 15, 3, 8], &[9, 12, 0, 3, 1, 15, 8], &[13, 6, 5]],
            clara: (0, Out { medoids: &[3, 5, 15], labels: &[0, 2, 2, 0, 1, 1, 0, 0, 1, 2, 1, 2, 0, 1, 1, 2], td: 3422.0, td_int: Some(3422), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[3, 5, 15], labels: &[0, 2, 2, 0, 1, 1, 0, 0, 1, 2, 1, 2, 0, 1, 1, 2], td: 3422.0, td_int: Some(3422), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.2302725968436155, 1.0, 1.0, 0.1155085135757018, 0.40145985401459855, 0.0031847133757961785, 0.039655172413793106, 0.0021033653846153845, 0.550561797752809, 0.41346153846153844, 1.0, 0.5235849056603774, 0.19429928741092636, 0.55, 0.6081081081081081, 0.6413793103448275], Some(0.4545986977091692)),
        },
        Run {
            k: 4,
            given: &[9, 8, 10, 15],
            build: &[5, 3, 2, 6],
            pam: [Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: SwapOptimal, swaps: &[(5, 13, 1168.0), (3, 12, 1036.0)], passes: 3 }, Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: SwapOptimal, swaps: &[(9, 3, 2386.0), (10, 6, 1484.0), (15, 2, 1310.0), (8, 13, 1168.0), (3, 12, 1036.0)], passes: 6 }, Out { medoids: &[3, 8, 10, 15], labels: &[0, 2, 3, 0, 1, 1, 0, 0, 1, 3, 2, 3, 0, 1, 1, 3], td: 2386.0, td_int: Some(2386), status: Limit, swaps: &[(9, 3, 2386.0)], passes: 2 }, Out { medoids: &[8, 9, 10, 15], labels: &[0, 2, 3, 0, 0, 0, 3, 0, 0, 1, 2, 1, 0, 0, 0, 3], td: 8016.0, td_int: Some(8016), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: SwapOptimal, swaps: &[(3, 0, 1764.0), (5, 4, 1367.0), (4, 8, 1237.0), (0, 12, 1178.0), (8, 13, 1036.0)], passes: 2 }, Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: SwapOptimal, swaps: &[(9, 0, 3811.0), (10, 1, 3763.0), (0, 3, 2338.0), (15, 5, 2328.0), (5, 6, 1452.0), (1, 9, 1443.0), (3, 12, 1311.0), (8, 13, 1139.0), (9, 2, 1036.0)], passes: 3 }, Out { medoids: &[0, 8, 10, 15], labels: &[0, 2, 3, 0, 1, 1, 0, 0, 1, 3, 2, 3, 0, 1, 1, 3], td: 3811.0, td_int: Some(3811), status: Limit, swaps: &[(9, 0, 3811.0)], passes: 1 }, Out { medoids: &[8, 9, 10, 15], labels: &[0, 2, 3, 0, 0, 0, 3, 0, 0, 1, 2, 1, 0, 0, 0, 3], td: 8016.0, td_int: Some(8016), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[3, 9, 13, 15], labels: &[0, 1, 3, 0, 2, 2, 0, 0, 2, 1, 2, 1, 0, 2, 2, 3], td: 2319.0, td_int: Some(2319), status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[0, 9, 10, 15], labels: &[0, 2, 3, 0, 0, 2, 0, 0, 2, 1, 2, 1, 0, 2, 2, 3], td: 4232.0, td_int: Some(4232), status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[8, 9, 10, 15], labels: &[0, 2, 3, 0, 0, 0, 3, 0, 0, 1, 2, 1, 0, 0, 0, 3], td: 8016.0, td_int: Some(8016), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 6, 12, 13], labels: &[2, 0, 0, 2, 3, 3, 1, 1, 3, 0, 3, 0, 2, 3, 3, 0], td: 1036.0, td_int: Some(1036), status: Optimal, swaps: &[], passes: 639 },
            evaluate: Out { medoids: &[8, 9, 10, 15], labels: &[0, 2, 3, 0, 0, 0, 3, 0, 0, 1, 2, 1, 0, 0, 0, 3], td: 8016.0, td_int: Some(8016), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[12, 9, 3, 0, 7], &[7, 2, 4, 14, 8, 3, 0, 11, 5], &[1, 15, 14, 10, 7, 6, 3, 11]],
            clara: (1, Out { medoids: &[2, 3, 7, 8], labels: &[1, 0, 0, 1, 3, 3, 2, 2, 3, 0, 0, 0, 1, 3, 3, 0], td: 1310.0, td_int: Some(1310), status: Evaluated, swaps: &[(5, 7, 667.0)], passes: 2 }),
            clara_0: (2, Out { medoids: &[1, 3, 7, 14], labels: &[1, 0, 0, 1, 3, 3, 2, 2, 3, 0, 0, 0, 1, 3, 3, 0], td: 1479.0, td_int: Some(1479), status: Limit, swaps: &[], passes: 1 }),
            gap: (&[0.6076421248835042, 0.375, 0.14754098360655737, 0.4120707596253902, 0.8780487804878049, 0.025477707006369428, 0.08872458410351201, 0.16020506247997437, 1.0, 1.0, 1.0, 0.14754098360655737, 0.5235849056603774, 0.6495726495726496, 0.9655172413793104, 1.0], Some(0.5613078614007504)),
        },
        ],
    },
    Case {
        name: "not symmetric, more than one block of columns",
        n: 19,
        d: Int(&[0, 931, 704, 731, 792, 500, 774, 855, 177, 630, 194, 118, 62, 575, 534, 524, 708, 549, 1, 60, 0, 176, 124, 305, 775, 887, 37, 41, 921, 837, 156, 501, 451, 291, 918, 837, 448, 705, 623, 346, 0, 143, 241, 353, 925, 85, 894, 557, 800, 994, 654, 710, 369, 346, 367, 87, 10, 671, 520, 155, 0, 101, 80, 579, 857, 441, 76, 990, 182, 769, 470, 158, 863, 447, 325, 676, 999, 683, 800, 655, 0, 288, 260, 698, 234, 713, 242, 598, 942, 260, 484, 691, 328, 485, 940, 959, 636, 496, 61, 750, 0, 194, 512, 563, 107, 514, 671, 846, 586, 163, 422, 587, 84, 621, 998, 700, 665, 425, 721, 339, 0, 601, 195, 389, 232, 28, 181, 167, 603, 922, 932, 936, 421, 786, 255, 619, 890, 818, 539, 461, 0, 526, 206, 379, 187, 280, 285, 603, 332, 401, 922, 889, 269, 113, 392, 576, 362, 834, 647, 728, 0, 135, 920, 421, 933, 102, 346, 25, 793, 68, 677, 339, 960, 68, 985, 959, 675, 973, 434, 457, 0, 753, 111, 459, 652, 759, 975, 680, 34, 634, 690, 525, 793, 145, 97, 867, 259, 827, 699, 964, 0, 758, 97, 839, 300, 471, 905, 343, 212, 487, 444, 482, 332, 102, 36, 569, 116, 220, 167, 380, 0, 978, 357, 983, 662, 92, 876, 834, 596, 960, 471, 635, 361, 187, 154, 332, 330, 14, 404, 285, 0, 54, 68, 579, 208, 984, 726, 390, 723, 728, 673, 484, 723, 675, 530, 953, 623, 54, 886, 996, 0, 529, 706, 654, 36, 118, 246, 338, 890, 678, 915, 63, 262, 897, 136, 564, 123, 84, 580, 462, 0, 693, 579, 70, 277, 189, 416, 542, 232, 351, 469, 952, 345, 738, 955, 384, 406, 242, 110, 875, 0, 514, 242, 572, 513, 391, 331, 455, 521, 796, 643, 111, 880, 939, 483, 323, 683, 912, 873, 59, 0, 355, 817, 185, 473, 223, 479, 516, 336, 902, 402, 987, 254, 39, 495, 876, 56, 885, 318, 263, 0, 184, 490, 456, 17, 910, 820, 27, 427, 426, 306, 13, 962, 223, 72, 679, 342, 669, 94, 451, 0]),
        w: Some(Int(&[5, 4, 2, 6, 2, 6, 8, 1, 1, 2, 1, 2, 2, 9, 3, 3, 9, 9, 1])),
        runs: &[
        Run {
            k: 1,
            given: &[12],
            build: &[17],
            pam: [Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: SwapOptimal, swaps: &[(12, 17, 25650.0)], passes: 2 }, Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: SwapOptimal, swaps: &[(12, 17, 25650.0)], passes: 2 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46361.0, td_int: Some(46361), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: SwapOptimal, swaps: &[(12, 0, 37424.0), (0, 2, 34747.0), (2, 3, 33131.0), (3, 5, 32428.0), (5, 10, 29322.0), (10, 11, 28927.0), (11, 13, 28750.0), (13, 17, 25650.0)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 37424.0, td_int: Some(37424), status: Limit, swaps: &[(12, 0, 37424.0)], passes: 1 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46361.0, td_int: Some(46361), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46361.0, td_int: Some(46361), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[17], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 25650.0, td_int: Some(25650), status: Optimal, swaps: &[], passes: 18 },
            evaluate: Out { medoids: &[12], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 46361.0, td_int: Some(46361), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 8], &[8, 18], &[3, 4, 2, 15]],
            clara: (2, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38964.0, td_int: Some(38964), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 38964.0, td_int: Some(38964), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[7, 1, 2],
            build: &[17, 11, 16],
            pam: [Out { medoids: &[11, 16, 17], labels: &[0, 0, 2, 0, 1, 2, 0, 0, 2, 2, 2, 0, 1, 2, 2, 2, 1, 2, 1], td: 6300.0, td_int: Some(6300), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7, 9, 10], labels: &[2, 0, 0, 1, 2, 1, 2, 0, 1, 1, 2, 0, 1, 2, 2, 0, 0, 2, 1], td: 8374.0, td_int: Some(8374), status: SwapOptimal, swaps: &[(1, 10, 12045.0), (2, 9, 8374.0)], passes: 3 }, Out { medoids: &[2, 7, 10], labels: &[2, 1, 0, 0, 2, 0, 2, 1, 0, 0, 2, 1, 1, 2, 2, 1, 1, 2, 0], td: 12045.0, td_int: Some(12045), status: Limit, swaps: &[(1, 10, 12045.0)], passes: 2 }, Out { medoids: &[1, 2, 7], labels: &[1, 0, 1, 1, 0, 1, 2, 2, 0, 1, 0, 2, 2, 2, 0, 2, 2, 1, 1], td: 25112.0, td_int: Some(25112), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[11, 16, 17], labels: &[0, 0, 2, 0, 1, 2, 0, 0, 2, 2, 2, 0, 1, 2, 2, 2, 1, 2, 1], td: 6300.0, td_int: Some(6300), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[11, 16, 17], labels: &[0, 0, 2, 0, 1, 2, 0, 0, 2, 2, 2, 0, 1, 2, 2, 2, 1, 2, 1], td: 6300.0, td_int: Some(6300), status: SwapOptimal, swaps: &[(1, 0, 19745.0), (2, 3, 15287.0), (3, 5, 13126.0), (0, 10, 9237.0), (10, 13, 9180.0), (7, 11, 8478.0), (13, 17, 7881.0), (5, 7, 7229.0), (7, 15, 6659.0), (15, 16, 6300.0)], passes: 4 }, Out { medoids: &[0, 2, 7], labels: &[0, 2, 1, 1, 2, 1, 2, 2, 0, 1, 0, 2, 2, 0, 0, 0, 2, 0, 1], td: 19745.0, td_int: Some(19745), status: Limit, swaps: &[(1, 0, 19745.0)], passes: 1 }, Out { medoids: &[1, 2, 7], labels: &[1, 0, 1, 1, 0, 1, 2, 2, 0, 1, 0, 2, 2, 2, 0, 2, 2, 1, 1], td: 25112.0, td_int: Some(25112), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[11, 16, 17], labels: &[0, 0, 2, 0, 1, 2, 0, 0, 2, 2, 2, 0, 1, 2, 2, 2, 1, 2, 1], td: 6300.0, td_int: Some(6300), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[8, 13, 17], labels: &[0, 0, 2, 2, 0, 2, 1, 1, 0, 2, 2, 0, 1, 1, 2, 1, 2, 2, 0], td: 10766.0, td_int: Some(10766), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[8, 13, 17], labels: &[0, 0, 2, 2, 0, 2, 1, 1, 0, 2, 2, 0, 1, 1, 2, 1, 2, 2, 0], td: 10766.0, td_int: Some(10766), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 2, 7], labels: &[1, 0, 1, 1, 0, 1, 2, 2, 0, 1, 0, 2, 2, 2, 0, 2, 2, 1, 1], td: 25112.0, td_int: Some(25112), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[11, 16, 17], labels: &[0, 0, 2, 0, 1, 2, 0, 0, 2, 2, 2, 0, 1, 2, 2, 2, 1, 2, 1], td: 6300.0, td_int: Some(6300), status: Optimal, swaps: &[], passes: 696 },
            evaluate: Out { medoids: &[1, 2, 7], labels: &[1, 0, 1, 1, 0, 1, 2, 2, 0, 1, 0, 2, 2, 2, 0, 2, 2, 1, 1], td: 25112.0, td_int: Some(25112), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[12, 9, 16, 2, 3, 14], &[3, 4, 9, 11], &[14, 3, 11, 4, 5, 10, 9, 6]],
            clara: (2, Out { medoids: &[3, 4, 11], labels: &[2, 0, 0, 0, 1, 0, 2, 2, 1, 2, 1, 2, 2, 1, 2, 0, 2, 0, 2], td: 16145.0, td_int: Some(16145), status: Evaluated, swaps: &[(5, 3, 1161.0)], passes: 2 }),
            clara_0: (2, Out { medoids: &[4, 5, 11], labels: &[2, 2, 0, 1, 0, 1, 2, 2, 0, 2, 0, 2, 1, 0, 1, 0, 2, 1, 1], td: 15198.0, td_int: Some(15198), status: Limit, swaps: &[], passes: 1 }),
            gap: (&[0.17660818713450294, 1.0, 1.0, 0.7019230769230769, 0.02148997134670487, 0.03125, 0.0962406015037594, 1.0, 0.7117346938775511, 0.8433179723502304, 0.3379571248423707, 0.7387387387387387, 0.2951167728237792, 0.2669432918395574, 0.6202247191011236, 0.17067307692307693, 0.6646525679758308, 0.44527363184079605, 0.960093896713615], Some(0.4424162585285757)),
        },
        Run {
            k: 4,
            given: &[7, 1, 15, 16],
            build: &[17, 11, 16, 3],
            pam: [Out { medoids: &[3, 11, 13, 16], labels: &[1, 0, 0, 0, 2, 0, 1, 1, 2, 1, 0, 1, 2, 2, 1, 2, 3, 2, 3], td: 4426.0, td_int: Some(4426), status: SwapOptimal, swaps: &[(17, 13, 4426.0)], passes: 2 }, Out { medoids: &[5, 11, 15, 17], labels: &[1, 1, 3, 0, 0, 0, 1, 1, 2, 3, 3, 1, 0, 3, 0, 2, 2, 3, 0], td: 4736.0, td_int: Some(4736), status: SwapOptimal, swaps: &[(1, 10, 11635.0), (16, 9, 6761.0), (7, 11, 5585.0), (10, 17, 5203.0), (9, 5, 4736.0)], passes: 6 }, Out { medoids: &[7, 10, 15, 16], labels: &[1, 0, 0, 3, 1, 2, 1, 0, 2, 0, 1, 3, 3, 1, 1, 2, 3, 1, 3], td: 11635.0, td_int: Some(11635), status: Limit, swaps: &[(1, 10, 11635.0)], passes: 2 }, Out { medoids: &[1, 7, 15, 16], labels: &[2, 0, 1, 3, 3, 2, 1, 1, 2, 1, 2, 3, 3, 1, 0, 2, 3, 3, 3], td: 23677.0, td_int: Some(23677), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[3, 11, 13, 16], labels: &[1, 0, 0, 0, 2, 0, 1, 1, 2, 1, 0, 1, 2, 2, 1, 2, 3, 2, 3], td: 4426.0, td_int: Some(4426), status: SwapOptimal, swaps: &[(17, 13, 4426.0)], passes: 2 }, Out { medoids: &[5, 11, 15, 17], labels: &[1, 1, 3, 0, 0, 0, 1, 1, 2, 3, 3, 1, 0, 3, 0, 2, 2, 3, 0], td: 4736.0, td_int: Some(4736), status: SwapOptimal, swaps: &[(1, 0, 18777.0), (7, 2, 17172.0), (15, 3, 12710.0), (2, 5, 11711.0), (3, 6, 9891.0), (16, 7, 9861.0), (6, 10, 7150.0), (0, 11, 6200.0), (10, 13, 5371.0), (13, 17, 5306.0), (7, 15, 4736.0)], passes: 3 }, Out { medoids: &[0, 7, 15, 16], labels: &[0, 1, 1, 3, 3, 2, 1, 1, 2, 0, 2, 3, 3, 0, 0, 2, 3, 0, 3], td: 18777.0, td_int: Some(18777), status: Limit, swaps: &[(1, 0, 18777.0)], passes: 1 }, Out { medoids: &[1, 7, 15, 16], labels: &[2, 0, 1, 3, 3, 2, 1, 1, 2, 1, 2, 3, 3, 1, 0, 2, 3, 3, 3], td: 23677.0, td_int: Some(23677), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[3, 11, 16, 17], labels: &[1, 0, 3, 0, 2, 0, 1, 1, 3, 3, 0, 1, 2, 3, 3, 0, 2, 3, 2], td: 4714.0, td_int: Some(4714), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[5, 7, 13, 16], labels: &[0, 1, 1, 0, 2, 0, 2, 1, 2, 1, 1, 0, 2, 2, 0, 2, 3, 2, 0], td: 8181.0, td_int: Some(8181), status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[1, 5, 13, 16], labels: &[1, 0, 0, 1, 2, 1, 2, 0, 2, 2, 0, 1, 2, 2, 1, 2, 3, 2, 1], td: 8944.0, td_int: Some(8944), status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[1, 7, 15, 16], labels: &[2, 0, 1, 3, 3, 2, 1, 1, 2, 1, 2, 3, 3, 1, 0, 2, 3, 3, 3], td: 23677.0, td_int: Some(23677), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[3, 11, 13, 16], labels: &[1, 0, 0, 0, 2, 0, 1, 1, 2, 1, 0, 1, 2, 2, 1, 2, 3, 2, 3], td: 4426.0, td_int: Some(4426), status: Optimal, swaps: &[], passes: 2340 },
            evaluate: Out { medoids: &[1, 7, 15, 16], labels: &[2, 0, 1, 3, 3, 2, 1, 1, 2, 1, 2, 3, 3, 1, 0, 2, 3, 3, 3], td: 23677.0, td_int: Some(23677), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[5, 14, 3, 4, 13, 0, 15], &[9, 3, 12, 11, 10, 1, 8, 4], &[8, 0, 9, 12, 6, 13, 18]],
            clara: (0, Out { medoids: &[0, 4, 5, 13], labels: &[0, 0, 1, 2, 1, 2, 3, 3, 3, 0, 1, 2, 3, 3, 2, 3, 0, 3, 2], td: 9547.0, td_int: Some(9547), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 4, 5, 13], labels: &[0, 0, 1, 2, 1, 2, 3, 3, 3, 0, 1, 2, 3, 3, 2, 3, 0, 3, 2], td: 9547.0, td_int: Some(9547), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.2598870056497175, 1.0, 0.7543352601156069, 0.14038461538461539, 0.5197657393850659, 0.17578125, 0.14142857142857143, 1.0, 0.7787610619469026, 0.36176470588235293, 0.10285714285714286, 0.20689655172413793, 0.37349397590361444, 0.18960244648318042, 0.4162348877374784, 1.0, 1.0, 0.17295597484276728, 0.7793427230046949], Some(0.4201718768547515)),
        },
        ],
    },
    Case {
        name: "decimals, whole weights",
        n: 10,
        d: Float(&[0.0, 2.7, 0.4, 1.1, 1.8, 2.6, 1.3, 1.0, 0.3, 1.4, 2.7, 0.0, 2.6, 2.4, 0.3, 1.3, 0.8, 2.9, 2.8, 2.7, 0.4, 2.6, 0.0, 1.0, 0.5, 1.5, 2.4, 2.9, 0.7, 0.4, 1.1, 2.4, 1.0, 0.0, 2.2, 1.9, 3.0, 0.1, 2.6, 1.3, 1.8, 0.3, 0.5, 2.2, 0.0, 1.9, 3.0, 2.2, 1.5, 0.5, 2.6, 1.3, 1.5, 1.9, 1.9, 0.0, 1.6, 2.7, 1.7, 0.9, 1.3, 0.8, 2.4, 3.0, 3.0, 1.6, 0.0, 2.6, 1.3, 0.2, 1.0, 2.9, 2.9, 0.1, 2.2, 2.7, 2.6, 0.0, 1.1, 0.5, 0.3, 2.8, 0.7, 2.6, 1.5, 1.7, 1.3, 1.1, 0.0, 2.2, 1.4, 2.7, 0.4, 1.3, 0.5, 0.9, 0.2, 0.5, 2.2, 0.0]),
        w: Some(Int(&[4, 1, 1, 1, 2, 1, 1, 1, 3, 3])),
        runs: &[
        Run {
            k: 1,
            given: &[1],
            build: &[2],
            pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: SwapOptimal, swaps: &[(1, 2, 16.3)], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: SwapOptimal, swaps: &[(1, 2, 16.3)], passes: 2 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 37.9, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: SwapOptimal, swaps: &[(1, 0, 17.8), (0, 2, 16.3)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 17.8, td_int: None, status: Limit, swaps: &[(1, 0, 17.8)], passes: 1 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 37.9, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 37.9, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Optimal, swaps: &[], passes: 9 },
            evaluate: Out { medoids: &[1], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 37.9, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[2, 3], &[1, 0, 4], &[8, 9, 7, 1, 2, 5]],
            clara: (0, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 16.3, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[3, 5, 7],
            build: &[2, 9, 4],
            pam: [Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: SwapOptimal, swaps: &[(2, 0, 4.3)], passes: 2 }, Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: SwapOptimal, swaps: &[(3, 2, 8.9), (7, 9, 7.7), (2, 0, 5.4), (5, 4, 4.3)], passes: 5 }, Out { medoids: &[2, 5, 7], labels: &[0, 1, 0, 2, 0, 1, 1, 2, 0, 0], td: 8.9, td_int: None, status: Limit, swaps: &[(3, 2, 8.9)], passes: 2 }, Out { medoids: &[3, 5, 7], labels: &[2, 1, 0, 0, 1, 1, 1, 2, 2, 2], td: 16.5, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: SwapOptimal, swaps: &[(2, 0, 4.3)], passes: 1 }, Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: SwapOptimal, swaps: &[(3, 0, 9.1), (5, 1, 5.6), (7, 9, 4.6), (1, 4, 4.3)], passes: 3 }, Out { medoids: &[0, 5, 7], labels: &[0, 1, 0, 2, 0, 1, 0, 2, 0, 2], td: 9.1, td_int: None, status: Limit, swaps: &[(3, 0, 9.1)], passes: 1 }, Out { medoids: &[3, 5, 7], labels: &[2, 1, 0, 0, 1, 1, 1, 2, 2, 2], td: 16.5, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[0, 1, 7], labels: &[0, 1, 0, 2, 1, 1, 1, 2, 0, 2], td: 5.6, td_int: None, status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[0, 1, 3], labels: &[0, 1, 0, 2, 1, 1, 1, 2, 0, 2], td: 8.0, td_int: None, status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[3, 5, 7], labels: &[2, 1, 0, 0, 1, 1, 1, 2, 2, 2], td: 16.5, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 4, 9], labels: &[0, 1, 0, 0, 1, 2, 2, 2, 0, 2], td: 4.3, td_int: None, status: Optimal, swaps: &[], passes: 96 },
            evaluate: Out { medoids: &[3, 5, 7], labels: &[2, 1, 0, 0, 1, 1, 1, 2, 2, 2], td: 16.5, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[6, 1, 9, 5, 8], &[6, 8, 7, 9, 3, 4, 2, 5], &[5, 7, 8, 9, 0]],
            clara: (2, Out { medoids: &[0, 5, 9], labels: &[0, 1, 0, 0, 2, 1, 2, 2, 0, 2], td: 5.4, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[0, 5, 9], labels: &[0, 1, 0, 0, 2, 1, 2, 2, 0, 2], td: 5.4, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.09090909090909098, 0.4583333333333333, 0.3333333333333333, 1.0, 0.13636363636363646, 1.0, 0.3846153846153846, 1.0, 0.35294117647058815, 0.4444444444444445], Some(0.4002668083550437)),
        },
        Run {
            k: 4,
            given: &[6, 4, 5, 1],
            build: &[2, 9, 4, 0],
            pam: [Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: SwapOptimal, swaps: &[(2, 3, 2.8)], passes: 2 }, Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: SwapOptimal, swaps: &[(1, 0, 4.3), (6, 9, 3.4), (5, 3, 2.8)], passes: 4 }, Out { medoids: &[0, 4, 5, 6], labels: &[0, 1, 0, 0, 1, 2, 3, 0, 0, 3], td: 4.3, td_int: None, status: Limit, swaps: &[(1, 0, 4.3)], passes: 2 }, Out { medoids: &[1, 4, 5, 6], labels: &[3, 0, 1, 2, 1, 2, 3, 1, 3, 3], td: 14.3, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: SwapOptimal, swaps: &[(2, 3, 2.8)], passes: 2 }, Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: SwapOptimal, swaps: &[(1, 0, 4.3), (5, 3, 3.9), (6, 9, 2.8)], passes: 2 }, Out { medoids: &[0, 4, 5, 6], labels: &[0, 1, 0, 0, 1, 2, 3, 0, 0, 3], td: 4.3, td_int: None, status: Limit, swaps: &[(1, 0, 4.3)], passes: 1 }, Out { medoids: &[1, 4, 5, 6], labels: &[3, 0, 1, 2, 1, 2, 3, 1, 3, 3], td: 14.3, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 2, 4, 9], labels: &[0, 2, 1, 1, 2, 3, 3, 3, 0, 3], td: 3.8, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 4, 5, 9], labels: &[0, 1, 0, 0, 1, 2, 3, 3, 0, 3], td: 3.4, td_int: None, status: Stable, swaps: &[], passes: 4 }, Out { medoids: &[0, 1, 4, 5], labels: &[0, 1, 0, 0, 2, 3, 1, 0, 0, 2], td: 5.7, td_int: None, status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[1, 4, 5, 6], labels: &[3, 0, 1, 2, 1, 2, 3, 1, 3, 3], td: 14.3, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: Optimal, swaps: &[], passes: 128 },
            evaluate: Out { medoids: &[1, 4, 5, 6], labels: &[3, 0, 1, 2, 1, 2, 3, 1, 3, 3], td: 14.3, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[4, 6, 9, 2, 7, 3, 1], &[3, 0, 2, 6], &[3, 6, 8, 4, 7, 5, 9, 0, 2]],
            clara: (2, Out { medoids: &[0, 3, 4, 9], labels: &[0, 2, 0, 1, 2, 3, 3, 1, 0, 3], td: 2.8, td_int: None, status: Evaluated, swaps: &[(2, 4, 2.5)], passes: 2 }),
            clara_0: (1, Out { medoids: &[0, 2, 3, 6], labels: &[0, 3, 1, 2, 1, 1, 3, 2, 0, 3], td: 4.9, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.2777777777777778, 1.0, 0.6666666666666666, 0.13636363636363646, 1.0, 1.0, 1.0, 0.1538461538461538, 0.1333333333333333, 0.6], Some(0.5148881982215315)),
        },
        ],
    },
    Case {
        name: "doubles with double weights, 384 bits",
        n: 11,
        d: Float(&[0.0, 0.010173296483456329, 0.25548455617695154, 0.4137428553196303, 0.889499255147124, 0.7786744117190431, 0.7374449279949141, 0.43903576533850797, 0.9861981850407859, 0.3266380304600056, 0.6788453944592244, 0.08757505591275982, 0.0, 0.0915953508559213, 0.2042298367462747, 0.25421422226112234, 0.6969606811592077, 0.026675447125287355, 0.47983602051285323, 0.9836254374394036, 0.9020153151009148, 0.39235020431868173, 0.8668391406264901, 0.40474825546460014, 0.0, 0.5642633786120855, 0.515441867567042, 0.5076968772738458, 0.5670954471359844, 0.7844883494089029, 0.4037707410653245, 0.6539688457416166, 0.3288116037230049, 0.7836512478097333, 0.6977119837492411, 0.47404477700740366, 0.0, 0.1194126500971151, 0.5959539820778147, 0.5378166504838706, 0.648717662237249, 0.6517630454088712, 0.15333360065778812, 0.15299949695340642, 0.7063734049907046, 0.21194510238972308, 0.4874809545641372, 0.9543932610300929, 0.0, 0.7510962532253573, 0.1730305940899567, 0.25004807044852206, 0.48483748317412856, 0.4701115139317823, 0.651053160463869, 0.3712878777756068, 0.560657163385829, 0.9326780212483009, 0.29277155150856415, 0.048993103015997574, 0.0, 0.5538752358458693, 0.5392230324621154, 0.7659519648032439, 0.727213691857338, 0.2630806688667795, 0.9948704596631662, 0.768250556601015, 0.07571364568289563, 0.37018408529929325, 0.2306605778997438, 0.41541934458410734, 0.0, 0.08873655837956107, 0.855018934813577, 0.5914764007512612, 0.8717260636811863, 0.3301701901585835, 0.6870527448768139, 0.8947834269980414, 0.9752534291881237, 0.20261360105226633, 0.9567955688525239, 0.11124675938829887, 0.0, 0.2772273745158047, 0.9521704048410213, 0.5279484888249865, 0.5497055571923678, 0.3497742896515008, 0.8437275344000437, 0.690326866449542, 0.4767655297598782, 0.5876847959146088, 0.9794912756763329, 0.6602332995440621, 0.0, 0.34610786751072853, 0.6595931899640374, 0.8592526726430111, 0.23277844369733047, 0.5451602340190251, 0.010853949136051755, 0.05137913409911676, 0.5538861742710735, 0.5056973567016888, 0.6128810551173456, 0.21865524065310282, 0.0, 0.31383513643569005, 0.7235494698870996, 0.7613692890624338, 0.16216465564560212, 0.5302417242149493, 0.13895323686429695, 0.6120852851372839, 0.6226457102683495, 0.30946543852742403, 0.6156091825344734, 0.05226796765669084, 0.0]),
        w: Some(Float(&[9.011652972284076e-09, 1.5818608703488859e-10, 0.0007676813291564111, 8.226884689118924e-08, 0.963989567208903, 2.9266447237331825e-08, 5.307207993092531e-08, 0.3767359204935887, 1.8614577152947787e-12, 6.530312889847115e-08, 0.0005436716480950146])),
        runs: &[
        Run {
            k: 1,
            given: &[3],
            build: &[4],
            pam: [Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: SwapOptimal, swaps: &[(3, 4, 0.07680309644184637)], passes: 2 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: SwapOptimal, swaps: &[(3, 4, 0.07680309644184637)], passes: 2 }, Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.2881596295455073, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: SwapOptimal, swaps: &[(3, 0, 0.8063825772931891), (0, 1, 0.463875098243), (1, 4, 0.07680309644184637)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.8063825772931891, td_int: None, status: Limit, swaps: &[(3, 0, 0.8063825772931891)], passes: 1 }, Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.2881596295455073, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.2881596295455073, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.07680309644184637, td_int: None, status: Optimal, swaps: &[], passes: 5 },
            evaluate: Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.2881596295455073, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[7], &[8, 5, 7, 2, 9], &[6, 0, 3, 5]],
            clara: (0, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.24181433377331774, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], td: 0.24181433377331774, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 3,
            given: &[0, 3, 10],
            build: &[4, 7, 2],
            pam: [Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: SwapOptimal, swaps: &[(0, 4, 0.07658426217192281), (3, 7, 0.00025244584897374716), (10, 2, 7.556588430286276e-05)], passes: 4 }, Out { medoids: &[3, 4, 10], labels: &[0, 0, 2, 0, 1, 1, 1, 1, 1, 0, 2], td: 0.07658426217192281, td_int: None, status: Limit, swaps: &[(0, 4, 0.07658426217192281)], passes: 2 }, Out { medoids: &[0, 3, 10], labels: &[0, 0, 2, 1, 2, 2, 1, 0, 0, 1, 2], td: 0.752247875493028, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: SwapOptimal, swaps: &[(3, 1, 0.32895233682363656), (10, 2, 0.3287880714447373), (1, 4, 0.07640738507827506), (0, 6, 0.04198621215583234), (6, 7, 7.556588430286276e-05)], passes: 2 }, Out { medoids: &[0, 1, 10], labels: &[0, 1, 2, 2, 1, 2, 1, 0, 1, 1, 2], td: 0.32895233682363656, td_int: None, status: Limit, swaps: &[(3, 1, 0.32895233682363656)], passes: 1 }, Out { medoids: &[0, 3, 10], labels: &[0, 0, 2, 1, 2, 2, 1, 0, 0, 1, 2], td: 0.752247875493028, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[3, 4, 7], labels: &[0, 0, 1, 0, 1, 1, 2, 2, 1, 0, 1], td: 0.0004712506470763314, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[3, 4, 7], labels: &[0, 0, 1, 0, 1, 1, 2, 2, 1, 0, 1], td: 0.0004712506470763314, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[0, 3, 10], labels: &[0, 0, 2, 1, 2, 2, 1, 0, 0, 1, 2], td: 0.752247875493028, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 4, 7], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 1], td: 7.556588430286276e-05, td_int: None, status: Optimal, swaps: &[], passes: 17 },
            evaluate: Out { medoids: &[0, 3, 10], labels: &[0, 0, 2, 1, 2, 2, 1, 0, 0, 1, 2], td: 0.752247875493028, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[9, 1, 7, 8], &[10, 1, 8, 3, 4, 5, 6, 2], &[10, 5, 1, 8, 9, 6, 2, 4]],
            clara: (1, Out { medoids: &[2, 4, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 2], td: 0.07633184244595503, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[2, 4, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 1, 1, 1, 2], td: 0.07633184244595503, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 0.5711936252411598, 0.41727282650917313, 1.0, 0.07831586542752636, 0.10141314102683961, 0.575343561788145, 0.3746166583535121, 0.16659910145170073, 0.9654151244525295, 1.0], Some(0.1620606645230242)),
        },
        Run {
            k: 4,
            given: &[5, 10, 3, 2],
            build: &[4, 7, 2, 10],
            pam: [Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: SwapOptimal, swaps: &[(5, 4, 0.07633182997559262), (3, 7, 2.094900871349337e-08)], passes: 3 }, Out { medoids: &[2, 3, 4, 10], labels: &[0, 0, 0, 1, 2, 2, 0, 2, 2, 1, 3], td: 0.07633182997559262, td_int: None, status: Limit, swaps: &[(5, 4, 0.07633182997559262)], passes: 2 }, Out { medoids: &[2, 3, 5, 10], labels: &[0, 0, 0, 1, 0, 2, 0, 3, 2, 1, 3], td: 0.6688237213685447, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: SwapOptimal, swaps: &[(5, 0, 0.5943135373631931), (3, 1, 0.32869987754027413), (1, 4, 0.07633184014298092), (0, 6, 0.04191066722053819), (6, 7, 2.094900871349337e-08)], passes: 2 }, Out { medoids: &[0, 2, 3, 10], labels: &[0, 0, 1, 2, 1, 3, 1, 0, 0, 2, 3], td: 0.5943135373631931, td_int: None, status: Limit, swaps: &[(5, 0, 0.5943135373631931)], passes: 1 }, Out { medoids: &[2, 3, 5, 10], labels: &[0, 0, 0, 1, 0, 2, 0, 3, 2, 1, 3], td: 0.6688237213685447, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4, 7], labels: &[0, 0, 0, 1, 2, 2, 0, 3, 2, 1, 2], td: 7.555341394045777e-05, td_int: None, status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[3, 4, 5, 7], labels: &[0, 0, 2, 0, 1, 2, 3, 3, 1, 0, 1], td: 0.00046530352877968267, td_int: None, status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[2, 3, 5, 10], labels: &[0, 0, 0, 1, 0, 2, 0, 3, 2, 1, 3], td: 0.6688237213685447, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 4, 7, 10], labels: &[0, 0, 0, 1, 1, 1, 0, 2, 1, 1, 3], td: 2.094900871349337e-08, td_int: None, status: Optimal, swaps: &[], passes: 36 },
            evaluate: Out { medoids: &[2, 3, 5, 10], labels: &[0, 0, 0, 1, 0, 2, 0, 3, 2, 1, 3], td: 0.6688237213685447, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 0, 2, 10, 8, 3], &[3, 10, 9, 1, 8, 6, 2, 5], &[1, 4, 9, 2, 3, 0, 6, 7]],
            clara: (2, Out { medoids: &[2, 3, 4, 7], labels: &[0, 0, 0, 1, 2, 2, 0, 3, 2, 1, 2], td: 7.555341394045777e-05, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (2, Out { medoids: &[2, 3, 4, 7], labels: &[0, 0, 0, 1, 2, 2, 0, 3, 2, 1, 2], td: 7.555341394045777e-05, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.38250400486171265, 0.5515084753766173, 1.0, 1.0, 0.251242472708662, 1.0, 0.7954702844081445, 0.409970644409195, 0.10901930939182261, 0.9654151244525295, 1.0], Some(0.29653231638519983)),
        },
        ],
    },
    Case {
        name: "the whole range of doubles, 4352 bits",
        n: 9,
        d: Float(&[0.0, 9e-300, 22.5, 2.5, 1.5e-323, 6e+300, 2.5, 4.4e-323, 9.000000000000001e+300, 9e-300, 0.0, 4.2e-289, 5.6e-289, 1.2e+300, 3e+300, 2.5, 10.0, 2.1e-289, 22.5, 4.2e-289, 0.0, 4.9e-289, 5e-300, 4e-323, 17.5, 4e-323, 8e+300, 2.5, 5.6e-289, 4.9e-289, 0.0, 2.4e+300, 4.4e-323, 2e-300, 1e-323, 0.30000000000000004, 1.5e-323, 1.2e+300, 5e-300, 2.4e+300, 0.0, 20.0, 7e-290, 0.9, 7e+300, 6e+300, 3e+300, 4e-323, 4.4e-323, 20.0, 0.0, 15.0, 1e-300, 8e+300, 2.5, 2.5, 17.5, 2e-300, 7e-290, 15.0, 0.0, 10.0, 1e-323, 4.4e-323, 10.0, 4e-323, 1e-323, 0.9, 1e-300, 10.0, 0.0, 4e-323, 9.000000000000001e+300, 2.1e-289, 8e+300, 0.30000000000000004, 7e+300, 8e+300, 1e-323, 4e-323, 0.0]),
        w: Some(Float(&[1e+200, 1e+200, 1e+200, 1e+200, 100000000.0, 100000000.0, 100000000.0, 100000000.0, 100000000.0])),
        runs: &[
        Run {
            k: 1,
            given: &[8],
            build: &[7],
            pam: [Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: SwapOptimal, swaps: &[(8, 7, 1e+201)], passes: 2 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: SwapOptimal, swaps: &[(8, 7, 1e+201)], passes: 2 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: SwapOptimal, swaps: &[(8, 0, f64::INFINITY), (0, 1, f64::INFINITY), (1, 3, f64::INFINITY), (3, 6, 2.25e+201), (6, 7, 1e+201)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[(8, 0, f64::INFINITY)], passes: 1 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Optimal, swaps: &[], passes: 8 },
            evaluate: Out { medoids: &[8], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: f64::INFINITY, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[8, 6, 0], &[3, 6, 4, 0, 7], &[1, 8, 6, 0, 5]],
            clara: (1, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1e+201, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 2,
            given: &[8, 5],
            build: &[7, 8],
            pam: [Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: SwapOptimal, swaps: &[(5, 7, 90000000.0)], passes: 2 }, Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: SwapOptimal, swaps: &[(5, 7, 90000000.0)], passes: 2 }, Out { medoids: &[5, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 1, 1], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[1, 2], labels: &[0, 0, 1, 1, 1, 1, 0, 1, 0], td: 250000000.0, td_int: None, status: SwapOptimal, swaps: &[(5, 0, f64::INFINITY), (8, 1, f64::INFINITY), (0, 2, 250000000.0)], passes: 2 }, Out { medoids: &[0, 8], labels: &[0, 0, 0, 1, 0, 0, 1, 1, 1], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[(5, 0, f64::INFINITY)], passes: 1 }, Out { medoids: &[5, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 1, 1], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[7, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 90000000.0, td_int: None, status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[2, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 0, 1], td: 2.25e+201, td_int: None, status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[5, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 1, 1], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 3], labels: &[0, 0, 1, 1, 0, 1, 1, 1, 1], td: 30000000.000000004, td_int: None, status: Optimal, swaps: &[], passes: 32 },
            evaluate: Out { medoids: &[5, 8], labels: &[0, 1, 0, 0, 0, 0, 1, 1, 1], td: f64::INFINITY, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[3, 4, 8, 5, 1], &[3, 8, 1, 5], &[2, 4, 1, 3]],
            clara: (0, Out { medoids: &[3, 4], labels: &[1, 0, 1, 0, 1, 0, 0, 0, 0], td: 30000000.000000004, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[3, 4], labels: &[1, 0, 1, 0, 1, 0, 0, 0, 0], td: 30000000.000000004, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.33333333333333337, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(0.8333333333333334)),
        },
        Run {
            k: 3,
            given: &[2, 4, 0],
            build: &[7, 8, 0],
            pam: [Out { medoids: &[0, 3, 7], labels: &[0, 0, 2, 1, 0, 1, 1, 2, 2], td: 9e-100, td_int: None, status: SwapOptimal, swaps: &[(8, 3, 9e-100)], passes: 2 }, Out { medoids: &[1, 4, 7], labels: &[1, 0, 2, 2, 1, 2, 1, 2, 2], td: 6.422853395936205e-123, td_int: None, status: SwapOptimal, swaps: &[(2, 7, 9e-100), (0, 1, 6.422853395936205e-123)], passes: 3 }, Out { medoids: &[0, 4, 7], labels: &[0, 0, 2, 2, 1, 2, 1, 2, 2], td: 9e-100, td_int: None, status: Limit, swaps: &[(2, 7, 9e-100)], passes: 2 }, Out { medoids: &[0, 2, 4], labels: &[0, 0, 1, 1, 2, 1, 2, 1, 2], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 3, 7], labels: &[0, 0, 2, 1, 0, 1, 1, 2, 2], td: 9e-100, td_int: None, status: SwapOptimal, swaps: &[(8, 3, 9e-100)], passes: 2 }, Out { medoids: &[1, 4, 7], labels: &[1, 0, 2, 2, 1, 2, 1, 2, 2], td: 6.422853395936205e-123, td_int: None, status: SwapOptimal, swaps: &[(0, 1, 4.9e-89), (2, 3, 5e-100), (3, 5, 9.881312916824931e-123), (5, 7, 6.422853395936205e-123)], passes: 2 }, Out { medoids: &[1, 2, 4], labels: &[2, 0, 1, 1, 2, 1, 2, 1, 0], td: 4.9e-89, td_int: None, status: Limit, swaps: &[(0, 1, 4.9e-89)], passes: 1 }, Out { medoids: &[0, 2, 4], labels: &[0, 0, 1, 1, 2, 1, 2, 1, 2], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 7, 8], labels: &[0, 0, 1, 1, 0, 1, 2, 1, 2], td: 9e-100, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 6, 7], labels: &[0, 0, 2, 2, 0, 2, 1, 2, 1], td: 9e-100, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[0, 6, 7], labels: &[0, 0, 2, 2, 0, 2, 1, 2, 1], td: 9e-100, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[0, 2, 4], labels: &[0, 0, 1, 1, 2, 1, 2, 1, 2], td: f64::INFINITY, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[1, 4, 7], labels: &[1, 0, 2, 2, 1, 2, 1, 2, 2], td: 6.422853395936205e-123, td_int: None, status: Optimal, swaps: &[], passes: 34 },
            evaluate: Out { medoids: &[0, 2, 4], labels: &[0, 0, 1, 1, 2, 1, 2, 1, 2], td: f64::INFINITY, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[2, 0, 8, 6, 3, 1, 7, 5], &[0, 3, 8, 7, 2, 1], &[1, 7, 4, 0, 6, 3, 2]],
            clara: (2, Out { medoids: &[0, 2, 3], labels: &[0, 0, 1, 2, 0, 1, 2, 2, 2], td: 30000000.000000004, td_int: None, status: Evaluated, swaps: &[(7, 2, 9e-100)], passes: 2 }),
            clara_0: (2, Out { medoids: &[0, 3, 7], labels: &[0, 0, 2, 1, 0, 1, 1, 2, 2], td: 9e-100, td_int: None, status: Limit, swaps: &[], passes: 1 }),
            gap: (&[1.0, 0.9999999999785715, 1.0, 1.0, 1.0, 1.0, 1.0, 0.1111111111111111, 0.12500000000000008], Some(0.9999999999946428)),
        },
        Run {
            k: 9,
            given: &[3, 1, 5, 8, 6, 4, 7, 2, 0],
            build: &[7, 8, 0, 1, 2, 3, 5, 4, 6],
            pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Optimal, swaps: &[], passes: 9 },
            evaluate: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 0, 5, 3, 4, 7, 8, 6, 2], &[4, 5, 0, 6, 3, 8, 1, 2, 7], &[7, 6, 3, 8, 5, 0, 4, 1, 2]],
            clara: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        ],
    },
    Case {
        name: "the largest whole numbers, TD above 2^127",
        n: 9,
        d: Int(&[0, 9023372036854775807, 9023372036854775807, 8823372036854775807, 8823372036854775807, 9023372036854775807, 8823372036854775807, 8823372036854775807, 8823372036854775807, 8923372036854775807, 0, 8923372036854775807, 8923372036854775807, 8823372036854775807, 8923372036854775807, 9023372036854775807, 8723372036854775807, 8823372036854775807, 9223372036854775807, 9223372036854775807, 0, 9223372036854775807, 9023372036854775807, 9123372036854775807, 8823372036854775807, 8823372036854775807, 8823372036854775807, 8723372036854775807, 9123372036854775807, 8723372036854775807, 0, 8923372036854775807, 9223372036854775807, 9023372036854775807, 9123372036854775807, 8923372036854775807, 8823372036854775807, 8823372036854775807, 8823372036854775807, 9123372036854775807, 0, 8723372036854775807, 9123372036854775807, 9223372036854775807, 8723372036854775807, 9023372036854775807, 8823372036854775807, 8723372036854775807, 8923372036854775807, 9223372036854775807, 0, 8723372036854775807, 8923372036854775807, 9223372036854775807, 9223372036854775807, 8823372036854775807, 8923372036854775807, 8723372036854775807, 9223372036854775807, 8723372036854775807, 0, 8723372036854775807, 8723372036854775807, 9023372036854775807, 8923372036854775807, 9123372036854775807, 8823372036854775807, 8823372036854775807, 9123372036854775807, 9123372036854775807, 0, 9023372036854775807, 8923372036854775807, 9123372036854775807, 8823372036854775807, 9123372036854775807, 9123372036854775807, 9223372036854775807, 8823372036854775807, 8823372036854775807, 0]),
        w: Some(Int(&[9223372036854775807, 9223372036854775806, 9223372036854775805, 9223372036854775804, 9223372036854775803, 9223372036854775802, 9223372036854775801, 9223372036854775800, 9223372036854775799])),
        runs: &[
        Run {
            k: 1,
            given: &[5],
            build: &[2],
            pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: SwapOptimal, swaps: &[(5, 2, 6.55661629342369e+38)], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: SwapOptimal, swaps: &[(5, 2, 6.55661629342369e+38)], passes: 2 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.648850013792238e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: SwapOptimal, swaps: &[(5, 0, 6.6304032697185285e+38), (0, 2, 6.55661629342369e+38)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.6304032697185285e+38, td_int: None, status: Limit, swaps: &[(5, 0, 6.6304032697185285e+38)], passes: 1 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.648850013792238e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.648850013792238e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.55661629342369e+38, td_int: None, status: Optimal, swaps: &[], passes: 8 },
            evaluate: Out { medoids: &[5], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.648850013792238e+38, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[7, 0, 2, 3], &[3, 1], &[4]],
            clara: (0, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.565839665460545e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 6.565839665460545e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 2,
            given: &[1, 5],
            build: &[2, 7],
            pam: [Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: SwapOptimal, swaps: &[(5, 8, 5.6966870040844894e+38), (1, 2, 5.67824026001078e+38), (8, 7, 5.65979351593707e+38)], passes: 4 }, Out { medoids: &[1, 8], labels: &[1, 0, 1, 1, 1, 0, 1, 0, 1], td: 5.6966870040844894e+38, td_int: None, status: Limit, swaps: &[(5, 8, 5.6966870040844894e+38)], passes: 2 }, Out { medoids: &[1, 5], labels: &[0, 0, 1, 0, 1, 1, 1, 0, 0], td: 5.788920724453037e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: SwapOptimal, swaps: &[(1, 0, 5.7335804922319085e+38), (5, 2, 5.715133748158199e+38), (0, 3, 5.6874636320476346e+38), (3, 7, 5.65979351593707e+38)], passes: 2 }, Out { medoids: &[0, 5], labels: &[0, 0, 1, 0, 1, 1, 1, 0, 0], td: 5.7335804922319085e+38, td_int: None, status: Limit, swaps: &[(1, 0, 5.7335804922319085e+38)], passes: 1 }, Out { medoids: &[1, 5], labels: &[0, 0, 1, 0, 1, 1, 1, 0, 0], td: 5.788920724453037e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 5], labels: &[0, 0, 1, 0, 1, 1, 1, 0, 0], td: 5.788920724453037e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Optimal, swaps: &[], passes: 35 },
            evaluate: Out { medoids: &[1, 5], labels: &[0, 0, 1, 0, 1, 1, 1, 0, 0], td: 5.788920724453037e+38, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 7, 8, 2], &[0, 3, 5, 6, 1, 7, 2], &[5, 4, 6, 3]],
            clara: (1, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[2, 7], labels: &[1, 1, 0, 0, 0, 0, 1, 1, 0], td: 5.65979351593707e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.0, 1.0, 0.010842021724855044, 0.010842021724855044, 0.011333535476267474, 1.0, 0.011333535476267474, 0.021921719205583192, 0.010842021724855044], Some(0.23079053948140926)),
        },
        Run {
            k: 3,
            given: &[5, 4, 1],
            build: &[2, 7, 8],
            pam: [Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: SwapOptimal, swaps: &[(5, 2, 4.864427830855853e+38), (1, 7, 4.845981086782143e+38), (4, 8, 4.8367577147452885e+38)], passes: 4 }, Out { medoids: &[1, 2, 4], labels: &[2, 0, 1, 1, 2, 1, 0, 2, 1], td: 4.864427830855853e+38, td_int: None, status: Limit, swaps: &[(5, 2, 4.864427830855853e+38)], passes: 2 }, Out { medoids: &[1, 4, 5], labels: &[1, 0, 1, 1, 1, 2, 2, 1, 0], td: 4.928991435113836e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: SwapOptimal, swaps: &[(1, 0, 4.892097946966417e+38), (0, 2, 4.864427830855853e+38), (5, 3, 4.864427830855853e+38), (3, 7, 4.845981086782143e+38), (4, 8, 4.8367577147452885e+38)], passes: 2 }, Out { medoids: &[0, 4, 5], labels: &[0, 1, 1, 0, 1, 2, 2, 1, 0], td: 4.892097946966417e+38, td_int: None, status: Limit, swaps: &[(1, 0, 4.892097946966417e+38)], passes: 1 }, Out { medoids: &[1, 4, 5], labels: &[1, 0, 1, 1, 1, 2, 2, 1, 0], td: 4.928991435113836e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 4, 5], labels: &[1, 1, 0, 0, 1, 2, 2, 1, 0], td: 4.864427830855853e+38, td_int: None, status: Stable, swaps: &[], passes: 3 }, Out { medoids: &[4, 5, 8], labels: &[0, 0, 2, 0, 0, 1, 1, 0, 2], td: 4.882874574929562e+38, td_int: None, status: Limit, swaps: &[], passes: 2 }, Out { medoids: &[1, 4, 5], labels: &[1, 0, 1, 1, 1, 2, 2, 1, 0], td: 4.928991435113836e+38, td_int: None, status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[2, 7, 8], labels: &[1, 1, 0, 0, 2, 0, 1, 1, 2], td: 4.8367577147452885e+38, td_int: None, status: Optimal, swaps: &[], passes: 85 },
            evaluate: Out { medoids: &[1, 4, 5], labels: &[1, 0, 1, 1, 1, 2, 2, 1, 0], td: 4.928991435113836e+38, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 4, 0, 8], &[6, 3, 2, 8, 4, 1, 0], &[5, 0, 3, 6]],
            clara: (0, Out { medoids: &[0, 1, 8], labels: &[0, 1, 2, 0, 2, 1, 2, 1, 2], td: 4.864427830855853e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 8], labels: &[0, 1, 2, 0, 2, 1, 2, 1, 2], td: 4.864427830855853e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.022164662964480053, 1.0, 0.010960859602791596, 0.021921719205583192, 1.0, 1.0, 0.011333535476267474, 0.011206525917218962, 0.0], Some(0.34195414479626013)),
        },
        Run {
            k: 9,
            given: &[0, 3, 6, 5, 7, 8, 4, 1, 2],
            build: &[2, 7, 8, 0, 1, 3, 4, 5, 6],
            pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Optimal, swaps: &[], passes: 9 },
            evaluate: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[6, 2, 8, 7, 1, 4, 0, 3, 5], &[5, 2, 7, 4, 6, 1, 8, 0, 3], &[8, 3, 1, 5, 2, 7, 6, 0, 4]],
            clara: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        ],
    },
    Case {
        name: "the largest whole numbers, TD below 2^127",
        n: 9,
        d: Int(&[0, 9023372036854775807, 8723372036854775807, 8723372036854775807, 9123372036854775807, 8823372036854775807, 8723372036854775807, 8723372036854775807, 9223372036854775807, 9023372036854775807, 0, 9023372036854775807, 8823372036854775807, 9223372036854775807, 9223372036854775807, 9123372036854775807, 8823372036854775807, 8823372036854775807, 8723372036854775807, 9023372036854775807, 0, 8823372036854775807, 9223372036854775807, 9123372036854775807, 8923372036854775807, 8723372036854775807, 9023372036854775807, 8723372036854775807, 8823372036854775807, 8823372036854775807, 0, 9123372036854775807, 8823372036854775807, 8923372036854775807, 9223372036854775807, 8823372036854775807, 9123372036854775807, 9223372036854775807, 9223372036854775807, 9123372036854775807, 0, 8923372036854775807, 9223372036854775807, 9023372036854775807, 9123372036854775807, 8823372036854775807, 9223372036854775807, 9123372036854775807, 8823372036854775807, 8923372036854775807, 0, 8723372036854775807, 9223372036854775807, 9123372036854775807, 8723372036854775807, 9123372036854775807, 8923372036854775807, 8923372036854775807, 9223372036854775807, 8723372036854775807, 0, 8723372036854775807, 8923372036854775807, 8723372036854775807, 8823372036854775807, 8723372036854775807, 9223372036854775807, 9023372036854775807, 9223372036854775807, 8723372036854775807, 0, 8723372036854775807, 9223372036854775807, 8823372036854775807, 9023372036854775807, 8823372036854775807, 9123372036854775807, 9123372036854775807, 8923372036854775807, 8723372036854775807, 0]),
        w: Some(Int(&[230584300921369395, 230584300921369396, 230584300921369397, 230584300921369398, 230584300921369399, 230584300921369400, 230584300921369401, 230584300921369402, 230584300921369403])),
        runs: &[
        Run {
            k: 1,
            given: &[4],
            build: &[0],
            pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[(4, 0, 1.6391540733559227e+37)], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[(4, 0, 1.6391540733559227e+37)], passes: 2 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6829650905309829e+37, td_int: Some(16829650905309827931714565884602639944), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[(4, 0, 1.6391540733559227e+37)], passes: 1 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: SwapOptimal, swaps: &[(4, 0, 1.6391540733559227e+37)], passes: 1 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6829650905309829e+37, td_int: Some(16829650905309827931714565884602639944), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6829650905309829e+37, td_int: Some(16829650905309827931714565884602639944), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6391540733559227e+37, td_int: Some(16391540733559226110508054032021743172), status: Optimal, swaps: &[], passes: 8 },
            evaluate: Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.6829650905309829e+37, td_int: Some(16829650905309827931714565884602639944), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[2, 8], &[3, 6, 1], &[2, 3]],
            clara: (1, Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.64376575937435e+37, td_int: Some(16437657593743499964837937921457415751), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (1, Out { medoids: &[3], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.64376575937435e+37, td_int: Some(16437657593743499964837937921457415751), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 2,
            given: &[8, 1],
            build: &[0, 7],
            pam: [Out { medoids: &[5, 7], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 1], td: 1.4172542219934812e+37, td_int: Some(14172542219934812848056757001608206723), status: SwapOptimal, swaps: &[(0, 5, 1.4172542219934812e+37)], passes: 2 }, Out { medoids: &[5, 7], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 1], td: 1.4172542219934812e+37, td_int: Some(14172542219934812848056757001608206723), status: SwapOptimal, swaps: &[(1, 0, 1.4218659080119086e+37), (8, 7, 1.419560065002695e+37), (0, 5, 1.4172542219934812e+37)], passes: 4 }, Out { medoids: &[0, 8], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 1], td: 1.4218659080119086e+37, td_int: Some(14218659080119086762950245149027309951), status: Limit, swaps: &[(1, 0, 1.4218659080119086e+37)], passes: 2 }, Out { medoids: &[1, 8], labels: &[0, 0, 0, 0, 1, 1, 1, 1, 1], td: 1.4472301811132592e+37, td_int: Some(14472301811132593092226873112172534144), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[5, 7], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 1], td: 1.4172542219934812e+37, td_int: Some(14172542219934812848056757001608206723), status: SwapOptimal, swaps: &[(0, 3, 1.4195600650026949e+37), (3, 5, 1.4172542219934812e+37)], passes: 2 }, Out { medoids: &[5, 7], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 1], td: 1.4172542219934812e+37, td_int: Some(14172542219934812848056757001608206723), status: SwapOptimal, swaps: &[(1, 0, 1.4218659080119086e+37), (8, 7, 1.419560065002695e+37), (0, 3, 1.4195600650026949e+37), (3, 5, 1.4172542219934812e+37)], passes: 3 }, Out { medoids: &[0, 8], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 1], td: 1.4218659080119086e+37, td_int: Some(14218659080119086762950245149027309951), status: Limit, swaps: &[(1, 0, 1.4218659080119086e+37)], passes: 1 }, Out { medoids: &[1, 8], labels: &[0, 0, 0, 0, 1, 1, 1, 1, 1], td: 1.4472301811132592e+37, td_int: Some(14472301811132593092226873112172534144), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 7], labels: &[0, 1, 0, 0, 1, 0, 0, 1, 1], td: 1.419560065002695e+37, td_int: Some(14195600650026949831773617185882085758), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[3, 6], labels: &[0, 0, 0, 0, 0, 1, 1, 1, 0], td: 1.4241717510211223e+37, td_int: Some(14241717510211223694226873112172534144), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[3, 6], labels: &[0, 0, 0, 0, 0, 1, 1, 1, 0], td: 1.4241717510211223e+37, td_int: Some(14241717510211223694226873112172534144), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 8], labels: &[0, 0, 0, 0, 1, 1, 1, 1, 1], td: 1.4472301811132592e+37, td_int: Some(14472301811132593092226873112172534144), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[5, 7], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 1], td: 1.4172542219934812e+37, td_int: Some(14172542219934812848056757001608206723), status: Optimal, swaps: &[], passes: 35 },
            evaluate: Out { medoids: &[1, 8], labels: &[0, 0, 0, 0, 1, 1, 1, 1, 1], td: 1.4472301811132592e+37, td_int: Some(14472301811132593092226873112172534144), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[2, 3, 7, 8, 0, 6, 4], &[1, 8, 6], &[5, 4, 3, 0, 7, 2]],
            clara: (0, Out { medoids: &[3, 7], labels: &[0, 0, 1, 0, 1, 0, 1, 1, 1], td: 1.4195600650026949e+37, td_int: Some(14195600650026949805603501075317758337), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[3, 7], labels: &[0, 0, 1, 0, 1, 0, 1, 1, 1], td: 1.4195600650026949e+37, td_int: Some(14195600650026949805603501075317758337), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.02168404344971009, 1.0, 0.0, 0.0, 0.010842021724855044, 0.010842021724855044, 0.021921719205583192, 0.011333535476267474, 1.0], Some(0.23073592684236344)),
        },
        Run {
            k: 3,
            given: &[2, 3, 1],
            build: &[0, 7, 4],
            pam: [Out { medoids: &[4, 5, 7], labels: &[2, 2, 2, 1, 0, 1, 1, 2, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358236292436266032876730), status: SwapOptimal, swaps: &[(0, 5, 1.2114952716955358e+37)], passes: 2 }, Out { medoids: &[4, 5, 7], labels: &[2, 2, 2, 1, 0, 1, 1, 2, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358236292436266032876730), status: SwapOptimal, swaps: &[(2, 7, 1.2161069577139631e+37), (1, 4, 1.2114952716955358e+37), (3, 5, 1.2114952716955358e+37)], passes: 4 }, Out { medoids: &[1, 3, 7], labels: &[1, 0, 2, 1, 2, 1, 2, 2, 2], td: 1.2161069577139631e+37, td_int: Some(12161069577139632160209296450306755765), status: Limit, swaps: &[(2, 7, 1.2161069577139631e+37)], passes: 2 }, Out { medoids: &[1, 2, 3], labels: &[1, 0, 1, 2, 2, 2, 1, 1, 0], td: 1.225330329750818e+37, td_int: Some(12253303297508179964226156634580634800), status: Limit, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[4, 5, 7], labels: &[2, 2, 2, 1, 0, 1, 1, 2, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358236292436266032876730), status: SwapOptimal, swaps: &[(0, 3, 1.2114952716955358e+37), (3, 5, 1.2114952716955358e+37)], passes: 2 }, Out { medoids: &[0, 4, 8], labels: &[0, 2, 0, 0, 1, 0, 0, 0, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358271385924413451979958), status: SwapOptimal, swaps: &[(2, 0, 1.2207186437323905e+37), (3, 4, 1.2114952716955358e+37), (1, 7, 1.2114952716955358e+37), (7, 8, 1.2114952716955358e+37)], passes: 2 }, Out { medoids: &[0, 1, 3], labels: &[0, 1, 0, 2, 0, 0, 0, 0, 1], td: 1.2207186437323905e+37, td_int: Some(12207186437323906101472900708290186414), status: Limit, swaps: &[(2, 0, 1.2207186437323905e+37)], passes: 1 }, Out { medoids: &[1, 2, 3], labels: &[1, 0, 1, 2, 2, 2, 1, 1, 0], td: 1.225330329750818e+37, td_int: Some(12253303297508179964226156634580634800), status: Limit, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 4, 8], labels: &[0, 2, 0, 0, 1, 0, 0, 0, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358271385924413451979958), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[5, 7, 8], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 2], td: 1.2161069577139631e+37, td_int: Some(12161069577139632081198948118613773502), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[5, 7, 8], labels: &[1, 1, 1, 0, 0, 0, 0, 1, 2], td: 1.2161069577139631e+37, td_int: Some(12161069577139632081198948118613773502), status: Stable, swaps: &[], passes: 2 }, Out { medoids: &[1, 2, 3], labels: &[1, 0, 1, 2, 2, 2, 1, 1, 0], td: 1.225330329750818e+37, td_int: Some(12253303297508179964226156634580634800), status: Limit, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[4, 5, 7], labels: &[2, 2, 2, 1, 0, 1, 1, 2, 2], td: 1.2114952716955358e+37, td_int: Some(12114952716955358236292436266032876730), status: Optimal, swaps: &[], passes: 84 },
            evaluate: Out { medoids: &[1, 2, 3], labels: &[1, 0, 1, 2, 2, 2, 1, 1, 0], td: 1.225330329750818e+37, td_int: Some(12253303297508179964226156634580634800), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[1, 7, 8, 5, 6], &[4, 8, 2, 6, 0, 5, 3], &[3, 6, 0, 7, 1]],
            clara: (1, Out { medoids: &[3, 4, 6], labels: &[0, 0, 0, 0, 1, 2, 2, 2, 0], td: 1.2138011147047495e+37, td_int: Some(12138011147047495202662552376597204151), status: Evaluated, swaps: &[(5, 6, 8.092007431364997e+36)], passes: 2 }),
            clara_0: (0, Out { medoids: &[1, 6, 7], labels: &[1, 0, 2, 0, 2, 1, 1, 2, 2], td: 1.2161069577139631e+37, td_int: Some(12161069577139632133839180339742428344), status: Limit, swaps: &[], passes: 1 }),
            gap: (&[0.0, 1.0, 1.0, 1.0, 0.010842021724855044, 0.03288257880837479, 0.0, 0.011333535476267474, 0.0], Some(0.33945090400105526)),
        },
        Run {
            k: 9,
            given: &[3, 7, 5, 8, 1, 2, 6, 0, 4],
            build: &[0, 7, 4, 6, 1, 8, 5, 3, 2],
            pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Optimal, swaps: &[], passes: 9 },
            evaluate: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[8, 5, 4, 2, 1, 3, 6, 0, 7], &[8, 7, 1, 5, 2, 6, 0, 3, 4], &[0, 8, 2, 4, 7, 1, 3, 6, 5]],
            clara: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        ],
    },
    Case {
        name: "powers of two, TD is 2^127 for k = 1",
        n: 9,
        d: Int(&[0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 0]),
        w: Some(Int(&[4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904, 4611686018427387904])),
        runs: &[
        Run {
            k: 1,
            given: &[7],
            build: &[0],
            pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Optimal, swaps: &[], passes: 8 },
            evaluate: Out { medoids: &[7], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[4, 7, 6], &[0, 6, 8, 5, 4], &[3, 2, 8, 6, 0, 4]],
            clara: (0, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[4], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 1.7014118346046923e+38, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        Run {
            k: 2,
            given: &[0, 1],
            build: &[0, 1],
            pam: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Optimal, swaps: &[], passes: 35 },
            evaluate: Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 1, 5, 6, 8, 2], &[4, 1, 5], &[3, 1]],
            clara: (0, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1], labels: &[0, 1, 0, 0, 0, 0, 0, 0, 0], td: 1.4887353552791058e+38, td_int: Some(148873535527910577765226390751398592512), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], Some(0.2222222222222222)),
        },
        Run {
            k: 3,
            given: &[2, 3, 5],
            build: &[0, 1, 2],
            pam: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 0, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 0, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 0, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 0, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Optimal, swaps: &[], passes: 83 },
            evaluate: Out { medoids: &[2, 3, 5], labels: &[0, 0, 0, 1, 0, 2, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 8, 5, 3, 7, 2, 4, 6], &[6, 0, 5, 3, 2, 8, 1, 7], &[5, 3, 8, 6, 0, 7, 2, 1]],
            clara: (0, Out { medoids: &[0, 2, 3], labels: &[0, 0, 1, 2, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 2, 3], labels: &[0, 0, 1, 2, 0, 0, 0, 0, 0], td: 1.2760588759535192e+38, td_int: Some(127605887595351923798765477786913079296), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.0, 0.0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0], Some(0.3333333333333333)),
        },
        Run {
            k: 9,
            given: &[6, 1, 5, 0, 3, 4, 7, 8, 2],
            build: &[0, 1, 2, 3, 4, 5, 6, 7, 8],
            pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Optimal, swaps: &[], passes: 9 },
            evaluate: Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[3, 8, 4, 0, 1, 2, 6, 5, 7], &[8, 1, 6, 3, 4, 5, 2, 7, 0], &[8, 4, 2, 3, 0, 6, 7, 5, 1]],
            clara: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 2, 3, 4, 5, 6, 7, 8], labels: &[0, 1, 2, 3, 4, 5, 6, 7, 8], td: 0.0, td_int: Some(0), status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Some(1.0)),
        },
        ],
    },
    Case {
        name: "all weights 0",
        n: 5,
        d: Int(&[0, 9, 8, 5, 3, 9, 0, 8, 2, 5, 8, 8, 0, 7, 9, 5, 2, 7, 0, 4, 3, 5, 9, 4, 0]),
        w: Some(Float(&[0.0, 0.0, 0.0, 0.0, 0.0])),
        runs: &[
        Run {
            k: 1,
            given: &[2],
            build: &[0],
            pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Optimal, swaps: &[], passes: 1 },
            evaluate: Out { medoids: &[2], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[0, 1, 3], &[3, 1, 0, 4, 2], &[3, 1, 0]],
            clara: (0, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0], labels: &[0, 0, 0, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 1.0, 1.0, 1.0, 1.0], None),
        },
        Run {
            k: 2,
            given: &[0, 2],
            build: &[0, 1],
            pam: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 1, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 1, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1], labels: &[0, 1, 0, 1, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1], labels: &[0, 1, 0, 1, 0], td: 0.0, td_int: None, status: Optimal, swaps: &[], passes: 2 },
            evaluate: Out { medoids: &[0, 2], labels: &[0, 1, 1, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[3, 2, 4, 1], &[4, 2, 1], &[0, 3]],
            clara: (0, Out { medoids: &[1, 2], labels: &[1, 0, 1, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[1, 2], labels: &[1, 0, 1, 0, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[1.0, 0.1111111111111111, 1.0, 0.2857142857142857, 0.6666666666666666], None),
        },
        Run {
            k: 3,
            given: &[3, 4, 2],
            build: &[0, 1, 2],
            pam: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            faster_pam: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: SwapOptimal, swaps: &[], passes: 1 }],
            alternate: [Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }, Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: Stable, swaps: &[], passes: 1 }],
            exact: Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: Optimal, swaps: &[], passes: 3 },
            evaluate: Out { medoids: &[2, 3, 4], labels: &[2, 1, 0, 1, 2], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 0 },
            samples: &[&[4, 0, 3, 1, 2], &[3, 0, 2, 1], &[1, 0, 4, 3, 2]],
            clara: (0, Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            clara_0: (0, Out { medoids: &[0, 1, 2], labels: &[0, 1, 2, 1, 0], td: 0.0, td_int: None, status: Evaluated, swaps: &[], passes: 1 }),
            gap: (&[0.4, 0.6, 1.0, 1.0, 1.0], None),
        },
        ],
    },
];

/// The only optimal set of each (looked for among all of them), but for the last three, where only TD is compared.
pub const LINES: &[Line] = &[
    Line { name: "whole numbers", x: Int(&[3, -7, 12, 0, 25, 14, -9, 40, 31]), w: None, k: 3, only: true, out: Out { medoids: &[1, 2, 8], labels: &[1, 0, 1, 0, 2, 1, 0, 2, 2], td: 35.0, td_int: Some(35), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "whole numbers, k = 1", x: Int(&[3, -7, 12, 0, 25, 14, -9, 40, 31]), w: None, k: 1, only: true, out: Out { medoids: &[2], labels: &[0, 0, 0, 0, 0, 0, 0, 0, 0], td: 123.0, td_int: Some(123), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "whole weights", x: Int(&[3, -7, 12, 0, 25, 14, -9, 40, 31, 5]), w: Some(Int(&[2, 1, 9, 1, 3, 1, 4, 2, 8, 1])), k: 3, only: true, out: Out { medoids: &[2, 6, 8], labels: &[0, 1, 0, 1, 2, 0, 1, 2, 2, 0], td: 74.0, td_int: Some(74), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "a point half way: the smaller index serves", x: Int(&[10, 5, 0]), w: Some(Int(&[9, 1, 9])), k: 2, only: true, out: Out { medoids: &[0, 2], labels: &[0, 0, 1], td: 5.0, td_int: Some(5), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "a point half way, the other order", x: Int(&[0, 5, 10]), w: Some(Int(&[9, 1, 9])), k: 2, only: true, out: Out { medoids: &[0, 2], labels: &[0, 0, 1], td: 5.0, td_int: Some(5), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "doubles and weights", x: Float(&[-0.12896396265408483, -0.35400935618042495, 0.22207966885591235, -0.049087398436427954, 0.4736244281672122, 0.5606459427448971, -0.5842894045663491, -0.35529194589290825, -0.8277941429894915, 0.32265601588828496, 0.48655131359758497]), w: Some(Float(&[0.08592519726432035, 0.6672892748838775, 0.014025448480749603, 0.28423135146832557, 0.5592039660670506, 0.35552775025541217, 0.256190499244938, 0.9625953626390954, 0.5391082237472213, 0.4393550276213567, 0.907866805226491])), k: 4, only: true, out: Out { medoids: &[3, 7, 8, 10], labels: &[0, 1, 3, 0, 3, 3, 1, 1, 2, 3, 3], td: 0.17567526004812092, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "dates in ms", x: Float(&[1700000000686.1511, 1700000000113.9233, 1700000000792.4048, 1700000000446.502, 1700000000688.0525, 1700000000975.7166, 1700000000368.5718, 1700000000298.8042, 1700000000091.0652, 1700000000274.7769]), w: Some(Float(&[0.8503042597248411, 0.6853994908546157, 0.7273987216521383, 0.23986725724234859, 0.3886605005584707, 0.9167621438561147, 0.09315352214046191, 0.29852019891352877, 0.9561251630777164, 0.055981820384193304])), k: 3, only: true, out: Out { medoids: &[1, 4, 5], labels: &[1, 0, 1, 1, 1, 2, 0, 0, 0, 0], td: 245.23473026957242, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "extremes, TD above 2^127", x: Int(&[-9223372036854775808, 9223372036854775807, 0, 4611686018427387904, 5]), w: Some(Int(&[9223372036854775807, 9223372036854775806, 9223372036854775805, 9223372036854775804, 9223372036854775803])), k: 1, only: true, out: Out { medoids: &[4], labels: &[0, 0, 0, 0, 0], td: 2.1267647932558654e+38, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "range of doubles", x: Float(&[1.7e+308, -1.7e+308, 5e-324, 1e-300, 3.0, -2.0]), w: Some(Float(&[1.0, 2.0, 0.5, 3.0, 1e-05, 7.0])), k: 3, only: true, out: Out { medoids: &[0, 1, 5], labels: &[0, 1, 2, 2, 2, 2], td: 7.00005, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "TD above the largest double", x: Float(&[1.7e+308, -1.7e+308, 1.6e+308]), w: None, k: 1, only: true, out: Out { medoids: &[2], labels: &[0, 0, 0], td: f64::INFINITY, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "subnormal TD", x: Float(&[0.0, 1.5e-323, 5e-323, 9e-323]), w: Some(Float(&[0.3, 0.7, 0.9, 0.2])), k: 1, only: true, out: Out { medoids: &[2], labels: &[0, 0, 0, 0], td: 4.4e-323, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "subnormal TD, k = 2", x: Float(&[0.0, 1.5e-323, 5e-323, 9e-323]), w: Some(Float(&[0.3, 0.7, 0.9, 0.2])), k: 2, only: true, out: Out { medoids: &[1, 2], labels: &[0, 0, 1, 1], td: 1.5e-323, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "whole numbers given as doubles: no exact TD", x: Float(&[1.0, 2.0, 4.0, 9.0]), w: None, k: 2, only: true, out: Out { medoids: &[1, 3], labels: &[0, 0, 0, 1], td: 3.0, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "k = n", x: Int(&[4, 1, 3]), w: None, k: 3, only: true, out: Out { medoids: &[0, 1, 2], labels: &[0, 1, 2], td: 0.0, td_int: Some(0), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "40 whole numbers", x: Int(&[189, 292, 389, 123, 173, 234, 7, 59, 262, 350, 100, 278, 182, 73, 367, 184, 86, 210, 121, 291, 184, 217, 234, 23, 291, 25, 328, 119, 154, 79, 245, 89, 247, 201, 199, 344, 57, 34, 182, 80]), w: Some(Int(&[3, 5, 4, 5, 2, 2, 3, 2, 4, 4, 4, 4, 2, 5, 2, 0, 0, 3, 4, 5, 1, 4, 4, 5, 1, 0, 3, 3, 1, 3, 2, 3, 3, 2, 5, 3, 5, 4, 5, 0])), k: 6, only: false, out: Out { medoids: &[9, 11, 13, 18, 23, 34], labels: &[5, 1, 0, 3, 5, 5, 4, 2, 1, 0, 3, 1, 5, 2, 0, 5, 2, 5, 3, 1, 5, 5, 5, 4, 1, 4, 0, 3, 3, 2, 1, 2, 1, 5, 5, 0, 2, 4, 5, 2], td: 1579.0, td_int: Some(1579), status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "40 doubles", x: Float(&[0.3625392714286943, 0.03959484393222136, 0.18195968035490578, 0.6818419601551149, 0.0016557685839703388, 0.0006175298905491356, 0.23659365203813257, 0.007374635526626809, 0.34749486529197204, 0.27797691026145704, 0.2171139191089762, 0.6558070258900776, 0.06493144647293819, 0.04711542790410015, 0.09492198367907927, 0.3836927475145322, 5.2315668670191045e-05, 0.00016239673645878987, 0.0003339911732464093, 0.040597743319470844, 0.1862162839333471, 0.5931223193831143, 4.104282017168542e-05, 0.059906273827412274, 0.17922940951903907, 0.19362725887515989, 0.4337809839112775, 0.06425095549891642, 0.004094425682106288, 0.8120930544269487, 0.4989356382284442, 0.02704295090896888, 0.024570122849934792, 0.15739212517297982, 0.012997444152040676, 0.016972861422961127, 0.9917740574450665, 0.39120120552378945, 0.10270758653514518, 0.012653839235416285]), w: None, k: 5, only: false, out: Out { medoids: &[3, 15, 20, 34, 36], labels: &[1, 3, 2, 0, 3, 3, 2, 3, 1, 2, 2, 0, 3, 3, 3, 1, 3, 3, 3, 3, 2, 0, 3, 3, 2, 2, 1, 3, 3, 0, 1, 3, 3, 2, 3, 3, 4, 1, 2, 3], td: 1.2191407717855869, td_int: None, status: Optimal, swaps: &[], passes: 0 } },
    Line { name: "the same place three times", x: Int(&[2, 2, 2, 9]), w: None, k: 2, only: false, out: Out { medoids: &[0, 3], labels: &[0, 0, 0, 1], td: 0.0, td_int: Some(0), status: Optimal, swaps: &[], passes: 0 } },
];

/// d, points, then Euclidean, squared Euclidean, Manhattan and Chebyshev distances above the diagonal, row by row; infinity: refused.
pub const POINTS: &[(usize, &[f64], [&[f64]; 4])] = &[
    (2, &[0.0, 0.0, 3.0, 4.0, -5.0, 12.0], [&[5.0, 13.0, 11.313708498984761], &[25.0, 169.0, 128.0], &[7.0, 17.0, 16.0], &[4.0, 12.0, 8.0]]),
    (3, &[2.8020820182544135, 1.5535549058002136, -2.7265477931994733, -2.0085216091395575, -2.281912460075705, -2.9905532934793553, -1.93523606853584, 0.14265856760158702, -0.48018602518245856, 0.9452774573274212, 0.48592302922257957, -0.8715123636357269], [&[6.158117900687938, 5.429452304365597, 2.833499152338097, 3.490825011433561, 4.569045489293449, 2.927170129401499], &[37.92241607877322, 29.47895232538089, 8.028717446300714, 12.18585926045012, 20.876176683232817, 8.56832496646039], &[8.910076493549772, 8.394576193005895, 4.779471867068373, 5.008223836577906, 7.840675485608891, 3.615104325937522], &[4.810603627393971, 4.737318086790253, 1.8568045609269923, 2.5103672682968967, 2.9537990664669787, 2.880513525863261]]),
    (1, &[1700000000000.0, 1700000000000.25, 1699999999997.0], [&[0.25, 3.0, 3.25], &[0.0625, 9.0, 10.5625], &[0.25, 3.0, 3.25], &[0.25, 3.0, 3.25]]),
    (2, &[0.0, 0.0, 3e+200, 4e+200, -1e+153, 1e+152], [&[4.9999999999999995e+200, 1.004987562112089e+153, 5e+200], &[f64::INFINITY, 1.01e+306, f64::INFINITY], &[7e+200, 1.1e+153, 7e+200], &[4e+200, 1e+153, 4e+200]]),
    (2, &[0.0, 0.0, 3e-200, 4e-200, -1e-150, 2e-151], [&[5e-200, 1.019803902718557e-150, 1.019803902718557e-150], &[0.0, 1.0400000000000001e-300, 1.0400000000000001e-300], &[6.999999999999999e-200, 1.2e-150, 1.1999999999999999e-150], &[4e-200, 1e-150, 1e-150]]),
    (2, &[0.0, 0.0, 3e-322, 4e-322, 1e-310, 0.0], [&[5e-322, 1e-310, 9.99999999997e-311], &[0.0, 0.0, 0.0], &[7e-322, 1e-310, 1.000000000001e-310], &[4e-322, 1e-310, 9.99999999997e-311]]),
    (3, &[0.0, 0.0, 0.0, 3.1e-158, -4.7e-159, 2.2e-158, 1.3e-158, 5.9e-158, -3.3e-159], [&[3.8302610877066856e-158, 6.050528902501004e-158, 7.086451862533182e-158], &[1.46709e-315, 3.66089e-315, 5.02178e-315], &[5.77e-158, 7.53e-158, 1.0700000000000001e-157], &[3.1e-158, 5.9e-158, 6.3700000000000005e-158]]),
    (1, &[1.7e+308, -1.7e+308], [&[f64::INFINITY], &[f64::INFINITY], &[f64::INFINITY], &[f64::INFINITY]]),
];

fn never() -> impl FnMut() -> bool {
    || false
}

fn same(c: &Clustering, o: &Out, what: &str) {
    assert_eq!(c.medoids, o.medoids, "medoids, {what}");
    assert_eq!(c.labels, o.labels, "labels, {what}");
    assert_eq!(c.td.to_bits(), o.td.to_bits(), "td {} {}, {what}", c.td, o.td);
    assert_eq!(c.td_int, o.td_int, "td_int, {what}");
    assert_eq!(c.status, o.status, "status, {what}");
    let swaps: Vec<_> = c.swaps.iter().map(|s| (s.removed, s.added, s.td)).collect();
    assert_eq!(swaps, o.swaps, "swaps, {what}");
    assert_eq!(c.passes, o.passes, "passes, {what}");
}

/// Relative difference at most `units` of 2^-53, and `slack` smallest subnormals.
fn near(a: f64, b: f64, units: f64, slack: f64) -> bool {
    a == b || (a - b).abs() <= units * f64::EPSILON / 2.0 * b.abs() + slack * f64::from_bits(1)
}

fn each(f: impl Fn(&Problem, &Run, &str)) {
    for c in CASES {
        let p = Problem::new(c.d, c.n, c.w, &mut never()).unwrap();
        assert_eq!(p.points(), c.n);
        for r in c.runs {
            f(&p, r, &format!("k = {}, {}", r.k, c.name));
        }
    }
}
fn starts(r: &Run) -> [(Start<'_>, u64); 4] {
    [(Start::Build(r.k), 99), (Start::Given(r.given), 99), (Start::Given(r.given), 1), (Start::Given(r.given), 0)]
}

#[test]
fn build_and_evaluate() {
    each(|p, r, what| {
        assert_eq!(p.build(r.k, &mut never()).unwrap(), r.build, "build, {what}");
        same(&p.evaluate(r.given, &mut never()).unwrap(), &r.evaluate, what);
    });
}

#[test]
fn swaps() {
    each(|p, r, what| {
        for (q, (s, max)) in starts(r).into_iter().enumerate() {
            same(&p.pam(s, max, &mut never()).unwrap(), &r.pam[q], &format!("pam {q}, {what}"));
            same(&p.fast_pam1(s, max, &mut never()).unwrap(), &r.pam[q], &format!("fast_pam1 {q}, {what}"));
            same(&p.faster_pam(s, max, &mut never()).unwrap(), &r.faster_pam[q], &format!("faster_pam {q}, {what}"));
        }
    });
    // without a limit (last, so that a fault that makes the swaps go on for ever is seen above)
    each(|p, r, what| {
        let s = Start::Given(r.given);
        same(&p.pam(s, u64::MAX, &mut never()).unwrap(), &r.pam[1], what);
        same(&p.fast_pam1(s, u64::MAX, &mut never()).unwrap(), &r.pam[1], what);
        same(&p.faster_pam(s, u64::MAX, &mut never()).unwrap(), &r.faster_pam[1], what);
        same(&p.alternate(s, u64::MAX, &mut never()).unwrap(), &r.alternate[1], what);
    });
}

#[test]
fn alternation() {
    each(|p, r, what| {
        for (q, (s, max)) in starts(r).into_iter().enumerate() {
            same(&p.alternate(s, max, &mut never()).unwrap(), &r.alternate[q], &format!("alternate {q}, {what}"));
        }
    });
}

#[test]
fn optimum() {
    each(|p, r, what| {
        same(&p.exact(r.k, u64::MAX, &mut never()).unwrap(), &r.exact, what);
        same(&p.exact(r.k, r.exact.passes, &mut never()).unwrap(), &r.exact, what);
        assert_eq!(p.exact(r.k, r.exact.passes - 1, &mut never()), Err(Error::NodeLimit), "{what}");
    });
}

#[test]
fn samples() {
    each(|p, r, what| {
        let samples: Vec<Vec<usize>> = r.samples.iter().map(|s| s.to_vec()).collect();
        for (max, want) in [(99, &r.clara), (0, &r.clara_0)] {
            let (number, c) = p.clara(r.k, &samples, max, &mut never()).unwrap();
            assert_eq!(number, want.0, "sample, {what}");
            same(&c, &want.1, &format!("clara, {what}"));
        }
    });
}

/// To the error that SPEC.md states, and half a unit for the rounding of the number here.
#[test]
fn gaps() {
    each(|p, r, what| {
        let g = p.gap(r.given, &mut never()).unwrap();
        assert_eq!(g.values.len(), r.gap.0.len());
        for (i, (&a, &b)) in g.values.iter().zip(r.gap.0).enumerate() {
            assert!(near(a, b, 5.0, 0.0), "value {i}: {a} {b}, {what}");
        }
        match (g.mean, r.gap.1) {
            (Some(a), Some(b)) => assert!(near(a, b, 2.0 * p.points() as f64 + 11.0, 0.0), "mean {a} {b}, {what}"),
            (a, b) => assert_eq!(a, b, "mean, {what}"),
        }
    });
}

/// By hand: the gaps are 1, 1, 0, so the mean is w0 / (w0 + 1), which is w0 to the last bit; weights far apart must not become 0.
#[test]
fn mean_with_a_tiny_weight() {
    for tiny in [1e-200, 1e-300, 1e-310, 5e-324] {
        let p = Problem::new(Float(&[0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 3.0, 3.0, 0.0]), 3, Some(Float(&[tiny, 0.0, 1.0])), &mut never()).unwrap();
        let g = p.gap(&[0, 1], &mut never()).unwrap();
        assert_eq!(g.values, [1.0, 1.0, 0.0]);
        assert!(near(g.mean.unwrap(), tiny, 16.0, 2.0), "{:?} {tiny}", g.mean);
    }
}

#[test]
fn lines() {
    for l in LINES {
        let c = line(l.x, l.w, l.k, &mut never()).unwrap();
        if l.only {
            same(&c, &l.out, l.name);
        } else {
            assert_eq!((c.td.to_bits(), c.td_int, c.status, c.passes, c.swaps.len()), (l.out.td.to_bits(), l.out.td_int, Optimal, 0, 0), "{}", l.name);
        }
    }
}

#[test]
fn metrics() {
    let all = [Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan, Metric::Chebyshev];
    for &(d, x, want) in POINTS {
        let n = x.len() / d;
        for (m, want) in all.into_iter().zip(want) {
            let o = distances(x, d, m, &mut never());
            if want.contains(&f64::INFINITY) {
                assert_eq!(o, Err(Error::Overflow), "{m:?} {x:?}");
                continue;
            }
            let (o, mut w) = (o.unwrap(), want.iter());
            assert_eq!(o.len(), n * n);
            for i in 0..n {
                assert_eq!(o[i * n + i].to_bits(), 0);
                for j in i + 1..n {
                    let (a, b) = (o[i * n + j], *w.next().unwrap());
                    assert_eq!(a.to_bits(), o[j * n + i].to_bits());
                    let units = if m == Metric::Chebyshev { 1.5 } else { d as f64 + 4.5 };
                    assert!(near(a, b, units, d as f64 + 1.0), "{m:?}: {a:e} {b:e}, {x:?}");
                }
            }
        }
    }
}

/// The limits, the small helpers and the texts of the errors.
#[test]
fn the_rest_of_the_surface() {
    assert_eq!((Int(&[1, 2]).len(), Float(&[1.0]).len()), (2, 1));
    assert_eq!((Int(&[]).is_empty(), Float(&[]).is_empty(), Int(&[1]).is_empty(), Float(&[0.0]).is_empty()), (true, true, false, false));
    let all = [
        (Error::BadShape, "BadShape"), (Error::BadK, "BadK"), (Error::NotFinite, "NotFinite"), (Error::Negative, "Negative"), (Error::Diagonal, "Diagonal"),
        (Error::BadIndex, "BadIndex"), (Error::Repeated, "Repeated"), (Error::BadSample, "BadSample"), (Error::TooLarge, "TooLarge"), (Error::Overflow, "Overflow"),
        (Error::NodeLimit, "NodeLimit"), (Error::OutOfMemory, "OutOfMemory"), (Error::Cancelled, "Cancelled"),
    ];
    for (e, s) in all {
        assert_eq!(e.to_string(), s);
    }
}

/// No size is refused for being large: `exact` above 1000 points, `line` above a million and above 2^28 cells (stopped at
/// the first poll: past the checks), `distances` above 20000 points.
#[test]
fn large_sizes() {
    let n = 1001;
    let zeros = vec![0i64; n * n];
    let p = Problem::new(Int(&zeros), n, None, &mut never()).unwrap();
    let c = p.exact(1, 1, &mut never()).unwrap();
    assert_eq!((c.medoids, c.td_int, c.passes), (vec![0], Some(0), 1));
    let x: Vec<i64> = (0..1_000_001).collect();
    let c = line(Int(&x), None, 1, &mut never()).unwrap();
    assert_eq!((c.medoids, c.td_int), (vec![500_000], Some(500_000 * 500_001)));
    assert_eq!(line(Int(&x), None, 300, &mut || true).err(), Some(Error::Cancelled));
    assert_eq!(distances(&vec![0.0; 20_001], 1, Metric::Euclidean, &mut || true), Err(Error::Cancelled));
}

/// A list of swaps that is cut short changes nothing but the list.
#[test]
fn fewer_swaps_listed() {
    let x: Vec<f64> = (0..300).map(|i| (i * i * 7919 % 10007) as f64).collect();
    let d = distances(&x, 1, Metric::Euclidean, &mut never()).unwrap();
    let full = Problem::new(Float(&d), 300, None, &mut never()).unwrap();
    let start = Start::Given(&[0, 1, 2, 3, 4, 5]);
    for most in [0, 1, 3] {
        let short = full.clone().list_swaps(most);
        for max in [0, 2, u64::MAX] {
            for (mut a, b) in [(full.faster_pam(start, max, &mut never()).unwrap(), short.faster_pam(start, max, &mut never()).unwrap()), (full.fast_pam1(start, max, &mut never()).unwrap(), short.fast_pam1(start, max, &mut never()).unwrap())] {
                assert_eq!(a.swaps.len() as u64, a.swapped);
                assert!(a.swapped == max || (max > 3 && a.swapped > 3));
                a.swaps.truncate(most);
                assert_eq!(a, b);
            }
        }
    }
}

/// Wide sums are polled by the work they are: at least once for 2^19 words added.
#[test]
fn polls_of_wide_sums() {
    let n = 200;
    // half of the entries near 1e292, half near 1e-288: 4352 bits
    let d: Vec<f64> = (0..n * n).map(|p| if p % (n + 1) == 0 { 0.0 } else if (p / n + p % n) % 2 == 0 { 1e292 } else { 1e-288 }).collect();
    let p = Problem::new(Float(&d), n, None, &mut never()).unwrap();
    let mut polls = 0;
    p.build(20, &mut || { polls += 1; false }).unwrap();
    assert!(polls >= 20 * n * n * 68 >> 19, "{polls} polls");
}

/// Every function polls often enough on 600 points, and stops at the first, the middle and the last poll.
#[test]
fn stopping() {
    fn all<T>(name: &str, at_least: usize, f: impl Fn(&mut dyn FnMut() -> bool) -> Result<T, Error>) {
        let mut polls = 0;
        assert!(f(&mut || { polls += 1; false }).is_ok());
        assert!(polls >= at_least, "{name}: {polls} polls");
        for stop in [1, polls.div_ceil(2), polls] {
            let mut seen = 0;
            let e = f(&mut || { seen += 1; seen == stop });
            assert!(matches!(e, Err(Error::Cancelled)) && seen == stop, "{name}");
        }
    }
    let n = 600;
    let x: Vec<f64> = (0..n).map(|i| (i * i * 7919 % 10007) as f64).collect();
    let d = distances(&x, 1, Metric::Euclidean, &mut never()).unwrap();
    let p = Problem::new(Float(&d), n, None, &mut never()).unwrap();
    let s = Start::Given(&[0, 1, 2, 3]);
    all("distances", 5, |c| distances(&x, 1, Metric::Euclidean, c));
    all("new", 2, |c| Problem::new(Float(&d), n, None, c));
    all("build", 6, |c| p.build(4, c));
    all("pam", 30, |c| p.pam(s, 5, c));
    all("fast_pam1", 6, |c| p.fast_pam1(s, 5, c));
    all("faster_pam", 3, |c| p.faster_pam(s, 99, c));
    all("alternate", 3, |c| p.alternate(s, 99, c));
    all("exact", 15, |c| p.exact(1, u64::MAX, c));
    all("clara", 6, |c| p.clara(4, &[(0..n).collect(), (0..n / 2).collect()], 9, c));
    all("evaluate", 1, |c| p.evaluate(&[1, 2], c));
    all("gap", 1, |c| p.gap(&[1, 2], c));
    all("line", 9, |c| line(Float(&x), None, 40, c));
}

/// The table of k n entries is filled with polls: 3 of the 270; without them there are 267.
#[test]
fn polls_of_the_table_of_line() {
    let x: Vec<i64> = (0..1000).collect();
    let mut polls = 0;
    line(Int(&x), None, 1000, &mut || { polls += 1; false }).unwrap();
    assert!(polls >= 270, "{polls} polls");
}
