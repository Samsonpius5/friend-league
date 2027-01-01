# Comeboard

Make a league with your friends, pick football matches and predict the scores. The best predictor wins.
Leagues are private unless you make them public, which lists them on the Discover page.
Free to play: no money is involved.

| Your prediction | Points | Example, if it ends 2-0 |
|---|---|---|
| Exact score | 5 | 2-0 |
| Right winner and goal difference | 3 | 3-1 |
| Right winner only | 1 | 5-0 |
| Wrong result | 0 | 0-1 |

A draw with the wrong score (1-1 when it ends 2-2) earns 3. If players have the same points, the most exact scores goes first, then the most right goal differences, then the most right winners. If those are equal too, the closest scores win: the fewest goals off over all the matches, where a missed match is 10 off and one match never counts for more than that (`MOST_OFF`), so skipping a match never helps. Leagues made before that rule keep the old one (`closest_leagues`). The numbers in a table are always 1, 2, 3, 4, 5: players who are equal on everything stand A to Z, but still share the place, the money and the trophy (`rank` in `src/scoring.js`). A table says “Ongoing table” until its last match ends, then “Final table”. A missed match counts as wrong.
Players can add a score until kick-off, and change a saved one until 30 minutes before it (`EDIT_STOP` in `src/app.js`). Cup games count the 90-minute score.

## Start it

You need [Node.js](https://nodejs.org) version 24 or newer. Nothing else has to be installed to run it on your computer.

- **Windows:** double-click `start.bat`. Keep the black window open; close it to stop the site.
- **VS Code, or any computer:** open Terminal > New Terminal, type `npm start`, then visit http://localhost:3000.

## Where to change things

| I want to change | Open this file |
|---|---|
| The points | `src/scoring.js` (first lines) |
| The colours | `public/style.css` (first lines) |
| The words on the main page, and the ready-made rules | `public/words.js` |
| The result picture people share | `public/card.js` |
| The pages | `public/app.js` |
| The rules for leagues and accounts (back end) | `src/app.js` |
| Trophies (how many players a league needs) | `src/trophies.js` (first lines) |
| Reminders (how long before kick-off) | `src/push.js` (first lines) |
| Google and Facebook log in | `src/signin.js` |
| Where scores come from | `src/matches.js` |
| What gets stored | `schema.sql` |
| Which database is used | `src/db.js` (computer), `src/worker.js` (Cloudflare) |

Save the file, restart the site and refresh the page. After changing rules, type `npm test` to check nothing broke.

## Use real matches

1. Get a free key at https://www.football-data.org/client/register.
2. Open the file named `.env` and paste the key after `FOOTBALL_DATA_KEY=`. No `.env`? Copy `.env.example` and name the copy `.env`.
3. Restart the site. This week’s matches appear first and the rest of the season fills in over a few hours, and scores are checked every minute while matches are on. Free scores are still delayed at the source.

Never share the `.env` file. Git is set to leave it out.

A league needs 5 to 30 matches (`MIN_MATCHES` and `MAX_MATCHES` in `src/app.js`, `FEWEST` and `MOST_PICKS` in `public/app.js`). A one-on-one can be a single match.
People pick matches by date, country and competition. The list is `COMPETITIONS` at the top of `src/matches.js`.
All 12 competitions of football-data.org's free plan are in it. OpenLigaDB adds the lower German leagues, German cups and women's league, the Europa League, Conference League and Nations League.
Badges come with the matches. `src/teams.js` holds the names and badges for OpenLigaDB's teams.
The FA Cup, Carabao Cup, Spanish, Italian and French cups, and the Turkish league, need a paid plan or another provider.

## Put it online for free

1. Make a free account at https://dash.cloudflare.com/sign-up and confirm your email.
2. Put your football key in `.env` (see above).
3. Double-click `put-online.bat`. Your browser opens so you can sign in and approve.

It prints an address which ends in `workers.dev`. The site's address is https://comeboardng.com (`routes` in `wrangler.jsonc`, renewed every year at Cloudflare). The earlier free address, https://comeboard.pages.dev, still works: the `address` folder passes its visits to the site, and the old address sends people there (`ADDRESS` in `wrangler.jsonc`). To update the site after a change, double-click `put-online.bat` again.
The online site and the copy on your computer have separate players and leagues.
Cloudflare's free plan has daily limits: if they are reached, the site stops until the next day instead of charging you.

To download a backup of the online players and leagues, double-click `back-up.bat`. Publishing does this by itself first, and stops if the backup fails.

## Trophies, levels and the National League

- Other players' predictions stay secret until kick-off, in every league (`isSecret` in `src/app.js`).
- Tables move live with every goal. The arrows compare with the places before the newest day of matches.
- `#/league/ID/table` and `#/top/table` are the full-screen tables, and `/champion` in the same places is the celebration.

- Trophies stay on a player's profile for good, with their story: how many players it was won against, and with how many points. The small gold tag beside a name counts the last 30 days only.
- A league needs 3 people predicting for a winner's trophy, and 5 for second and third.
- **Levels** show experience only. What earns a level is at the top of `src/levels.js`. A match counts once however many leagues it is in, and playing alone earns nothing.
- **The National League** (`src/national.js`) picks up to 10 matches by itself every Tuesday, for Friday to Sunday. How many come from each competition, and the big teams that are chosen first, are lists at the top of that file.
- A season is 4 weekends and a player's best 3 count. The top 3 get a trophy if at least 10 people played. Nobody is ever sent anyone else's scores.

## Looking before joining

Discover cards, invite links and codes all open the same page (`look` in `public/app.js`). It shows the matches, the players, the dare and when it starts. Nobody is in until they press the button there. A one-on-one that is taken or over shows nothing to anyone else.

## How Discover is ordered

Your own public leagues come first, marked "Yours". The rest are ordered by activity: players who have predicted, people who joined in the last two days, brand-new leagues, and leagues whose next match is within a day. Clicks are not counted. The scoring is in `GET /api/explore` in `src/app.js`.

## Dares

- A private league or a one-on-one can have a dare for whoever finishes last. Public leagues and the National League never do, and making a league public removes its dare.
- The ready-made ones are `dares` in `public/words.js`. People can also write their own, up to 120 letters. Dares about money are refused (`readDare` in `src/app.js`).
- The maker can change it until the first match starts. Anyone can pass at any time, even after finishing last. Other players only see that the dare is off, not who passed. If last place is tied, there is no dare.

## One-on-one (switched off)

`DUELS` in `public/words.js` is `false`, so nobody can start one and the site only talks about leagues. Setting it to `true`, best together with `MONEY`, brings it back:

"Challenge your friend" is always private, for two people, and never listed on Discover. Anyone the maker gives the link or code to can say yes or no, and the first person to say yes is in. If both are equal on everything, it's a draw. For more than two people, make a league.

## Play money (switched off)

`MONEY` in `public/words.js` is `false`: there is no wallet, every league is free and nothing on the site mentions money. The records are still in the database, and stakes in games that were not over went back to their owners. Setting it to `true` brings everything below back.

- Every league rule except "Free to play" shows what each person puts in. **It is play money.** Keep the "play money" line in `pay` in `public/words.js` until real payments work.
- Everyone starts with ₦10,000 of play money and can add more for free. Joining with an amount takes the stake from the wallet, and leaving until 30 minutes before the first match gives it back.
- When every match is over, the winners are paid once. Players who tie share what their places get or pay. With "Write my own" rules everyone gets their stake back.
- A one-on-one is then a bet: the winner takes both stakes, and a draw gives them back.
- Every movement is a line in the `wallet` table, and lines are never edited. The code is in `src/wallet.js`, and the highest amount is `MAX_AMOUNT` in `src/app.js`.

## Reminders

Players turn them on under **Account > Reminders**. They get a notification about an hour before a match they haven't predicted.
If someone hasn't finished predicting, they and the person who made the league get a notice 30 minutes after they join, then 1 day, 3 hours and 1 hour before the league's first match. Change the times and words at the top of `src/news.js`.
On iPhone the site must first be added to the Home Screen from Safari. Reminders are free and need the online site.

## Deal with reports

Players can report a league or another player. Three reports from different people take a public league off Discover until you look.

1. Sign up on the site, then put your username in `.env` after `SITE_OWNER=`. No such line? Add it.
2. Double-click `put-online.bat`.
3. On the site, open **Account > Open admin**. Only you and the admins you choose can see that page.
   You add admins there by username, and only you can add or remove them.

## Turn on emails

Until this is done, the site never asks for an email. Once it is on, people can add one when they sign up or on their Account page.
It is always optional. They prove it with a six-digit code, and a wrong one is never saved. Everyone logs in with their username.
Players with an email get one only if they still have matches to predict: for their own leagues 3 hours before kick-off, at most once a week,
and for the National League, if they play it, at 7 in the evening the day before and again 3 hours before kick-off. They also get one when a league ends,
and up to 200 a day for the whole site. They can stop them from any reminder or on their Account page.

1. Make a free account at https://www.brevo.com (300 emails a day).
2. Under **Senders, Domains**, add your own domain and follow its steps. A Gmail address also works for trying it out,
   but Brevo swaps the address and many of those emails land in spam.
3. Under **SMTP & API > API keys**, make a key.
4. In `.env`, put the key after `BREVO_API_KEY=` and your sender address after `EMAIL_FROM=`. No such lines? Add them.
5. Double-click `put-online.bat`.

## Turn on "Continue with Google"

Free, and optional. The button stays hidden until this is done.

1. Go to https://console.cloud.google.com, sign in and create a project called Comeboard.
2. Search for **Google Auth Platform** and fill in the app name and your email. Choose **External**.
3. Under **Clients**, create a client of type **Web application**.
4. Under **Authorised redirect URIs**, add both of these (use your own address in the first one):
   - `https://comeboardng.com/api/auth/google/back`
   - `http://localhost:3000/api/auth/google/back`
5. Copy the client ID and client secret into `.env`, after `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`. No such lines? Add them.
6. Under **Audience**, publish the app so everyone can use it, not only test users.
7. Double-click `put-online.bat`.

**Facebook** works the same way at https://developers.facebook.com, with `/api/auth/facebook/back` at the end of the address.
Its privacy page is `/privacy` on your site, and its data deletion page is `/privacy#delete`. Facebook may also ask to verify a business
before the public can use it. The site asks Facebook users for their email itself.

**Apple** needs the paid Apple Developer Program. There, make an App ID with Sign in with Apple, a Services ID with
your address and `/api/auth/apple/back` as the return URL, and a key. Fill in the four `APPLE_` lines in `.env`:
the Services ID, your Team ID, the key's ID, and the text of the key file on one line. Apple doesn't work on localhost.

## Back up and move

- **The code** is this folder. Copy it anywhere, or keep it on GitHub.
- **The players and predictions on your computer** are in `data/`. This is private and is *not* sent to GitHub, so stop the site and copy that folder yourself to back it up.
- **The online players, leagues and wallets** are at Cloudflare, not on GitHub. `back-up.bat` saves a checked copy in `data/`. Set `BACKUP_FOLDER=` in `.env` to save a second copy in another folder. These files hold private data, so never put them on GitHub.
- **Cloudflare's own rewind** (Time Travel) can put the online database back to any minute of the last 7 days: `npx wrangler d1 time-travel restore DB --timestamp=2026-12-28T15:00:00Z`. Everything after that minute is lost, so make a backup first.
- **To rebuild from a backup file**, make a new empty D1 database, run `npx wrangler d1 execute NAME --remote --file data/THE-FILE.sql`, then put its id in `wrangler.jsonc` and publish. The old database stays untouched.
- **One deleted league** needs none of this. The site owner can bring it back on the Admin page.
- The site is ordinary JavaScript with an SQLite database and no paid parts. It runs on Cloudflare, or on any host with Node and a disk that keeps files.

## If a friend forgets their password

With email turned on, **Forgot password?** sends them a code. Without it, players get a recovery code when they sign up and use that instead. If neither works,
type `npm run reset-password -- theirname`. It shows a new password to give them. For the online site, add `--online` at the end.
This also takes their email off the account, so they add an email again.
First make sure it is really them. Ask something only they know, such as which leagues they play in, and never do it for a username alone.

To show players where to ask for help, put an email address or a link after `SUPPORT_CONTACT=` in `.env`, then publish. Everyone can see it. While it is empty, no contact shows.

## Rights

You may read this code. All rights are reserved, so please ask before reusing it.
