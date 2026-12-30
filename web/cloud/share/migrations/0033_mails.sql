-- The mails that this site sends (web/cloud/mail/outbox.ts): each once, by its key, kept here until it has gone.
-- The address stands here only while the mail waits (or for 60 days, where it failed), and nothing made from it after that.
-- Additive only: read by no older code.  It must be on a site before the server that comes with it, also where no mail is sent:
-- closing an account writes here.
CREATE TABLE mails (
  key TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 300),                          -- what it is about: the same one is never put twice
  what TEXT NOT NULL CHECK (length(what) BETWEEN 1 AND 40),                            -- which mail (texts.ts)
  data TEXT NOT NULL CHECK (length(data) <= 4000),                                     -- its amounts and days
  account_id TEXT NOT NULL CHECK (length(account_id) BETWEEN 1 AND 100),               -- its hash, once it's closed
  address TEXT CHECK (address IS NULL OR length(address) <= 254),
  created_at INTEGER NOT NULL CHECK (typeof(created_at) = 'integer'),
  until INTEGER NOT NULL CHECK (typeof(until) = 'integer'),                            -- after that it isn't sent any more
  next_at INTEGER NOT NULL CHECK (typeof(next_at) = 'integer'),                        -- not tried before that; also whose turn it is
  tries INTEGER NOT NULL DEFAULT 0 CHECK (typeof(tries) = 'integer'),
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'sent', 'failed', 'held')),  -- held: not sent from a test site
  why TEXT CHECK (why IS NULL OR length(why) <= 100),                                  -- why the last try didn't work
  words TEXT CHECK (words IS NULL OR length(words) <= 40),                             -- which version of the words went out
  sent_at INTEGER CHECK (sent_at IS NULL OR typeof(sent_at) = 'integer'),
  receipt TEXT CHECK (receipt IS NULL OR length(receipt) <= 200),                      -- the mail service's own id for it
  CHECK (state NOT IN ('sent', 'held') OR address IS NULL)
);
CREATE INDEX mails_next ON mails(next_at) WHERE state = 'waiting';
CREATE INDEX mails_open ON mails(created_at) WHERE state IN ('waiting', 'failed');
CREATE INDEX mails_account ON mails(account_id);
