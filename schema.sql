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
-- Only matches that aren't over. The words must stay the same as in syncMatches, or SQLite won't use it.
CREATE INDEX IF NOT EXISTS matches_open ON matches(kickoff) WHERE status NOT IN ('FINISHED','CANCELLED','AWARDED');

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
CREATE INDEX IF NOT EXISTS members_joined ON members(joined);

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

-- Extra details about a league. Leagues made before this table existed have no row: they are private.
CREATE TABLE IF NOT EXISTS league_info (
  league_id INTEGER PRIMARY KEY REFERENCES leagues(id),
  kind TEXT NOT NULL,                -- 'league', or 'duel' for one-on-one
  public INTEGER NOT NULL DEFAULT 0, -- 1 = anyone can find it on the Discover page
  about TEXT NOT NULL DEFAULT ''     -- a short description, or what the loser does
);
CREATE INDEX IF NOT EXISTS league_info_public ON league_info(public);

-- How many players a league can have, with the person who made it. Leagues made before this table existed have no row: they can have 100.
CREATE TABLE IF NOT EXISTS league_limits (league_id INTEGER PRIMARY KEY REFERENCES leagues(id), most INTEGER NOT NULL);

-- Recovery codes for forgotten passwords. Scrambled, so they cannot be read back.
CREATE TABLE IF NOT EXISTS recovery (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  code_hash TEXT NOT NULL
);

-- Google or Facebook accounts that can log in as a player.
CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,             -- the ID number that Google or Facebook gives us
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id);

-- Someone who came from Google or Facebook and still has to pick a username.
CREATE TABLE IF NOT EXISTS newcomers (
  token_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  expires INTEGER NOT NULL
);

-- What we already know about a newcomer: a checked email, and a password if they chose one.
CREATE TABLE IF NOT EXISTS newcomer_details (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  password TEXT                      -- scrambled; empty for Google, Facebook and Apple
);

-- Each player's email. Only emails that were proved with a code, or by Google or Apple, are saved here.
CREATE TABLE IF NOT EXISTS emails (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE
);

-- The six-digit codes we email. Scrambled, and gone once used.
CREATE TABLE IF NOT EXISTS email_codes (
  email TEXT NOT NULL,
  reason TEXT NOT NULL,              -- 'reset', 'chosen' (the step after it), 'add' or 'link'
  code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, reason)
);

-- Emails asked for in the last day, so nobody can flood an inbox or use up the free daily amount.
CREATE TABLE IF NOT EXISTS email_sends (
  email TEXT NOT NULL,
  source TEXT NOT NULL,              -- a scrambled internet address
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS email_sends_time ON email_sends(time);

-- Players the owner removed from a league. They cannot join it again unless the owner lets them.
CREATE TABLE IF NOT EXISTS banned (
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (league_id, user_id)
);

-- Reports from players. One per person about the same league or player.
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id),
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL,          -- the player reported, or 0 for the league itself
  reason TEXT NOT NULL,
  created INTEGER NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  UNIQUE (league_id, user_id, reporter_id)
);

-- What the site owner decided: leagues kept off Discover, and players who are locked out.
CREATE TABLE IF NOT EXISTS hidden_leagues (league_id INTEGER PRIMARY KEY REFERENCES leagues(id));
CREATE TABLE IF NOT EXISTS suspended (user_id INTEGER PRIMARY KEY REFERENCES users(id));

-- How a league is won: 'winner' (first place only), 'top3' or 'fun'. No row means it was not chosen.
CREATE TABLE IF NOT EXISTS league_rules (
  league_id INTEGER PRIMARY KEY REFERENCES leagues(id),
  format TEXT NOT NULL
);

-- Leagues and one-on-ones where the closest scores settle a tie. Older ones have no row and keep the rules they started with.
CREATE TABLE IF NOT EXISTS closest_leagues (league_id INTEGER PRIMARY KEY REFERENCES leagues(id));

-- What whoever finishes last does for fun. Only private leagues and one-on-ones have one.
CREATE TABLE IF NOT EXISTS league_dares (league_id INTEGER PRIMARY KEY REFERENCES leagues(id), dare TEXT NOT NULL);
-- Players who said no to it. They still play, and can still win.
CREATE TABLE IF NOT EXISTS dare_passes (
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (league_id, user_id)
);

-- Phones and computers that asked for reminders. The address comes from Google, Apple, Mozilla or Microsoft.
CREATE TABLE IF NOT EXISTS devices (
  endpoint TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  site TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS devices_user ON devices(user_id);

-- Which matches a player was already reminded about.
CREATE TABLE IF NOT EXISTS reminded (
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id TEXT NOT NULL REFERENCES matches(id),
  PRIMARY KEY (user_id, match_id)
);
CREATE INDEX IF NOT EXISTS league_matches_match ON league_matches(match_id);

-- Things the site makes for itself once, such as the key that signs reminders. Private.
CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);

-- Trophies belong to the player for good. source is 'league:12', 'duel:12', 'national:1' (a season) or 'month:2026-12' (the old monthly list).
CREATE TABLE IF NOT EXISTS trophies (
  user_id INTEGER NOT NULL REFERENCES users(id),
  source TEXT NOT NULL,
  place INTEGER NOT NULL,            -- 1, 2 or 3
  name TEXT NOT NULL,                -- empty for private leagues, so their names stay private
  time INTEGER NOT NULL,
  PRIMARY KEY (user_id, source)
);

-- What a trophy was won against, so it can tell its story.
CREATE TABLE IF NOT EXISTS trophy_stories (
  user_id INTEGER NOT NULL REFERENCES users(id),
  source TEXT NOT NULL,              -- the same as in trophies
  players INTEGER NOT NULL,          -- 0 when it is no longer known
  points INTEGER,
  picks INTEGER,                     -- how many matches they predicted
  PRIMARY KEY (user_id, source)
);

-- The Comeboard National League. See src/national.js.
CREATE TABLE IF NOT EXISTS national_rounds (
  friday INTEGER PRIMARY KEY,        -- the Friday of the weekend
  season INTEGER NOT NULL,
  week INTEGER NOT NULL              -- 1 to 4
);
CREATE TABLE IF NOT EXISTS national_matches (
  match_id TEXT PRIMARY KEY REFERENCES matches(id),
  friday INTEGER NOT NULL REFERENCES national_rounds(friday),
  counted TEXT,                      -- the result that is already in the points, like 2-1
  crowd TEXT                         -- how many said home, draw and away. Filled in at kick-off
);
CREATE INDEX IF NOT EXISTS national_matches_friday ON national_matches(friday);
CREATE TABLE IF NOT EXISTS national_picks (
  user_id INTEGER NOT NULL REFERENCES users(id),
  match_id TEXT NOT NULL REFERENCES national_matches(match_id),
  home INTEGER NOT NULL,
  away INTEGER NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (user_id, match_id)
);
CREATE INDEX IF NOT EXISTS national_picks_match ON national_picks(match_id);
-- Not used any more: it has no goals off. national_scores took its place before the first season's first match.
CREATE TABLE IF NOT EXISTS national_points (
  period TEXT NOT NULL,              -- 'week:' and its Friday, or 'season:' and its number
  user_id INTEGER NOT NULL REFERENCES users(id),
  points INTEGER NOT NULL,
  exact INTEGER NOT NULL,
  difference INTEGER NOT NULL,
  winner INTEGER NOT NULL,
  played INTEGER NOT NULL,           -- a weekend: 1 if they predicted every match. A season: how many weekends they played
  PRIMARY KEY (period, user_id)
);
CREATE INDEX IF NOT EXISTS national_points_best ON national_points(period, points DESC, exact DESC, difference DESC, winner DESC);
CREATE TABLE IF NOT EXISTS national_scores (
  period TEXT NOT NULL,              -- 'week:' and its Friday, or 'season:' and its number
  user_id INTEGER NOT NULL REFERENCES users(id),
  points INTEGER NOT NULL,
  exact INTEGER NOT NULL,
  difference INTEGER NOT NULL,
  winner INTEGER NOT NULL,
  off INTEGER NOT NULL,              -- goals off in all. Only used when everything above is equal, and fewer is better
  played INTEGER NOT NULL,           -- a weekend: 1 if they predicted every match. A season: how many weekends they played
  PRIMARY KEY (period, user_id)
);
DROP INDEX IF EXISTS national_scores_best; -- the order is kept in national_tables now
-- Each table as it is shown, worked out once after every change instead of each time someone looks. A missing one is made again.
-- 'week:' and 'season:' hold everyone in order. 'in:' and a Friday holds how many people predicted that weekend.
CREATE TABLE IF NOT EXISTS national_tables (
  period TEXT PRIMARY KEY,
  list TEXT NOT NULL
);
-- Champions who said yes to having their name on the front page. No row means no.
CREATE TABLE IF NOT EXISTS front_names (
  user_id INTEGER NOT NULL REFERENCES users(id),
  source TEXT NOT NULL,              -- the same as in trophies
  time INTEGER NOT NULL,
  PRIMARY KEY (user_id, source)
);
-- Everyone's place before the newest day of matches, to show who moved up or down.
CREATE TABLE IF NOT EXISTS national_before (
  period TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  position INTEGER NOT NULL,
  PRIMARY KEY (period, user_id)
);
-- Everyone's place at the end of each season, kept for good.
CREATE TABLE IF NOT EXISTS national_finishes (
  season INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  position INTEGER NOT NULL,
  players INTEGER NOT NULL,
  PRIMARY KEY (user_id, season)
);
CREATE INDEX IF NOT EXISTS national_finishes_season ON national_finishes(season, position);
CREATE INDEX IF NOT EXISTS predictions_match ON predictions(match_id);

-- Leagues whose trophies were given out, so nobody gets one twice.
CREATE TABLE IF NOT EXISTS settled_leagues (league_id INTEGER PRIMARY KEY REFERENCES leagues(id));

-- Naira amounts shown in a league's rules. A demo for now: nothing is collected or paid.
CREATE TABLE IF NOT EXISTS league_amounts (
  league_id INTEGER PRIMARY KEY REFERENCES leagues(id),
  first INTEGER NOT NULL,            -- what each person puts in
  second INTEGER NOT NULL            -- not used any more, always 0
);

-- The play-money wallet. One line for every movement: 'add', 'withdraw', 'stake', 'back', 'win'
-- or 'cancel' (a stake returned because a one-on-one bet was called off).
-- Lines are never changed or deleted. Money going out is negative.
CREATE TABLE IF NOT EXISTS wallet (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  league_id INTEGER REFERENCES leagues(id),
  kind TEXT NOT NULL,
  amount INTEGER NOT NULL,
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wallet_user ON wallet(user_id, league_id);
CREATE INDEX IF NOT EXISTS wallet_league ON wallet(league_id);

-- Leagues whose winners were paid, and bets that were called off, so nobody is paid twice.
CREATE TABLE IF NOT EXISTS paid_leagues (league_id INTEGER PRIMARY KEY REFERENCES leagues(id));

-- Players the site owner chose to help look after the site. The owner is not here: that is SITE_OWNER in .env.
CREATE TABLE IF NOT EXISTS admins (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  added INTEGER NOT NULL
);

-- Results a player chose to share. Anyone with the link sees who won, the final table and the winner's predictions.
CREATE TABLE IF NOT EXISTS shared_results (
  league_id INTEGER PRIMARY KEY REFERENCES leagues(id),
  code TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL
);

-- Leagues that were deleted. Everything needed to bring one back is kept here, and nothing is really erased.
CREATE TABLE IF NOT EXISTS deleted_leagues (
  league_id INTEGER PRIMARY KEY REFERENCES leagues(id),
  deleted INTEGER NOT NULL,
  deleted_by INTEGER NOT NULL REFERENCES users(id),
  public INTEGER NOT NULL,           -- was it on Discover?
  paid INTEGER NOT NULL,             -- had the winners been paid already?
  settled INTEGER NOT NULL,          -- were its trophies given out already?
  stakes TEXT NOT NULL,              -- [[player, amount]] that went back to wallets
  members TEXT NOT NULL,             -- [[player, joined]]
  predictions TEXT NOT NULL          -- [[player, match, home, away, created]]
);

-- Every time a league's name changed, so its players can see the old name.
CREATE TABLE IF NOT EXISTS renames (
  id INTEGER PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  old TEXT NOT NULL,
  new TEXT NOT NULL,
  time INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS renames_league ON renames(league_id);

-- Notices for one player: 'joined', 'left' and 'behind' (for the league's creator), 'todo', 'renamed', 'deleted' and 'locked'. See src/news.js.
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  league_id INTEGER NOT NULL REFERENCES leagues(id),
  type TEXT NOT NULL,
  who INTEGER REFERENCES users(id),  -- the player it is about
  old TEXT,                          -- the old name, or for 'todo' and 'behind' the details of who still has to predict
  players INTEGER,                   -- how many are in the league
  time INTEGER NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,   -- 1 = seen, 2 = the player cleared it. Kept, so the same notice isn't sent again
  pushed INTEGER NOT NULL DEFAULT 0  -- when it was sent to their phone
);
CREATE INDEX IF NOT EXISTS notices_user ON notices(user_id, seen);
CREATE INDEX IF NOT EXISTS notices_league ON notices(league_id, type);

-- Where to find each team's badge. See src/teams.js for the ones that don't arrive with the matches.
CREATE TABLE IF NOT EXISTS badges (team TEXT PRIMARY KEY, url TEXT NOT NULL);

-- How many visits each day (days since 1970, in Nigeria). Only totals, such as 'from' + 'whatsapp' = 12. Nothing here is about one person.
CREATE TABLE IF NOT EXISTS traffic (
  day INTEGER NOT NULL,
  kind TEXT NOT NULL,                -- 'visits', 'people', 'from', 'device', 'country', 'hour', 'page' or 'trouble'
  name TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, kind, name)
);

-- Who is logged in to the dashboard. It is separate from being logged in as a player, and ends sooner.
CREATE TABLE IF NOT EXISTS desks (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
-- More about each admin. An admin from before this table existed has no row: they can't see the numbers.
CREATE TABLE IF NOT EXISTS staff (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  made INTEGER NOT NULL,             -- not used any more, always 0
  fresh INTEGER NOT NULL,            -- not used any more, always 0
  numbers INTEGER NOT NULL,          -- 1 = they can see visitors and players
  last INTEGER                       -- when they last logged in to the dashboard
);
-- Each admin's password for the dashboard, scrambled. The owner gives it to them, and it is separate from their player password.
CREATE TABLE IF NOT EXISTS desk_keys (user_id INTEGER PRIMARY KEY REFERENCES users(id), password TEXT NOT NULL);
-- Who gets reminder emails. token is in the link that stops them; last is when the newest one was sent.
CREATE TABLE IF NOT EXISTS mail_on (user_id INTEGER PRIMARY KEY REFERENCES users(id), token TEXT NOT NULL UNIQUE, last INTEGER NOT NULL);
-- The emails each player got, and when. kind: 'leagues' (their own), 'eve' (the evening before the National League), 'national' (the same day),
-- 'ended:ID' for a league that is over, and 'results' for the last day such an email went.
CREATE TABLE IF NOT EXISTS mail_told (user_id INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL, time INTEGER NOT NULL, PRIMARY KEY (user_id, kind)) WITHOUT ROWID;
