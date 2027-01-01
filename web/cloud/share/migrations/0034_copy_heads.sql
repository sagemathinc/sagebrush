-- Of each volume, its HEAD as the last nights of the records found it (records/word.ts): by these the site knows what the
-- second copy means when it says that it has all that a night's HEAD needs. `line`: which line of the volume's numbers it was of.
CREATE TABLE copy_heads (
  night INTEGER NOT NULL,
  volume TEXT NOT NULL,
  account TEXT NOT NULL,
  head TEXT NOT NULL,
  generation INTEGER NOT NULL,
  line TEXT NOT NULL,
  PRIMARY KEY (night, volume)
);
