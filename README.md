# Friend League

Make a league, pick football matches, invite your friends and predict the scores. The best predictor wins.
Free to play: no money is involved.

| Your prediction | Points | Example, if it ends 2-0 |
|---|---|---|
| Exact score | 5 | 2-0 |
| Right goal difference | 3 | 3-1 |
| Right winner only | 1 | 5-0 |
| Wrong result | 0 | 0-1 |

A draw with the wrong score (1-1 when it ends 2-2) earns 3. Ties are split by the most exact scores.
Predictions lock when submitted and close at kick-off. Cup games count the 90-minute score.

## Start it

You need [Node.js](https://nodejs.org) version 24 or newer. Nothing else has to be installed.

- **Windows:** double-click `start.bat`. Keep the black window open; close it to stop the site.
- **VS Code, or any computer:** open Terminal > New Terminal, type `npm start`, then visit http://localhost:3000.

## Where to change things

| I want to change | Open this file |
|---|---|
| The points | `src/scoring.js` (first lines) |
| The colours | `public/style.css` (first lines) |
| The words and pages | `public/app.js` |
| The rules for leagues and accounts (back end) | `src/app.js` |
| Where scores come from | `src/matches.js` |
| What gets stored | `schema.sql` |
| Which database is used | `src/db.js` |

Save the file, restart the site and refresh the page. After changing rules, type `npm test` to check nothing broke.

## Use real matches

1. Get a free key at https://www.football-data.org/client/register.
2. Open the file named `.env` and paste the key after `FOOTBALL_DATA_KEY=`. No `.env`? Copy `.env.example` and name the copy `.env`.
3. Restart the site. Matches for the next 7 days appear, and scores update every 5 minutes. Free scores are delayed.

Never share the `.env` file. Git is set to leave it out.

## Back up and move

- **The code** is this folder. Copy it anywhere, or keep it on GitHub.
- **The players and predictions** are in `data/`. This is private and is *not* sent to GitHub, so stop the site and copy that folder yourself to back it up.
- The site is ordinary JavaScript with an SQLite database and no paid parts. It runs on any host with Node and a disk that keeps files. Hosts without one need a new `src/db.js`.

## If a friend forgets their password

Type `npm run reset-password -- theirname`. It shows a new password to give them.

## Rights

You may read this code. All rights are reserved, so please ask before reusing it.
