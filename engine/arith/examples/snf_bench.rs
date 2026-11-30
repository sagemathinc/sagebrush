//! Times the Smith form on the benchmark corpus, natively (bench/smith):
//!
//!     cargo run --release -p sagebrush-arith --example snf_bench -- OUTDIR CASE.txt...
//!
//! Each CASE.txt is "id rows cols" then the rows, space-separated (written
//! by bench/smith/to_text.py).  For each case it prints the id, the route,
//! and the least of `REPEATS` times of smith_form and elementary_divisors, and
//! writes OUTDIR/<id>.json, {"id", "D", "U", "V"}, for check.py.

use sagebrush_arith::snf;
use sagebrush_arith::zmat::ZMat;
use sagebrush_bigint::BigInt;
use std::fmt::Write as _;
use std::time::Instant;

fn rows_json(m: &ZMat, out: &mut String) {
    out.push('[');
    for i in 0..m.rows {
        if i > 0 {
            out.push(',');
        }
        out.push('[');
        for (j, x) in m.row(i).iter().enumerate() {
            if j > 0 {
                out.push(',');
            }
            write!(out, "{}", x).unwrap();
        }
        out.push(']');
    }
    out.push(']');
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let outdir = &args[0];
    let repeats: usize = std::env::var("REPEATS").ok().and_then(|s| s.parse().ok()).unwrap_or(3);
    for path in &args[1..] {
        let text = std::fs::read_to_string(path).unwrap();
        let mut lines = text.lines();
        let head: Vec<&str> = lines.next().unwrap().split_whitespace().collect();
        let (id, r, c) = (head[0].to_string(), head[1].parse::<usize>().unwrap(), head[2].parse::<usize>().unwrap());
        let d: Vec<BigInt> = lines.flat_map(|l| l.split_whitespace().map(|x| x.parse::<BigInt>().unwrap()).collect::<Vec<_>>()).collect();
        assert_eq!(d.len(), r * c);
        let a = ZMat { rows: r, cols: c, d };
        let reps = if r.max(c) >= 100 { 1 } else { repeats };
        let (mut ts, mut te) = (f64::MAX, f64::MAX);
        let mut last = None;
        for _ in 0..reps {
            let t = Instant::now();
            let s = snf::smith_form_route(&a);
            ts = ts.min(t.elapsed().as_secs_f64());
            let t = Instant::now();
            let e = snf::elementary_divisors(&a);
            te = te.min(t.elapsed().as_secs_f64());
            assert_eq!(e, s.0.diag);
            last = Some(s);
        }
        let (s, route) = last.unwrap();
        println!("{} {:?} {:.4} {:.4}", id, route, ts, te);
        let mut out = String::new();
        write!(out, "{{\"id\":\"{}\",\"smith_form_s\":{},\"elementary_divisors_s\":{},\"route\":\"{:?}\",\"D\":", id, ts, te, route).unwrap();
        let mut dm = ZMat::zero(r, c);
        for (i, x) in s.diag.iter().enumerate() {
            dm.d[i * c + i] = x.clone();
        }
        rows_json(&dm, &mut out);
        out.push_str(",\"U\":");
        rows_json(&s.u, &mut out);
        out.push_str(",\"V\":");
        rows_json(&s.v, &mut out);
        out.push('}');
        std::fs::write(format!("{}/{}.json", outdir, id), out).unwrap();
    }
}
