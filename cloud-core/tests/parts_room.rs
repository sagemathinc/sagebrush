//! How much room a large file takes while its parts are stored and brought back: never more than a few packs, however long
//! it is. (Alone in its program: every allocation is counted.) PARTS_GB=20 for a longer one, in a release build.
use sagebrush_cloud_core::{Change, Key, Pieces, Repo, Result};
use std::{
    alloc::{GlobalAlloc, Layout, System},
    fs,
    future::Future,
    pin::pin,
    sync::atomic::{AtomicUsize, Ordering::Relaxed},
    task::{Context, Poll, Waker},
};

struct Counted;
static NOW: AtomicUsize = AtomicUsize::new(0);
static MOST: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Counted {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        MOST.fetch_max(NOW.fetch_add(l.size(), Relaxed) + l.size(), Relaxed);
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        NOW.fetch_sub(l.size(), Relaxed);
        unsafe { System.dealloc(p, l) }
    }
}
#[global_allocator]
static COUNTED: Counted = Counted;

const MIB: usize = 1 << 20;
const PART: usize = 16 * MIB;
/// The part held here, its pack, one that is being read, and what goes with them.
const ROOM: usize = 96 * MIB;

fn run<T>(f: impl Future<Output = Result<T>>) -> T {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("pending disk fetch")
    };
    r.unwrap()
}
fn part(i: usize) -> Vec<u8> {
    let at = (i * PART / 8) as u64;
    (at..at + (PART / 8) as u64)
        .flat_map(u64::to_le_bytes)
        .collect()
}

#[test]
fn a_large_file_in_little_room() {
    let gb = std::env::var("PARTS_GB").map_or(0.5, |s| s.parse::<f64>().unwrap());
    let n = (gb * 64.0) as usize;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let keep = |objects: Vec<sagebrush_cloud_core::Object>| {
        for o in objects {
            let path = root.join(&o.key);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, &o.bytes).unwrap();
        }
    };
    let mut fetch = async |key: String| {
        use std::io::{Read, Seek, SeekFrom};
        let (key, range) = key.split_once('#').unwrap_or((&key, ""));
        let mut f = fs::File::open(root.join(key)).unwrap();
        let mut out = Vec::new();
        if let Some((a, b)) = range.split_once('-') {
            let (a, b): (u64, u64) = (a.parse().unwrap(), b.parse().unwrap());
            f.seek(SeekFrom::Start(a)).unwrap();
            f.take(b - a + 1).read_to_end(&mut out).unwrap();
        } else {
            f.read_to_end(&mut out).unwrap();
        }
        Ok(out)
    };
    let before = NOW.load(Relaxed);
    let mut repo = Repo::new(Key::alone(&[1; 64]).unwrap());
    let (mut ids, mut index) = (Vec::new(), Vec::new());
    for i in 0..n {
        let added = repo.add(&part(i)).unwrap();
        keep(added.objects);
        ids.extend(added.ids);
        if i % 16 == 15 || i + 1 == n {
            let step = repo.step(&index).unwrap();
            index = step.index;
            keep(step.objects);
        }
    }
    let size = (n * PART) as u64;
    let change = Change {
        path: "large".into(),
        mtime_ms: 0,
        mode: None,
        from: None,
        of: None,
        pieces: Some(Pieces { ids, size }),
        link: None,
        dir: None,
        folder: None,
        mark: None,
        bytes: None,
    };
    let staged = run(repo.edit(None, vec![change], "", 0, &mut fetch));
    let (index, id) = (staged.index.clone(), staged.snapshot.clone());
    keep(staged.objects);
    let mut repo = Repo::new(Key::alone(&[1; 64]).unwrap());
    run(repo.load_index(index, &mut fetch));
    let pieces = run(repo.pieces(&id, "large", &mut fetch));
    assert_eq!(pieces.iter().map(|p| p.bytes).sum::<u64>(), size);
    for (i, some) in pieces.chunks(16).enumerate() {
        let ids: Vec<String> = some.iter().map(|p| p.id.clone()).collect();
        assert!(run(repo.part(&ids, &mut fetch)) == part(i), "part {i}");
    }
    // (what is known of each piece: its names, in the index and in the file's list)
    let most = MOST.load(Relaxed) - before;
    assert!(most < ROOM + n * 16 * 2048, "{} MB for {gb} GB", most / MIB);
}
