//! What a program asks of a repository, for every build of this core: the .wasm (wasm.rs) and a native one take their
//! commands from here, so that neither knows one the other doesn't. A command is a list of buffers: JSON, then its binary
//! arguments. A Handle is one repository, with all that belongs to it: any number may be open at once, in any thread.
use crate::{Change, Error, Error::*, Kdf, Key, Repo, Result};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    future::{Future, poll_fn},
    pin::Pin,
    sync::{Arc, Mutex, PoisonError},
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
    Node {
        id: String,
        path: String,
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
    // A large file, a part at a time (tree/parts.rs).
    // `whole`: it goes up with the next edit, in one push.
    Add {
        #[serde(default)]
        whole: bool,
    },
    Step {
        head: Vec<String>,
    },
    LetGo {
        #[serde(default)]
        whole: bool,
    },
    Missing {
        ids: Vec<String>,
    },
    Pieces {
        id: String,
        path: String,
    },
    Part {
        ids: Vec<String>,
    },
    Diff {
        base: Option<String>,
        head: String,
    },
    // Where the packs' own tables lie.
    Tables,
    // These packs' ends, held against the index: which of them say something else.
    Ends {
        ids: Vec<String>,
    },
    // Every pack, with what the versions looked through so far need of it: these too, from then on.
    Look {
        ids: Vec<String>,
    },
    // The files that only the versions of `go` have.
    Lost {
        go: Vec<String>,
        newest: String,
        oldest: String,
    },
    // How much of a version another one hasn't got.
    Less {
        of: String,
        other: String,
    },
    // The volume with these versions alone, the newest first.
    Trim {
        stays: Vec<String>,
        rewrite: BTreeSet<String>,
        device: String,
        time_ms: i64,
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
    // Whether its bytes are the next argument. A row with a `from`, with pieces, for a link or a folder has none, and leaves
    // this out: a core from before those then refuses the whole edit, where it would have taken the row for a delete.
    write: Option<bool>,
}
#[derive(Default)]
struct State {
    pending: Option<Key>,
    repo: Option<Repo>,
}
type Reply = (Value, Vec<Vec<u8>>);
type Job = Pin<Box<dyn Future<Output = (State, Result<Reply>)> + Send>>;

/// What came of a step.
#[derive(Debug)]
pub enum Step {
    /// The object of this key is needed, or that part of it (crate::Fetch): the next step brings it.
    Fetch(String),
    /// Its answer, JSON, and the binary ones after it.
    Done(Vec<Vec<u8>>),
    Refused(Error),
}

/// The object a command waits for, and what came of it.
#[derive(Clone, Default)]
struct Asked(Arc<Mutex<(Option<String>, Option<Result<Vec<u8>>>)>>);
impl Asked {
    fn now<T>(&self, f: impl FnOnce(&mut (Option<String>, Option<Result<Vec<u8>>>)) -> T) -> T {
        f(&mut self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
    async fn fetch(self, key: String) -> Result<Vec<u8>> {
        self.now(|a| a.0 = Some(key));
        poll_fn(|_| match self.now(|a| a.1.take()) {
            Some(r) => Poll::Ready(r),
            None => Poll::Pending,
        })
        .await
    }
}

/// One repository, or none yet.
#[derive(Default)]
pub struct Handle {
    state: State,
    job: Option<Job>,
    asked: Asked,
}
impl Handle {
    pub fn new() -> Self {
        Self::default()
    }
    /// A command (JSON, then its arguments), or, after Fetch, what was fetched: one buffer, or none where it couldn't be had.
    /// The command is refused then (MissingBlob), and what is open stays as it was. (So no command may go on after a fetch that
    /// failed: it would wait for a second object, and take the next command for it.)
    pub fn step(&mut self, mut input: Vec<Vec<u8>>) -> Step {
        let mut job = if let Some(job) = self.job.take() {
            self.asked
                .now(|a| a.1 = Some(input.pop().ok_or(MissingBlob)));
            job
        } else {
            let (mut state, asked) = (std::mem::take(&mut self.state), self.asked.clone());
            Box::pin(async move {
                let result = state.execute(input, asked).await;
                (state, result)
            })
        };
        match job.as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Pending => {
                self.job = Some(job);
                Step::Fetch(self.asked.now(|a| a.0.take()).expect("only a fetch waits"))
            }
            Poll::Ready((state, result)) => {
                self.state = state;
                match result {
                    Ok((meta, bytes)) => {
                        let mut out = vec![meta.to_string().into_bytes()];
                        out.extend(bytes);
                        Step::Done(out)
                    }
                    Err(e) => Step::Refused(e),
                }
            }
        }
    }
}

impl State {
    async fn execute(&mut self, buffers: Vec<Vec<u8>>, asked: Asked) -> Result<Reply> {
        // (it borrows nothing: the job can go to another thread between two steps)
        let mut fetch = move |key: String| asked.clone().fetch(key);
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
            Command::Node { id, path } => json!(repo()?.node(&id, &path, &mut fetch).await?),
            Command::Read { id, path } => {
                output.push(repo()?.read(&id, &path, &mut fetch).await?);
                Value::Null
            }
            Command::Holds { id, path } => {
                Value::Bool(repo()?.holds(&id, &path, &next()?, &mut fetch).await?)
            }
            Command::Packs { id, path } => json!(repo()?.packs(&id, &path, &mut fetch).await?),
            Command::Add { whole } => {
                let (repo, part) = (self.repo.as_mut().ok_or(BadKey)?, next()?);
                let added = if whole {
                    repo.add_whole(&part)?
                } else {
                    repo.add(&part)?
                };
                let meta = serde_json::to_value(&added)?;
                output.extend(added.objects.into_iter().map(|o| o.bytes));
                meta
            }
            Command::Step { head } => {
                let staged = self.repo.as_mut().ok_or(BadKey)?.step(&head)?;
                let meta = serde_json::to_value(&staged)?;
                output.extend(staged.objects.into_iter().map(|o| o.bytes));
                meta
            }
            Command::LetGo { whole } => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                if whole {
                    repo.let_go_whole();
                } else {
                    repo.let_go();
                }
                Value::Null
            }
            Command::Missing { ids } => json!(repo()?.missing(&ids)),
            Command::Pieces { id, path } => json!(repo()?.pieces(&id, &path, &mut fetch).await?),
            Command::Part { ids } => {
                output.push(repo()?.part(&ids, &mut fetch).await?);
                Value::Null
            }
            Command::Diff { base, head } => {
                Value::Array(repo()?.diff(base.as_deref(), &head, &mut fetch).await?)
            }
            Command::Tables => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                json!(repo.tables(&mut fetch).await?)
            }
            Command::Ends { ids } => {
                let packs = ids.into_iter().map(|id| Ok((id, next()?)));
                let packs = packs.collect::<Result<Vec<_>>>()?;
                json!(self.repo.as_mut().ok_or(BadKey)?.ends(&packs)?)
            }
            Command::Look { ids } => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                for id in &ids {
                    repo.look(id, &mut fetch).await?;
                }
                json!(repo.room()?)
            }
            Command::Lost { go, newest, oldest } => {
                json!(repo()?.lost(&go, &newest, &oldest, &mut fetch).await?)
            }
            Command::Less { of, other } => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                json!(repo.less(&of, &other, &mut fetch).await?)
            }
            Command::Trim {
                stays,
                rewrite,
                device,
                time_ms,
            } => {
                let repo = self.repo.as_mut().ok_or(BadKey)?;
                let trimmed = repo
                    .trim(&stays, &rewrite, &device, time_ms, &mut fetch)
                    .await?;
                let meta = serde_json::to_value(&trimmed)?;
                output.extend(trimmed.staged.objects.into_iter().map(|o| o.bytes));
                meta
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
                        let other = change.from.is_some()
                            || change.pieces.is_some()
                            || change.link.is_some()
                            || change.dir.is_some()
                            || change.folder.is_some();
                        if write.is_some() == other {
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
