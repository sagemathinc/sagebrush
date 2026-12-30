//! Fixed answers for every sampled rule, for the weights and the tables: tests/fixed.txt, computed by check/'s references in exact
//! fractions or with 45 digits (tools/gen_fixed.py), compared bit for bit
//! (among the subnormals: to one unit).
use quad_fixed_rules::*;

struct Words<'a>(std::str::SplitWhitespace<'a>);
impl Words<'_> {
    fn word(&mut self) -> &str {
        self.0.next().unwrap()
    }
    fn int(&mut self) -> i64 {
        self.word().parse().unwrap()
    }
    fn num(&mut self) -> f64 {
        f64::from_bits(u64::from_str_radix(self.word(), 16).unwrap())
    }
    fn nums(&mut self) -> Vec<f64> {
        (0..self.int()).map(|_| self.num()).collect()
    }
}
fn same(got: &[f64], want: &[f64], line: &str) {
    assert_eq!(got.len(), want.len(), "{line}");
    for (g, w) in got.iter().zip(want) {
        // (== : 0 and -0 are the same. Below 2^-1022 results are rounded twice, SPEC.md: one unit there)
        let unit = w.abs() < f64::MIN_POSITIVE && (g - w).abs() <= f64::from_bits(1);
        assert!(g == w || unit, "{got:?}\n{want:?}\n{line}");
    }
}

#[test]
fn fixed_answers() {
    let no = || false;
    let mut count = std::collections::BTreeMap::new();
    for line in include_str!("fixed.txt").lines() {
        let (call, answer) = line.split_once(" = ").unwrap();
        let mut w = Words(call.split_whitespace());
        let mut a = Words(answer.split_whitespace());
        let want = a.nums();
        let op = w.word().to_string();
        *count.entry(op.clone()).or_insert(0) += 1;
        match op.as_str() {
            "trapezoid" | "cumulative_trapezoid" | "simpson" | "cumulative_simpson" => {
                let shape: Vec<usize> = (0..w.int()).map(|_| w.int() as usize).collect();
                let (axis, y) = (w.int() as isize, w.nums());
                let s = Samples { y: &y, shape: &shape, axis };
                let kind = w.word().to_string();
                let h = w.nums();
                let spacing = match kind.as_str() {
                    "step" => Spacing::Step(h[0]),
                    "steps" => Spacing::Steps(&h),
                    "points" => Spacing::Points(&h),
                    _ => Spacing::PointsEach(&h),
                };
                let option = w.word().to_string();
                let got = match op.as_str() {
                    "trapezoid" => trapezoid(&s, spacing, &no),
                    "cumulative_trapezoid" => cumulative_trapezoid(&s, spacing, option == "zero", &no),
                    "simpson" => simpson(&s, spacing, if option == "scipy" { Repeated::LikeScipy } else { Repeated::Refuse }, &no),
                    _ => {
                        let v = w.nums();
                        cumulative_simpson(&s, spacing, (option == "initial").then_some(&v), &no)
                    }
                };
                same(&got.unwrap(), &want, line);
            }
            "romb" => {
                let n = (w.int(), w.int()).1 as usize;
                let (axis, y, h) = (w.int() as isize, w.nums(), w.nums());
                same(&romb(&Samples { y: &y, shape: &[n], axis }, &h, &no).unwrap(), &want, line);
            }
            "romb_table" => {
                let y = w.nums();
                let t = romb_table(&y, w.num(), &no).unwrap();
                assert!(t.iter().enumerate().all(|(i, r)| r.len() == i + 1));
                same(&t.concat(), &want, line);
            }
            "newton_cotes" | "newton_cotes_at" | "weights_on" => {
                let r = match op.as_str() {
                    "newton_cotes" => newton_cotes(w.int() as usize, &no),
                    "newton_cotes_at" => newton_cotes_at(&w.nums(), &no),
                    _ => {
                        let x = w.nums();
                        weights_on(&x, w.num(), w.num(), &no)
                    }
                }
                .unwrap();
                same(&r.w, &want, line);
                assert_eq!(r.degree, a.int() as usize, "{line}");
                same(&[r.constant], &[a.num()], line);
            }
            _ => {
                let m = w.int() as usize;
                let r = match op.as_str() {
                    "clenshaw_curtis" => clenshaw_curtis(m, &no),
                    "fejer1" => fejer1(m, &no),
                    _ => fejer2(m, &no),
                }
                .unwrap();
                same(&r.x, &want, line);
                same(&r.w, &a.nums(), line);
            }
        }
    }
    assert_eq!(count.len(), 12);
    assert_eq!(count.values().sum::<i32>(), 588);
}
