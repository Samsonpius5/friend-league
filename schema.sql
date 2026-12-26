-- The whole database. Plain SQLite, so it can move to any host that supports it.
-- All times are milliseconds since 1970 (what JavaScript's Date.now() gives).

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,            -- scrambled, never the real password
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires INTEGER NOT NULL
);

-- Wrong password attempts, to slow down guessing.
CREATE TABLE IF NOT EXISTS failures (
  username TEXT NOT NULL,
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS failures_username ON failures(username, time);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  competition TEXT NOT NULL,
  home TEXT NOT NULL,
  away TEXT NOT NULL,
  kickoff INTEGER NOT NULL,
  status TEXT NOT NULL,              -- TIMED, IN_PLAY, FINISHED, POSTPONED...
  home_score INTEGER,
  away_score INTEGER,
  sample INTEGER NOT NULL DEFAULT 0  -- 1 = made-up match for testing
);
CREATE INDEX IF NOT EXISTS matches_kickoff ON matches(kickoff);

CREATE TABLE IF NOT EXISTS leagues (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS league_matches (
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  match_id TEXT NOT NULL REFERENCES matches(id),
  PRIMARY KEY (league_id, match_id)
);

CREATE TABLE IF NOT EXISTS members (
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  joined INTEGER NOT NULL,
  PRIMARY KEY (league_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);

-- The primary key allows one prediction per person per match in a league.
CREATE TABLE IF NOT EXISTS predictions (
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id TEXT NOT NULL REFERENCES matches(id),
  home INTEGER NOT NULL,
  away INTEGER NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (league_id, user_id, match_id)
);
