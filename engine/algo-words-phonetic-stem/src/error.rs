use std::fmt;

/// What can go wrong; nothing here panics.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The cancel callback returned true.
    Cancelled,
    /// A readability formula would divide by the number of words, which is 0.
    NoWords,
    /// A readability formula would divide by the number of sentences, which is 0.
    NoSentences,
    /// A language guess needs a document profile with at least one n-gram.
    EmptyProfile,
    /// A parameter is outside its range; the text says which.
    BadParameter(&'static str),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Error::Cancelled => "cancelled",
            Error::NoWords => "the text has no words",
            Error::NoSentences => "the text has no sentences",
            Error::EmptyProfile => "the profile has no n-grams",
            Error::BadParameter(s) => s,
        })
    }
}

impl std::error::Error for Error {}

/// Asked now and then in a long call; true ends it with [`Error::Cancelled`].
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

/// The work of one call since it last asked `cancel`. One count goes through all tokens, list entries and
/// look-aheads of a call: a count that started again for each of them would never reach its end when they are short.
pub(crate) struct Steps<'a> {
    done: usize,
    stopped: bool,
    cancel: Cancel<'a>,
}

impl<'a> Steps<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Self {
        Steps { done: 0, stopped: false, cancel }
    }

    /// `n` more steps are done; asks `cancel` when 2^16 have come together. False once it has said to stop: the loop
    /// ends, and what it has made so far is thrown away at the next `ok`.
    #[inline]
    pub(crate) fn go(&mut self, n: usize) -> bool {
        self.done = self.done.saturating_add(n);
        if self.done >= 1 << 16 {
            self.done %= 1 << 16;
            self.stopped = self.stopped || (self.cancel)();
        }
        !self.stopped
    }

    pub(crate) fn ok(&self) -> Result<(), Error> {
        if self.stopped {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// ASCII bytes as a string.
pub(crate) fn text(bytes: Vec<u8>) -> String {
    String::from_utf8(bytes).unwrap_or_default()
}
