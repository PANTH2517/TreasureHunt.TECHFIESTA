# Treasure Hunt

A mobile-first treasure hunt website for TECHFIESTA, with the dark **Paradox** theme. It runs in **two rounds**:

1. **Main round**: every team solves **15 timed clues**. The **top 4** teams (most clues solved, then whoever got there first) go to the final round, and the next 2 are **standby**.
2. **Final round**: the organisers start it, the top 4 get **one final clue** at the same moment, and whoever solves it fastest is **1st**, then 2nd, 3rd and 4th. The final round has its own leaderboard.

Built to run on **free plans**: Render (website and server), MongoDB Atlas (database), Cloudinary (photos), and Brevo with a Gmail backup (login emails). Tested with **250 teams** on the live site.

---

## Contents

1. [Features](#features)
2. [Run it on your computer](#run-it-on-your-computer)
3. [Settings (.env)](#settings-env)
4. [Deploy](#deploy)
5. [Running the event](#running-the-event)
6. [Admin guide](#admin-guide)
7. [How the hunt works](#how-the-hunt-works)
8. [Load testing](#load-testing)
9. [Moving to another region](#moving-to-another-region)
10. [Troubleshooting](#troubleshooting)
11. [Project files](#project-files)

---

## Features

**For teams (phone screen)**
- Log in with the team name and a 6-digit code sent to the leader's email. There are no passwords, and one code works all day.
- A **Get ready** screen until the organisers press **Start hunt**.
- 15 main clues in the team's own random order, each with its own **15-minute timer**. When it runs out, the team moves on to the next clue.
- Typed answers are **checked straight away**. A wrong answer can be tried again, and the timer keeps running.
- Photo clues need a **photo and the typed place name**.
- After the main round, the screen says whether the team is in the **top 4**, on **standby**, or out.
- The top 4 get the **final clue** when the organisers start the final round.
- A **Skip this clue** link (a skipped clue counts as not solved).
- After results are published: the final place (1st–4th) for finalists, or the main-round rank for everyone else.

**For organisers (admin page)**
- Start, pause and resume the hunt, then **Close main round → Start final round → Close final round**.
- Choose which clues are **Main**, which one is the **Final**, and which are **Not used**, and set the expected answers.
- Set the **time per clue** and the **main round length**.
- Live progress and ranking for every team, the **top 4** with their final times and places, the **2 standby** teams, **Disqualify** (the next standby moves up) and **Reinstate**, with a decision log.
- A separate **Final round · Top 4** leaderboard in Results and on the public leaderboard page.
- Look at each team's answers and photos.
- Add teams, edit leaders, and **Show login code** for teams whose email doesn't arrive.

---

## Run it on your computer

Needs **Node.js 20 or newer**.

```powershell
npm install
```
```powershell
npm run dev
```

Open http://localhost:3000 and pick **Participant** or **Admin**.

- `npm run dev` uses a built-in test database stored in your home folder (`.treasure-hunt-devdb`), so data stays between restarts. You don't need MongoDB installed.
- On first start, demo teams (`server/teams.js`) and the 16 hunt clues from `server/questions.js` are added.
- Without email settings, login codes are printed in the server window instead of emailed.
- The admin password is `ADMIN_PASSWORD` in `.env`.

To use a real database instead, set `MONGODB_URI` in `.env` and run `npm start`.

---

## Settings (.env)

Copy `.env.example` to `.env` and fill it in. On Render, the same names go under **Environment**.

| Name | Needed | What it is |
|---|---|---|
| `MONGODB_URI` | Yes, live | Atlas connection string, with the database name before the `?` |
| `ADMIN_PASSWORD` | Yes | Password for the admin page. Use a long one. |
| `JWT_SECRET` | Yes, live | Long random text used to sign login cookies |
| `CLOUDINARY_URL` | Yes, live | Cloudinary key, like `cloudinary://123:abc@your-cloud` |
| `BREVO_API_KEY` | Recommended | Brevo API key for login emails |
| `BREVO_SENDER` | With Brevo | The sender email you verified in Brevo |
| `GMAIL_USER` | Recommended | Gmail address used as the email backup |
| `GMAIL_APP_PASSWORD` | With Gmail | 16-letter Gmail app password |
| `MAIL_FROM_NAME` | No | Sender name in emails. Default: `Treasure Hunt` |
| `ZEPTOMAIL_TOKEN` | No | Zoho ZeptoMail "Send Mail token", if you move to ZeptoMail |
| `ZEPTOMAIL_FROM` | With ZeptoMail | Sender on your own domain, like `hunt@yourfest.in` |
| `NODE_ENV` | Live | `production` on Render (makes cookies secure) |
| `PORT` | No | Local port. Default: `3000` |

Without `CLOUDINARY_URL`, photos are saved in an `uploads/` folder. That's fine locally, but on Render they're lost on every restart.

**Never commit `.env`.** It's already in `.gitignore`.

---

## Deploy

All steps use free plans. Pick the **same region** for Render and Atlas, close to your players. For India, use **Singapore** for Render and **Mumbai** or **Singapore** for Atlas.

### 1. MongoDB Atlas (database)
1. Create a free **M0** cluster on **AWS**, region **Mumbai (ap-south-1)** or **Singapore**.
2. **Database Access**: add a user. Use only letters and numbers in the password (`@`, `#` and `/` break the link).
3. **Network Access**: add `0.0.0.0/0`, since Render's free plan has no fixed address.
4. **Connect → Drivers**: copy the link and add the database name before the `?`:
   ```
   mongodb+srv://USER:PASS@cluster0.xxxxx.mongodb.net/TreasureHunt?retryWrites=true&w=majority
   ```

### 2. Cloudinary (photos)
1. Sign up free.
2. On the dashboard, copy the **API environment variable** (`cloudinary://...`) into `CLOUDINARY_URL`.

### 3. Login emails

The server tries **ZeptoMail → Brevo → Gmail**, in that order, and uses the first one that is set up and works.

**Brevo (main, free 300 emails a day)**
1. Sign up at brevo.com.
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: add the club email and confirm it from the email Brevo sends.
3. **SMTP & API → API keys → Generate a new API key**, then set `BREVO_API_KEY` and `BREVO_SENDER`.
4. **Security → Authorised IPs**: turn IP blocking **off**. Render's address changes, so Brevo would otherwise refuse it.

**Gmail (backup, about 500 a day)**
1. On the club Gmail, turn on **2-Step Verification** (myaccount.google.com → Security).
2. Open myaccount.google.com/apppasswords, create one named "Treasure Hunt", and copy the 16 letters.
3. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD`.

**ZeptoMail (later, needs your own domain)**: verify the domain, create a Mail Agent, then set `ZEPTOMAIL_TOKEN` and `ZEPTOMAIL_FROM`. No code change is needed.

### 4. Render (website and server)
1. Push this project to GitHub.
2. Render → **New → Web Service** → pick the repository.
3. Settings:

   | Field | Value |
   |---|---|
   | Region | **Singapore** (can't be changed later) |
   | Branch | `main` |
   | Build command | `npm install --omit=dev` |
   | Start command | `npm start` |
   | Instance type | Free, or Starter for the event week |
   | Health check path | `/api/health` (under Advanced) |

4. Add the environment variables from [Settings](#settings-env), with `NODE_ENV=production` and `NODE_VERSION=22`.
5. When it shows **Live**, open `https://YOUR-APP.onrender.com/api/health`. It should show `{"ok":true}`.

The Render link is the full website: `/` for teams, `/admin` for organisers, `/leaderboard` for results.

`render.yaml` holds the same settings for **New → Blueprint** deploys. It doesn't set a region, so Blueprint deploys go to Oregon (US).

### 5. Keep it awake (free plan)
Render's free server sleeps after 15 minutes without visits, and the next visit then waits 30–60 s. To prevent that, create a free monitor at **uptimerobot.com** that opens `https://YOUR-APP.onrender.com/api/health` every 5 minutes.

### Updating a database from an older version
When the server starts on a database made before the competition version, it does two things by itself and prints a line in the Render log for each:
- If no clue is marked Main or Final yet, it marks the 15 main clues and the final from `server/questions.js`.
- It copies expected answers from `server/questions.js` into those clues if they have none. It never overwrites an answer typed in Admin, and skips clues whose text was edited.

Then press **View Questions → Delete unused clues** once to remove the old clues the hunt doesn't use. They stay in `server/questions.js`, so they can be added back later.

---

## Running the event

### A week before
- [ ] Push the final code and check the site shows **Live** on Render.
- [ ] Change `ADMIN_PASSWORD` to a strong one that hasn't been shared in chats.
- [ ] Add every team in **Team Management**, with the leader's real email.
- [ ] In **View Questions**, check there are 15 **Main** clues and one **Final**, and that **every expected answer** matches what students call the place. Add other names with `|`.
- [ ] In the **Hunt** tab, set **Time per clue** (default 15 minutes) and the **Main round length**. It should be at least 15 clues × the time per clue: 225 minutes or more for 15 minutes a clue. The page shows a red warning if it's too short.
- [ ] Send yourself a test login code and check that it arrives, including in spam.
- [ ] Run a [load test](#load-testing), then press **Restart hunt (testing)**.
- [ ] Optional: switch Render to **Starter** ($7/month, charged by the day) for the event week. It never sleeps and has 5× the CPU.

### On the day
- [ ] Ask teams to **log in 30–60 minutes before the start**, so 250 logins don't hit the server in the same minute. A login lasts 2 days.
- [ ] Tell teams to check spam for the code. For any team without an email, use **Show login code**.
- [ ] Check Admin shows **Not started** and no red warning, then press **Start hunt**.
- [ ] Watch **Live team progress** in the Hunt tab.
- [ ] When main-round time is up, press **Close main round** (it also closes by itself when the main round clock runs out).
- [ ] Check the **Top 4** and **standby** teams, and look at their photos in **Teams**. If a team broke the rules, **Disqualify** it with a reason: the first standby team moves up.
- [ ] Press **Start final round**. The top 4 get the final clue at the same moment.
- [ ] When all 4 have solved it, or time is up, press **Close final round**. Teams then see "The game is over. Submissions are now closed."
- [ ] Press **Publish results** so teams see their place, and open `/leaderboard` on the projector.
- [ ] **Don't push code during the hunt.** A deploy restarts the server.

---

## Admin guide

Open `/admin` and log in with `ADMIN_PASSWORD`.

| Tab | What you do there |
|---|---|
| **Hunt** | **Start / Pause / Resume** (one button), **Refresh all team screens**, **End hunt**, **Publish results**, **Restart hunt (testing)**, and the main round length. Below that is the **competition panel**: warnings, time per clue, the final clue and its answer, the round buttons (**Close main round**, **Start final round**, **Close final round**), live ranking, the top 4 with final times and places, standby teams, **Disqualify**, **Reinstate**, and the decision log. |
| **Add Question** | Clue text, an optional picture, the **expected answer** (only admins see it), the answer type (**Typed answer** or **Photo + place name**), and **Use in hunt**: Main, Final or Not used. Marking a clue as Final makes the old final "Not used". |
| **View Questions** | Every clue with its **Use in hunt** tag, a filter, search, Edit and Delete, and **Delete unused clues**. The line at the top shows how many are Main and whether the final is set. |
| **Teams** | Each team's answers: correct, time ran out, or skipped, how many tries it took, and any photos. |
| **Results** | Two tables: **Final round · Top 4** (place, final time) and **Main round** (rank, clues solved, missed, time, status). |
| **Team Management** | Add teams, **Edit leader**, **Show login code**, delete teams. |

**End hunt** and **Close final round** do the same thing: both stop all answers. Use **Close main round** to end only the main round.

**Restart hunt (testing)** wipes all answers, disqualifications and the decision log, and resets the hunt to **Not started**. Use it only before the event.

---

## How the hunt works

### Main clues
- Every team plays the **same 15 main clues**, each team in its own random order.
- Each clue has its own **timer** (default 15 minutes), counted by the server, so a refresh or a new phone doesn't reset it.
- A **correct** answer moves the team to the next clue straight away.
- A **wrong** answer says "Not the right answer. Try again", and the team stays on the same clue with the timer still running.
- If the timer runs out, the clue is recorded as **Time ran out** and the team gets the next clue.
- **Skip this clue** moves on at once. Skipped and timed-out clues simply count as not solved.
- The main round ends when you press **Close main round**, or by itself when the **main round length** runs out. Clues a team hadn't reached by then count as not solved.

### Checking answers
The server compares the typed answer with the clue's expected answer:
- capitals, spaces, punctuation and a leading "the", "a" or "an" are ignored;
- one wrong letter is allowed in answers of 5 letters or more, and two in answers of 10 or more;
- other accepted answers are separated with `|`, like `music room | music studio`;
- **if a clue has no expected answer, any typed answer is accepted.** The admin page warns about this.

For **photo clues**, the team needs a photo and the typed place name. The typed name decides whether it's correct, and the photo is kept for organisers to check. After a wrong answer the photo is kept, so the team doesn't upload it again.

Expected answers are never sent to team phones.

### Main round ranking (who goes to the final)
- Teams are ranked by **clues solved**, most first.
- Teams with the same number solved are ranked by **who reached it first**: the main-round clock time of their last correct answer. Paused time doesn't count.
- Places 1–4 are the **Top 4** and go to the final round. Places 5–6 are **Standby**. A team needs at least 1 solved clue to qualify.
- While the main round runs, this ranking changes live. When you close the main round, it stops changing.
- **Disqualify** needs a reason. The team drops to the bottom and the first standby team moves into the top 4. Both steps go into the decision log. **Reinstate** puts the team back in its place.

### Final round
- Press **Start final round** after closing the main round. The top 4 get the **same final clue at the same moment**. Every other team's screen says the final is being played by the top 4.
- The final has no per-clue timer. A wrong answer can be tried again until you close the final round.
- Each finalist's **final time** is counted from when you pressed Start final round until they solved it, not counting paused time.
- **Places 1st–4th** go by final time, fastest first. Finalists who haven't solved it are placed after those who have, in main-round order.
- If you disqualify a finalist during the final, the first standby team moves up and gets the final clue straight away, but its time still counts from the start of the final.
- **Close final round** ends the hunt: every answer is refused with "The game is over. Submissions are now closed." Admin keeps working.

### Leaderboards
After **Publish results**, `/leaderboard` shows two tables and refreshes itself every 15 seconds, so it can stay on a projector:
- **Final round · Top 4**: place, team and final time (appears once the final round has started);
- **Main round**: every team's rank, clues solved, time and Top 4 / Standby tag.

Finalists see their final place and final time on their phone. Everyone else sees their main-round rank.

### Pause and unsent answers
- **Pause** freezes every clue timer, the main round clock and the final round time. **Resume** carries on with the same time left.
- Anything a team typed but didn't send when a round closed is kept as **Unsent when the hunt ended**. It is never counted as correct.

### Login codes
- Each team gets **one code that works for 24 hours**. Only the first **Send login code** sends an email. After that, the page says the code was already emailed, and the team uses the same code again, even after logging out or on another phone. For 250 teams that is about 250 emails.
- **Resend code** emails the same code again, for teams that lost the email: at most once a minute and 3 emails a day per team.
- After 5 wrong tries, the team waits 15 minutes and can then use the same code again.
- **Show login code** in Admin shows the same code and sends no email.
- A team stays logged in on its phone for 2 days.

### The team screen
It checks for changes every 15 seconds (every 5 while waiting for the start), and retries every 3 seconds if the server can't be reached. The countdowns on the phone are only a display: the server's clock decides.

### Not built (organiser decisions)
- **Ties**: teams with the same clues solved and the same time to the second are ordered by team name. Two finalists with the same final time to the second are ordered by main-round rank.
- When **both standby teams are used up**, the next team in the main-round ranking becomes standby automatically. There is no "leave the slot empty" option.
- Photos accept any image type up to 10 MB, and are kept in Cloudinary until you delete them there.
- Bonus clues are switched off and points don't count.

---

## Load testing

Two scripts test a running site, locally or live. Both:
- create their own bot teams and delete them at the end, even if stopped with **Ctrl+C**;
- **send no emails**, because they get codes from the admin "Show login code" feature;
- refuse to run unless the hunt is **Not started** with **0 answers**, so they can't damage a real hunt;
- upload test photos to Cloudinary, which you can delete from its Media Library afterwards.

### Real browsers plus light bots: `browsertest.js`
Real Chrome windows play the team page exactly like a phone, and light bots add server load cheaply.

One-time setup:
```powershell
npm install
```
```powershell
npx playwright install chromium
```

Run it (250 teams: 100 browsers + 150 light bots):
```powershell
$env:BASE="https://YOUR-APP.onrender.com"; $env:ADMIN_PASSWORD="your-admin-password"; $env:BOTS="100"; $env:LIGHT_BOTS="150"; $env:SHOW="0"; node browsertest.js
```

| Setting | Default | Meaning |
|---|---|---|
| `BOTS` | 20 | Real browser players. About 100 is the limit for a 16 GB laptop. |
| `LIGHT_BOTS` | 0 | Lightweight players that make the same requests without a browser |
| `MINUTES` | 4 | How long the hunt runs |
| `SHOW` | 0 | `1` opens visible windows. Use it with 10 or fewer bots. |

It reports how long players wait for each step, and saves screenshots of any problem in `bot-screens/`.

### API bots only: `loadtest.js`
A lighter test that pushes many teams straight at the server:
```powershell
$env:BASE="https://YOUR-APP.onrender.com"; $env:ADMIN_PASSWORD="your-admin-password"; $env:TEAMS="250"; node loadtest.js
```
Settings: `TEAMS` (250), `MINUTES` (4), `PHOTO_KB` (150).

### Results so far (live, Render free plan, Oregon)
250 teams (150 browsers + 100 light bots) for 4 minutes: 698 answers, no crashes and no lost answers. Answers took about 2 s. Logins took 10–17 s because all 250 logged in within seconds on 0.1 CPU. Spreading logins out, using Starter, or moving to Singapore each improve this.

---

## Moving to another region

A Render service and an Atlas free cluster can't change region, so you create new ones and copy the data across.

1. **Atlas**: create a new project with a free M0 cluster in the new region, following [Deploy step 1](#1-mongodb-atlas-database).
2. **Copy the data**. `copydb.js` copies every collection to an empty database and never changes the old one:
   ```powershell
   $env:FROM_URI="old-connection-string"; $env:TO_URI="new-connection-string"; node copydb.js
   ```
3. **Render**: create a new Web Service in the new region, following [Deploy step 4](#4-render-website-and-server), with the new `MONGODB_URI`.
4. Check `/api/health` and the admin page, then point UptimeRobot at the new address and share the new link.
5. Suspend the old Render service, and delete it after the event.

A new `JWT_SECRET` logs every team out once. That's fine before the event.

---

## Troubleshooting

| Problem | Cause and fix |
|---|---|
| Render log: `querySrv ENOTFOUND _mongodb._tcp...` | The Atlas password contains `@` or another special character. Write `@` as `%40`, or use a letters-and-numbers password. |
| Render log: `bad auth : authentication failed` | Wrong Atlas username or password in `MONGODB_URI`. Reset it under **Database Access**. |
| Render log: `db already exists with different case` | The database name in `MONGODB_URI` differs only in capitals from an existing one. Use the exact existing name, like `/TreasureHunt`. |
| Login code email never arrives | Check spam. In Brevo, turn off **Authorised IPs** blocking. Check the Gmail backup settings. Use **Show login code** meanwhile. |
| `Your code was already emailed several times today` | That team pressed **Resend code** 3 times. Use **Show login code**. |
| Team screen is blank or stuck | Pull down to refresh. If the server just woke up, wait a minute, or set up UptimeRobot. |
| First visit takes about a minute | The free server was asleep. See [Keep it awake](#5-keep-it-awake-free-plan). |
| Bot test: `Admin login failed` | `BASE` is wrong (`https://` written twice, or a placeholder left in) or `ADMIN_PASSWORD` is wrong. |
| Bot test: `The hunt must be "Not started"` | Press **Restart hunt (testing)** in Admin. The message shows what it found. |
| Bot test: `Executable doesn't exist ... chrome.exe` | Run `npx playwright install chromium` once in your own terminal. |
| Any answer is accepted for a clue | That clue has no expected answer. Add one in **View Questions → Edit**. |
| Teams say a right answer is refused | Add the name they use to the expected answer, separated with `\|`, like `OAT \| amphitheatre`. |
| Top 4 teams don't see the final clue | The final round only starts when you press **Close main round** and then **Start final round**. Also check that one clue is marked **Final** (red warning in the Hunt tab). |
| Local: `DBPathInUse` | An old copy of the server is still running. Close it, or end the `mongod` and `node` processes. |

---

## Project files

```
server/index.js         starts the website, leaderboard API, updates older databases
server/dev.js           local run with the built-in test database (npm run dev)
server/models.js        teams, questions, answers, settings
server/common.js        login cookies, photo uploads, memory cache, answer checking, ranking
server/mail.js          login code emails (ZeptoMail, Brevo, Gmail)
server/teams.js         demo teams for local testing
server/questions.js     all 122 clues; the 16 marked main/final (with answers) go into a new database
server/routes/team.js   team login, current clue, timers, drafts, answers, skip
server/routes/admin.js  hunt control, competition, questions, teams, disqualify, results
public/index.html       login page
public/lobby.html       waiting room before the start
public/play.html        team screen
public/leaderboard.html full leaderboard
public/admin.html       admin page
public/style.css        Paradox theme
public/api.js           small helper for calling the server
render.yaml             Render Blueprint settings
browsertest.js          load test with real browsers and light bots
loadtest.js             load test with API bots
copydb.js               copies the database to a new cluster
.env.example            settings template
```

**Important for hosting:** keep Render at **1 instance**. The server keeps settings, teams, clues and the leaderboard in memory for speed, so two copies would disagree with each other.
