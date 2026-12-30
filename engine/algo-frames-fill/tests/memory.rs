//! Memory: the peak stays within SPEC.md, section 6, and running out is an error, not an abort. Linux only: it reads /proc and starts `sh`.
//! A binary of its own, which runs itself again with a limited address space (`ulimit -v`), so no unsafe allocator is needed.
#![cfg(target_os = "linux")]
use fill::*;
use std::process::Command;

fn kb(name: &str) -> usize {
    let s = std::fs::read_to_string("/proc/self/status").unwrap();
    s.lines().find(|l| l.starts_with(name)).unwrap().split_whitespace().nth(1).unwrap().parse().unwrap()
}

const N: usize = 4_400_000; // vectors of 8n bytes are mapped one by one, so they show in VmPeak

/// Descending index; group 0 has `first` rows, so that the sort buffers are swapped there before the large group needs them.
/// `first` = 0: groups of 2 rows instead.
#[test]
fn child() {
    let Ok(first) = std::env::var("TT_FILL_FIRST") else { return };
    let first: usize = first.parse().unwrap();
    let count = std::env::var("TT_FILL_COUNT").unwrap().parse().unwrap();
    let missing: Vec<bool> = (0..N).map(|i| i % 7 == 3).collect();
    let x: Vec<i64> = (0..N as i64).rev().collect();
    let codes: Vec<i64> = (0..N).map(|i| if first == 0 { i as i64 / 2 } else { i64::from(i >= first) }).collect();
    let before = kb("VmPeak:");
    let r = fill_source(&missing, Index::Int(&x), Some(Groups { codes: &codes, count }), Copying::Previous, &Rules { direction: Direction::Both, ..Rules::ffill() }, &mut || false);
    let word = match r {
        Ok(_) => "ok",
        Err(FillError::Memory) => "memory",
        Err(_) => "wrong",
    };
    println!("RESULT {word} {before} {}", kb("VmPeak:"));
}

fn run(first: usize, count: usize, limit: usize) -> (String, usize, usize) {
    let me = std::env::current_exe().unwrap();
    let out = Command::new("sh")
        .args(["-c", "[ $1 = unlimited ] || ulimit -v $1 && exec \"$2\" --exact child --nocapture --test-threads=1", "sh"])
        .arg(if limit == 0 { "unlimited".into() } else { limit.to_string() })
        .arg(me)
        .env("TT_FILL_FIRST", first.to_string())
        .env("TT_FILL_COUNT", count.to_string())
        .env("MALLOC_ARENA_MAX", "1")
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    assert!(out.status.success(), "first {first}, limit {limit} kB: {:?} {}", out.status, String::from_utf8_lossy(&out.stderr));
    let at = text.find("RESULT ").expect("no result");
    let w: Vec<&str> = text[at..].split_whitespace().take(4).collect();
    (w[1].to_string(), w[2].parse().unwrap(), w[3].parse().unwrap())
}

#[test]
fn peak_and_running_out() {
    let n = N / 1024; // n bytes in kB
    for first in [1000, 1025, 1500, 5000, 300_000] {
        let (word, before, peak) = run(first, 2, 0);
        let used = (peak - before) as f64 / n as f64;
        println!("first group {first}: {used:.2} n bytes");
        assert!(word == "ok" && used < 32.5, "first {first}: {used} n");
    }
    // 8 bytes for each group code up to `count`, used or not: 32n + 8 (2n) here.
    let (word, before, peak) = run(1025, 2 * N, 0);
    let used = (peak - before) as f64 / n as f64;
    println!("2n group codes: {used:.2} n bytes");
    assert!(word == "ok" && used > 47.5 && used < 48.5, "{used} n");
    // The formula is the worst case: n/2 groups of 2 rows never need the second sort buffer, 24n + 8 (n/2).
    let (word, before, peak) = run(0, N / 2, 0);
    let used = (peak - before) as f64 / n as f64;
    println!("n/2 groups of 2 rows: {used:.2} n bytes");
    assert!(word == "ok" && used > 27.5 && used < 28.5, "{used} n");
    let before = run(1025, 2, 0).1;
    let mut seen = [0; 2];
    for k in (2..=36).step_by(2) {
        let word = run(1025, 2, before + k * n + 512).0;
        assert_eq!(word, if k < 32 { "memory" } else { "ok" }, "{k} n");
        seen[usize::from(word == "ok")] += 1;
    }
    assert!(seen[0] > 5 && seen[1] > 1);
}
