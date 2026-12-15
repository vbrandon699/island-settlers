# Island Settlers (online)

A browser board game for 3 to 6 players ("Up to 4 players" rooms play the original game; "Up to 6 players" rooms play the expansion with a larger island and the special building phase). Friends join a room by code or link and play from their own devices.
Each player sees only their own hand, only the current player can act, and the board updates live for everyone.

Files: `index.html` (home, sign in, sign up, dashboard), `game.html` (lobby and game), `schema.sql` (database),
`config.js` (your Supabase keys), `common.js`, `site.css`. The `dev/` folder holds a fake backend for local testing only.

## Setup (about 20 minutes, all free)

### 1. Supabase project
1. Sign up at https://supabase.com and create a new project (any name and region; save the database password).
2. Open **SQL Editor**, paste all of `schema.sql`, and click **Run**.
3. Open **Project Settings > API**. Copy the **Project URL** and the **anon / publishable key** into `config.js`.

### 2. Sign-in methods (Supabase > Authentication > Sign In / Providers)
- **Guest play:** turn on **Allow anonymous sign-ins**.
- **Email:** on by default. "Confirm email" sends a confirmation link; leave it on or off as you like.
- **Google:** create an OAuth client at https://console.cloud.google.com/apis/credentials
  (type: Web application). Add the callback URL that Supabase shows on the Google provider page under
  "Authorized redirect URIs". Paste the client ID and secret into Supabase and enable it.
- **Discord:** create an app at https://discord.com/developers/applications, open **OAuth2**, add the Supabase callback URL
  as a redirect, and paste the client ID and secret into Supabase's Discord provider.

### 3. Host the site
- **GitHub Pages:** put these files in a GitHub repository, then **Settings > Pages > Deploy from a branch > main / root**.
  Pages is free for public repositories (private ones need a paid plan). The site address is
  `https://<your-username>.github.io/<repo-name>/`.
- Alternative: drag the folder onto https://app.netlify.com/drop.

### 4. Tell Supabase your site address
Supabase > **Authentication > URL Configuration**: set **Site URL** to your site address and add
`https://<your-site>/**` under **Redirect URLs**, so Google, Discord and email links come back to your site.

## Playing
Open the site, play as a guest or sign in, click **Create room**, and send friends the link or 5-letter code.
The host clicks **Start game** once 3 to 6 players are in. Everyone then rolls the dice for turn order: highest goes first, ties roll again.

## Profiles and game history
When an online game ends, the database records the result automatically (a trigger on `games` fills `game_results` and
`player_results`). Each player's **Profile** page (header link, or `index.html#profile`) shows games played, wins, win rate,
average points, win streaks, results by game type, career totals, rivals, and every past game with its final standings.
Click a player's name to see their profile. Guest history stays with that browser's guest account; creating an account
from the guest keeps it. Test games on one device are not recorded.

## Notes
- The anon key in `config.js` is meant to be public. Database rules only let players read and change their own games.
- Hands are private. Everyone's cards, development cards, the card deck and "You stole…" lines are kept in a
  `game_secrets` table that no player can read. The shared game only shows card counts, and each player's page asks the
  database for its own view, so other hands can't be seen even with browser developer tools. The server also shuffles
  the development deck itself, draws the cards, and decides what a steal or Monopoly takes.
- If you set up the database before private hands were added, run all of `schema.sql` again (it is safe to re-run;
  games in progress are moved over).
- Free Supabase projects pause after about a week with no activity. Open the Supabase dashboard to wake one up.

## Testing locally without Supabase
`dev/` runs the real `schema.sql` in a local Postgres:
1. Create a database, then load `dev/pg-stub.sql` (a few Supabase pieces) and `schema.sql` into it.
2. `npm i pg`, then `node dev/pg-shim.mjs` (set `PGURL` if your database isn't `postgres://postgres@localhost:5433/t1`).
3. Copy the site to a temp folder, swap the Supabase script tag for `dev/mock-supabase.js`, serve it on port 8123,
   and open `index.html?as=u1`, `?as=u2`, `?as=u3` in tabs of one browser. `node dev/t.mjs` plays a whole game automatically.

## Test mode (one device)
On the dashboard, **Test game (one device)** starts a game where you control every seat from one screen.
It switches automatically to whoever needs to act (discarding on a 7, answering a trade offer, then the current player),
or you can pick a seat yourself. Test games are kept in this browser only and never touch Supabase.
Direct link: `game.html?test=4` (3 to 6 players; add `&exp=1` for the expansion with 3 or 4; 5 and 6 are always the expansion).

## Making updates show up
GitHub Pages lets browsers cache pages for up to 10 minutes. Each time you change the site, bump the number in
`version.json` and the matching `BUILD="…"` at the top of `index.html` and `game.html` (all three must agree).
Open pages that see a newer `version.json` reload themselves once with a fresh copy.
Also bump `?v=` on `site.css` / `common.js` in `index.html`, and on `sfx.js` in `game.html`, when those files change.
