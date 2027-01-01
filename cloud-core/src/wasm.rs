//! One private instance per open repo. The host writes a command and its
//! binary arguments to Rust-owned buffers, then drives a single future.
//! No exports accept pointers. All host-supplied indices are checked before
//! accessing a buffer. Returned addresses expire on the next mutating call.
use crate::{Change, Error::*, Kdf, Key, Repo, Result};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    cell::RefCell,
    future::{Future, poll_fn},
    pin::Pin,
    task::{Context, Poll, Waker},
};
use zeroize::Zeroizing;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Command {
    Config,
    Key {
        kdf: Kdf,
    },
    Open,
    // A new volume's config, and its master key, which no key file will hold.
    Make,
    // (without a number: the key it was made with, which its config, the next argument, is checked against)
    OpenMaster {
        number: Option<u64>,
        print: Option<String>,
    },
    // `newest`: the volume's newest snapshot, which says what is under its older keys.
    LoadIndex {
        ids: Vec<String>,
        newest: Option<String>,
    },
    // What is written from here on is under the key given.
    Turn {
        number: u64,
        print: String,
        was: String,
        snapshots: Vec<String>,
    },
    // These index files as one.
    MergeIndex {
        ids: Vec<String>,
    },
    Snapshot {
        id: String,
    },
    List {
        id: String,
        dir: String,
    },
    Read {
        id: String,
        path: String,
    },
    // Whether that file is exactly the bytes given.
    Holds {
        id: String,
        path: String,
    },
    // The packs that hold that file.
    Packs {
        id: String,
        path: String,
    },
    Diff {
        base: Option<String>,
        head: String,
    },
    Edit {
        base: Option<String>,
        changes: Vec<Edit>,
        device: String,
        time_ms: i64,
    },
}
#[derive(Deserialize)]
struct Edit {
    #[serde(flatten)]
    change: Change,
    // Whether its bytes are the next argument. A row with a `from` has none, and leaves this out: a core from before
    // `from` then refuses the whole edit, where it would have taken the row for a delete. So too one with a `folder`.
    write: Option<bool>,
}
#[derive(Default)]
struct State {
    pending: Option<Key>,
    repo: Option<Repo>,
}
type Reply = (Value, Vec<Vec<u8>>);
type Job = Pin<Box<dyn Future<Output = (State, Result<Reply>)>>>;
#[derive(Default)]
struct Bridge {
    buffers: Vec<Vec<u8>>,
    state: State,
    job: Option<Job>,
}
thread_local! {
    static BRIDGE:RefCell<Bridge> = RefCell::default();
    static REQUEST:RefCell<Option<String>> = const { RefCell::new(None) };
    static RESPONSE:RefCell<Option<Result<Vec<u8>>>> = const { RefCell::new(None) };
}

async fn fetch(key: String) -> Result<Vec<u8>> {
    REQUEST.set(Some(key));
    poll_fn(|_| match RESPONSE.take() {
        Some(r) => Poll::Ready(r),
        None => Poll::Pending,
    })
    .await
}

impl State {
    async fn execute(&mut self, buffers: Vec<Vec<u8>>) -> Result<Reply> {
        let mut args = buffers.into_iter();
        let mut next = || args.next().ok_or(Unsupported);
        let cmd = serde_json::from_slice(&next()?).map_err(|_| Unsupported)?;
        let mut output = Vec::new();
        let repo = || self.repo.as_ref().ok_or(BadKey);
        let meta = match cmd {
            Command::Config => {
                let (key, config) = Key::create()?;
                self.pending = Some(key);
                output.push(config);
                Value::Null
            }
            Command::Key { kdf } => {
                let password = Zeroizing::new(next()?);
                output.push(
                    self.pending
                        .as_ref()
                        .ok_or(Unsupported)?
                        .wrap(&password, kdf)?,
                );
                self.pending = None;
                Value::Null
            }
            Command::Open => {
                let password = Zeroizing::new(next()?);
                self.repo = Some(Repo::new(Key::open(&next()?, &next()?, &password)?));
                Value::Null
            }
            Command::Make => {
                let (key, config) = Key::create()?;
                output.extend([config, key.master().to_vec()]);
                Value::Null
            }
            Command::OpenMaster { number, print } => {
                let master = Zeroizing::new(next()?);
                self.repo = Some(match number {
                    None | Some(1) => Repo::new(Key::from_master(&next()?, &master)?),
                    Some(n) => Repo::numbered(Key::alone(&master)?, n, print.ok_or(BadKey)?)?,
                });
                Value::Null
            }
            Command::LoadIndex { ids, newest } => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                if let Some(id) = newest {
                    repo.newest(&id, &mut fetch).await?;
                }
                repo.load_index(ids, &mut fetch).await?;
                let (number, before) = repo.numbers();
                let row =
                    |(number, print): (u64, String)| json!({"number": number, "print": print});
                let before: Vec<Value> = before.into_iter().map(row).collect();
                json!({"number": number, "before": before})
            }
            Command::Turn {
                number,
                print,
                was,
                snapshots,
            } => {
                let key = Key::alone(&Zeroizing::new(next()?))?;
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                repo.turn(key, number, print, &was, &snapshots)?;
                Value::Null
            }
            Command::MergeIndex { ids } => {
                output.push(repo()?.merge_index(&ids, &mut fetch).await?);
                Value::Null
            }
            Command::Snapshot { id } => repo()?.snapshot(&id, &mut fetch).await?,
            Command::List { id, dir } => Value::Array(repo()?.list(&id, &dir, &mut fetch).await?),
            Command::Read { id, path } => {
                output.push(repo()?.read(&id, &path, &mut fetch).await?);
                Value::Null
            }
            Command::Holds { id, path } => {
                Value::Bool(repo()?.holds(&id, &path, &next()?, &mut fetch).await?)
            }
            Command::Packs { id, path } => json!(repo()?.packs(&id, &path, &mut fetch).await?),
            Command::Diff { base, head } => {
                Value::Array(repo()?.diff(base.as_deref(), &head, &mut fetch).await?)
            }
            Command::Edit {
                base,
                changes,
                device,
                time_ms,
            } => {
                let changes = changes
                    .into_iter()
                    .map(|Edit { mut change, write }| {
                        if write.is_some() == (change.from.is_some() || change.folder.is_some()) {
                            return Err(Unsupported);
                        }
                        if write == Some(true) {
                            change.bytes = Some(next()?);
                        }
                        Ok(change)
                    })
                    .collect::<Result<_>>()?;
                let staged = self
                    .repo
                    .as_mut()
                    .ok_or(BadKey)?
                    .edit(base.as_deref(), changes, &device, time_ms, &mut fetch)
                    .await?;
                let meta = serde_json::to_value(&staged)?;
                output.extend(staged.objects.into_iter().map(|o| o.bytes));
                meta
            }
        };
        Ok((meta, output))
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn input(len: usize) -> *mut u8 {
    BRIDGE.with_borrow_mut(|b| {
        let mut v = Vec::new();
        if v.try_reserve_exact(len).is_err() {
            return std::ptr::null_mut();
        }
        v.resize(len, 0);
        let ptr = v.as_mut_ptr();
        b.buffers.push(v);
        ptr
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn output(i: usize) -> *const u8 {
    BRIDGE.with_borrow(|b| b.buffers.get(i).map_or(std::ptr::null(), Vec::as_ptr))
}
#[unsafe(no_mangle)]
pub extern "C" fn length(i: usize) -> usize {
    BRIDGE.with_borrow(|b| b.buffers.get(i).map_or(0, Vec::len))
}
#[unsafe(no_mangle)]
pub extern "C" fn clear() {
    BRIDGE.with_borrow_mut(|b| b.buffers.clear())
}

// 0 = done, 1 = fetch the key in buffer zero, -1 = named error.
// Resume with one buffer for success or none for a rejected fetch.
#[unsafe(no_mangle)]
pub extern "C" fn step() -> i32 {
    BRIDGE.with_borrow_mut(|b| {
        let mut input = std::mem::take(&mut b.buffers);
        let mut job: Job = if let Some(job) = b.job.take() {
            RESPONSE.set(Some(input.pop().ok_or(MissingBlob)));
            job
        } else {
            let mut state = std::mem::take(&mut b.state);
            Box::pin(async move {
                let result = state.execute(input).await;
                (state, result)
            })
        };
        match job.as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Pending => {
                b.job = Some(job);
                b.buffers.push(REQUEST.take().unwrap().into_bytes());
                1
            }
            Poll::Ready((state, result)) => {
                b.state = state;
                match result {
                    Ok((meta, bytes)) => {
                        b.buffers.push(meta.to_string().into_bytes());
                        b.buffers.extend(bytes);
                        0
                    }
                    Err(e) => {
                        b.buffers.push(json!(e).to_string().into_bytes());
                        -1
                    }
                }
            }
        }
    })
}
