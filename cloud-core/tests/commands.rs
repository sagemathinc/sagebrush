//! The commands that every build shares (Handle), as a native one drives them: any number of repositories at once, each moving
//! from thread to thread between two steps.
use sagebrush_cloud_core::{Error, Handle, Step};
use serde_json::{Value, json};
use std::{collections::BTreeMap, thread};

type Store = BTreeMap<String, Vec<u8>>;
fn part(store: &Store, asked: &str) -> Option<Vec<u8>> {
    let (key, range) = asked.split_once('#').unwrap_or((asked, ""));
    let b = store.get(key)?;
    Some(match range.split_once('-') {
        None => b.clone(),
        Some((a, z)) => b[a.parse().unwrap()..=z.parse().unwrap()].to_vec(),
    })
}
fn begin(h: &mut Handle, cmd: Value, args: &[&[u8]]) -> Step {
    let args = args.iter().map(|a| a.to_vec());
    h.step(
        [cmd.to_string().into_bytes()]
            .into_iter()
            .chain(args)
            .collect(),
    )
}
fn ask(
    h: &mut Handle,
    store: &Store,
    cmd: Value,
    args: &[&[u8]],
) -> Result<(Value, Vec<Vec<u8>>), Error> {
    let mut is = begin(h, cmd, args);
    loop {
        match is {
            Step::Fetch(key) => is = h.step(part(store, &key).into_iter().collect()),
            Step::Refused(e) => return Err(e),
            Step::Done(mut out) => {
                let meta = serde_json::from_slice(&out.remove(0)).unwrap();
                return Ok((meta, out));
            }
        }
    }
}
struct Made {
    config: Vec<u8>,
    key: Vec<u8>,
    store: Store,
    head: Value,
}
fn made(text: &[u8]) -> Made {
    let mut store = Store::new();
    let (_, mut out) = ask(&mut Handle::new(), &store, json!({"op": "make"}), &[]).unwrap();
    let (key, config) = (out.pop().unwrap(), out.pop().unwrap());
    let mut h = Handle::new();
    ask(
        &mut h,
        &store,
        json!({"op": "openMaster"}),
        &[&key, &config],
    )
    .unwrap();
    let edit = json!({"op": "edit", "device": "", "time_ms": 1, "changes": [{"path": "a", "mtime_ms": 1, "write": true}]});
    let (head, objects) = ask(&mut h, &store, edit, &[text]).unwrap();
    for (o, b) in head["objects"].as_array().unwrap().iter().zip(objects) {
        store.insert(o["key"].as_str().unwrap().into(), b);
    }
    Made {
        config,
        key,
        store,
        head,
    }
}
fn open(m: &Made) -> Handle {
    let mut h = Handle::new();
    ask(
        &mut h,
        &m.store,
        json!({"op": "openMaster"}),
        &[&m.key, &m.config],
    )
    .unwrap();
    ask(
        &mut h,
        &m.store,
        json!({"op": "loadIndex", "ids": m.head["index"]}),
        &[],
    )
    .unwrap();
    h
}
fn read(m: &Made) -> Value {
    json!({"op": "read", "id": m.head["snapshot"], "path": "a"})
}

#[test]
fn two_at_once_from_thread_to_thread() {
    let (one, two) = (made(b"one"), made(b"two"));
    let (mut a, mut b) = (open(&one), open(&two));
    let (mut x, mut y) = (
        begin(&mut a, read(&one), &[]),
        begin(&mut b, read(&two), &[]),
    );
    let mut steps = 0;
    // (a step of one, a step of the other, each in a thread of its own)
    let go = |mut h: Handle, is: Step, store: &Store| match is {
        Step::Fetch(key) => {
            let bytes = part(store, &key).unwrap();
            thread::spawn(move || {
                let is = h.step(vec![bytes]);
                (h, is)
            })
            .join()
            .unwrap()
        }
        is => (h, is),
    };
    while matches!(x, Step::Fetch(_)) || matches!(y, Step::Fetch(_)) {
        (a, x) = go(a, x, &one.store);
        (b, y) = go(b, y, &two.store);
        steps += 1;
    }
    assert!(steps > 1);
    let text = |is| match is {
        Step::Done(mut out) => out.pop().unwrap(),
        is => panic!("{is:?}"),
    };
    assert_eq!((text(x), text(y)), (b"one".to_vec(), b"two".to_vec()));
}

#[test]
fn what_cannot_be_fetched_ends_the_command_alone() {
    let m = made(b"text");
    let mut h = open(&m);
    let Step::Fetch(_) = begin(&mut h, read(&m), &[]) else {
        panic!("nothing asked for")
    };
    assert!(matches!(h.step(vec![]), Step::Refused(Error::MissingBlob)));
    // (the repository is open still, its index loaded)
    assert_eq!(ask(&mut h, &m.store, read(&m), &[]).unwrap().1, [b"text"]);
    // (and nonsense, or a command from later on, leaves it so)
    assert!(matches!(h.step(vec![]), Step::Refused(Error::Unsupported)));
    assert!(matches!(h.step(vec![b"{}".to_vec()]), Step::Refused(_)));
    assert!(matches!(
        begin(&mut h, json!({"op": "not yet"}), &[]),
        Step::Refused(Error::Unsupported)
    ));
    assert_eq!(ask(&mut h, &m.store, read(&m), &[]).unwrap().1, [b"text"]);
}
