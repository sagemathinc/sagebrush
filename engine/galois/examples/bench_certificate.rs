// Time Galois groups unproven and proven: for each line "nTk name c0,c1,...,cn" of the
// files (lines starting with # skipped), the least of `reps` runs of galois_group_with
// with Proof::Never and with Proof::Always (the certificate built and checked), and the
// ratio; with --when-cheap 1, Proof::WhenCheap's too (the default: the certificate within
// its budget) and whether it proved the result; a Markdown table on stdout.
//   cargo run --release --example bench_certificate -- [--reps 3] [--degree 23] [--when-cheap 1] FILE...
// (With an engine that has no certificates, the Always column is its own Proof::Always:
// an error for a step it cannot prove.)
use sagebrush_bigint::BigInt;
use sagebrush_galois::{galois_group_with, Proof};
use std::time::Instant;

fn main() {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let mut reps = 3usize;
    let mut degree: Option<usize> = None;
    let mut when_cheap = false;
    while args.first().map_or(false, |a| a.starts_with("--")) {
        let flag = args.remove(0);
        let value = args.remove(0);
        match flag.as_str() {
            "--reps" => reps = value.parse().unwrap(),
            "--degree" => degree = Some(value.parse().unwrap()),
            "--when-cheap" => when_cheap = value == "1",
            _ => panic!("unknown flag {}", flag),
        }
    }
    if when_cheap {
        println!("| row | result | unproven (s) | proven (s) | ratio | default (s) | default ratio | default proven | how |");
        println!("|---|---|---:|---:|---:|---:|---:|---|---|");
    } else {
        println!("| row | result | unproven (s) | proven (s) | ratio | how |");
        println!("|---|---|---:|---:|---:|---|");
    }
    for file in &args {
        let text = std::fs::read_to_string(file).unwrap();
        for line in text.lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
            let w: Vec<&str> = line.split_whitespace().collect();
            let f: Vec<BigInt> = w[2].split(',').map(|c| c.parse().unwrap()).collect();
            if degree.map_or(false, |d| f.len() - 1 != d) {
                continue;
            }
            let time = |proof: Proof| -> (f64, Result<sagebrush_galois::GaloisGroup, String>) {
                let mut best = f64::INFINITY;
                let mut last = Err(String::new());
                for _ in 0..reps {
                    let t0 = Instant::now();
                    last = galois_group_with(&f, proof);
                    best = best.min(t0.elapsed().as_secs_f64());
                }
                (best, last)
            };
            let (tn, gn) = time(Proof::Never);
            let (ta, ga) = time(Proof::Always);
            let label = gn.as_ref().map(|g| g.label()).unwrap_or_else(|e| format!("error: {}", e));
            let how = match &ga {
                Ok(g) => g.log.last().cloned().unwrap_or_default().replace('|', "/"),
                Err(e) => format!("error: {}", e).replace('|', "/"),
            };
            let proven = matches!(&ga, Ok(g) if g.proven);
            if when_cheap {
                let (tw, gw) = time(Proof::WhenCheap);
                let wp = match &gw {
                    Ok(g) if g.proven && g.certificate.is_none() && g.log.iter().any(|l| l.starts_with("proven by the descent")) => "yes (the descent's step proofs)".to_string(),
                    Ok(g) if g.proven => "yes".to_string(),
                    Ok(g) if g.log.iter().any(|l| l.starts_with("certificate skipped")) => "no (over the budget)".to_string(),
                    Ok(_) => "no".to_string(),
                    Err(e) => format!("error: {}", e).replace('|', "/"),
                };
                println!(
                    "| {} {} | {}{} | {:.3} | {} | {} | {:.3} | {:.1} | {} | {} |",
                    w[0],
                    w[1],
                    label,
                    if proven { ", proven" } else { "" },
                    tn,
                    if ga.is_ok() { format!("{:.3}", ta) } else { "-".into() },
                    if ga.is_ok() { format!("{:.1}", ta / tn) } else { "-".into() },
                    tw,
                    tw / tn,
                    wp,
                    how
                );
                continue;
            }
            println!(
                "| {} {} | {}{} | {:.3} | {} | {} | {} |",
                w[0],
                w[1],
                label,
                if proven { ", proven" } else { "" },
                tn,
                if ga.is_ok() { format!("{:.3}", ta) } else { "-".into() },
                if ga.is_ok() { format!("{:.1}", ta / tn) } else { "-".into() },
                how
            );
        }
    }
}
