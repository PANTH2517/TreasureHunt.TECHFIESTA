# Treasure Hunt

A mobile-first treasure hunt website with the dark **Paradox** theme. Teams log in with a code emailed to their leader, solve clues one by one (by text, photo or both), and organisers accept or reject each answer from a plain admin page.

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
- Log in with the team name and a 6-digit code sent to the leader's email. There are no passwords.
- A **Get ready** screen until the organisers press **Start hunt**, then the first clue decrypts on screen.
- **Hunt time** card with the time left, which turns amber and then red near the end.
- Each team gets the clues in its own random order.
- Answer by text, photo, or both, depending on the clue. Photos are shrunk on the phone before upload.
- Nothing is lost: typed answers and attached photos are saved as the team works, and sent automatically when the time runs out.
- Timed **bonus clues** with a countdown and extra points.
- Once results are published: the team's rank, points and clues solved, plus a button to the full leaderboard with their row highlighted.

**For organisers (admin page)**
- One button to **Start**, **Pause** and **Resume** the hunt, plus **End hunt** and **Publish results**.
- Add, edit and delete clues, with an optional picture and an expected answer only admins see.
- Review each team's answers and press **Accept** or **Reject**.
- Add teams, edit leaders, and **Show login code** for teams whose email doesn't arrive.
- Live leaderboard.

---

## Run it on your computer

Needs **Node.js 20 or newer**.

```powershell
npm install
npm run dev
```

Open http://localhost:3000 and pick **Participant** or **Admin**.

- `npm run dev` uses a built-in test database stored in your home folder (`.treasure-hunt-devdb`), so data stays between restarts. You don't need MongoDB installed.
- On first start, demo teams (`server/teams.js`) and last year's 122 clues (`server/questions.js`) are added.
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

---

## Running the event

### A week before
- [ ] Push the final code and check the site shows **Live** on Render.
- [ ] Change `ADMIN_PASSWORD` to a strong one that hasn't been shared in chats.
- [ ] Add every team in **Team Management**, with the leader's real email.
- [ ] Check the clues in **View Questions** and delete the ones you won't use.
- [ ] Set the **Hunt length** and **Bonus clues** in the **Hunt** tab.
- [ ] Send yourself a test login code and check that it arrives, including in spam.
- [ ] Run a [load test](#load-testing), then press **Restart hunt (testing)**.
- [ ] Optional: switch Render to **Starter** ($7/month, charged by the day) for the event week. It never sleeps and has 5× the CPU.

### On the day
- [ ] Ask teams to **log in 30–60 minutes before the start**, so 250 logins don't hit the server in the same minute. A login lasts 2 days.
- [ ] Tell teams to check spam for the code. For any team without an email, use **Show login code**.
- [ ] Check Admin shows **Not started** with 0 answers, then press **Start hunt**.
- [ ] Keep Admin open, and review answers in the **Teams** tab as they arrive.
- [ ] **Don't push code during the hunt.** A deploy restarts the server.

### After
- [ ] Finish reviewing answers, then press **Publish results**. Teams see their rank on their screen.
- [ ] Screenshot the **Results** tab to keep a record.

---

## Admin guide

Open `/admin` and log in with `ADMIN_PASSWORD`.

| Tab | What you do there |
|---|---|
| **Hunt** | **Start / Pause / Resume** (one button), **Refresh all team screens**, **End hunt**, **Publish / Hide results**, **Restart hunt (testing)**. Set the hunt length and the bonus clue settings. |
| **Add Question** | Clue text, points, expected answer (admins only), how teams answer, and an optional picture. |
| **View Questions** | Edit or delete clues. Deleting a clue also deletes its answers. |
| **Teams** | Pick a team and press **Accept** or **Reject** on each answer. The red number shows how many answers wait for review. |
| **Results** | Leaderboard: points, then clues solved, then earliest finish. |
| **Team Management** | Add teams, **Edit leader**, **Show login code**, delete teams. |

**Restart hunt (testing)** wipes all answers and resets the hunt to **Not started**. Use it only before the event.

---

## How the hunt works

1. **Before the start**, teams can log in but only see **Get ready**. Answers are refused.
2. **Start hunt** begins the clock. Every team gets its first clue straight away, in its own random order.
3. Each clue's **How teams answer** setting is one of: Text only, Photo only, Text and photo (both needed), or Text or photo (either one). The team screen shows only the boxes that clue needs.
4. **Bonus clues**: one random clue in every 10 (changeable) is timed. Answering within the time limit (default 5 minutes) gives extra points (default +5). After that the team can still answer for normal points. The countdown starts only after the clue has decrypted, and pausing freezes it.
5. **Pause** freezes the clock and the bonus timers. Teams see a paused screen.
6. When the time is up, or on **End hunt**, the hunt ends. Any unsent answer for a team's current clue is sent for them and marked **Auto-submitted**.
7. Only **accepted** answers score points.
8. **Publish results** shows each team its rank, points and clues solved, with a link to the full leaderboard.

**Login codes**
- A code works for 10 minutes and allows 5 wrong tries.
- Asking again within a few minutes sends the same code. A new code can be asked for every 60 seconds, up to 6 times an hour per team.
- A team stays logged in on its phone for 2 days.

**The team screen** checks for changes every 15 seconds (every 5 while waiting for the start), and retries every 3 seconds if the server can't be reached.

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
| `Too many codes asked for this hour` | That team asked 6 times. Use **Show login code**. |
| Team screen is blank or stuck | Pull down to refresh. If the server just woke up, wait a minute, or set up UptimeRobot. |
| First visit takes about a minute | The free server was asleep. See [Keep it awake](#5-keep-it-awake-free-plan). |
| Bot test: `Admin login failed` | `BASE` is wrong (`https://` written twice, or a placeholder left in) or `ADMIN_PASSWORD` is wrong. |
| Bot test: `The hunt must be "Not started"` | Press **Restart hunt (testing)** in Admin. The message shows what it found. |
| Bot test: `Executable doesn't exist ... chrome.exe` | Run `npx playwright install chromium` once in your own terminal. |
| Local: `DBPathInUse` | An old copy of the server is still running. Close it, or end the `mongod` and `node` processes. |

---

## Project files

```
server/index.js         starts the website, leaderboard API
server/dev.js           local run with the built-in test database (npm run dev)
server/models.js        teams, questions, answers, settings
server/common.js        login cookies, photo uploads, memory cache, leaderboard
server/mail.js          login code emails (ZeptoMail, Brevo, Gmail)
server/teams.js         demo teams for local testing
server/questions.js     last year's 122 clues, added once to an empty database
server/routes/team.js   team login, current clue, drafts, answers
server/routes/admin.js  hunt control, questions, teams, reviews, results
public/index.html       login page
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
