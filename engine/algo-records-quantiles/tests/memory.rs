//! Memory that runs out is an error value, not an abort: each job runs in a
//! child process whose address space the shell limits.
#![cfg(target_os = "linux")]

use std::process::Command;
use tb_quantiles::*;

const JOB: &str = "TB_QUANTILES_JOB";

/// What the child does; without the variable it is an empty test.
#[test]
fn child() {
    let Ok(job) = std::env::var(JOB) else { return };
    let go = &|| false;
    let no = NanPolicy::Error;
    let p: Vec<Prob> = (0..300_000).map(|i| Prob::Ratio(i, 300_000)).collect();
    let (x, w) = ([1.0, 2.0], [1e300, 5e-324]);
    let r = match &job[..] {
        "labels" => equal_width_edges(0.0, 1.0, 1 << 20, go).and_then(|e| labels(&e, Closed::Right, true, go)).map(|l| l.digits),
        "step" => weighted_inverse_cdf(&x, &w, &p, true, no, go).map(|r| r.values.len()),
        _ => weighted_interpolated(&x, &w, &p, Prob::Float(5e-324), no, go).map(|r| r.values.len()),
    };
    println!("RESULT {r:?}");
}

fn run(job: &str, kilobytes: u32) -> String {
    let out = Command::new("sh")
        .args(["-c", &format!("ulimit -c 0; ulimit -v {kilobytes} && exec \"$0\" --exact child --nocapture --test-threads=1")])
        .arg(std::env::current_exe().unwrap())
        .env(JOB, job)
        .output()
        .unwrap();
    format!("{}{}{:?}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr), out.status)
}

/// 2^20 labels need about 150 MB.  Which allocation fails depends on the limit, so there are several.
#[test]
fn labels_without_memory() {
    for kilobytes in [50_000, 70_000, 90_000, 110_000] {
        let r = run("labels", kilobytes);
        assert!(r.contains("RESULT Err(OutOfMemory)"), "{kilobytes}: {r}");
    }
}

/// Two rows and 300000 probabilities: a few numbers for each, no long integers.
#[test]
fn many_probabilities_take_little_memory() {
    for job in ["step", "line"] {
        let r = run(job, 100_000);
        assert!(r.contains("RESULT Ok(300000)"), "{job}: {r}");
    }
}
