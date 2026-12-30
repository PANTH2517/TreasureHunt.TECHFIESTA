# Treasure Hunt

A mobile-first treasure hunt website for TECHFIESTA, with the dark **Paradox** theme. About 100 teams start, and one team wins by finding a hidden box. It runs in **three rounds**:

1. **Campus Treasure Hunt**: teams are split over **5 locations**, each reached by 2–3 different paths of 3–4 clues. At the location they do a small task and upload a photo or video. The **first 10 accepted teams at each location** (50 teams) go through.
2. **Challenge Round**: 5 groups of 10 rotate through **5 challenge stations**. Volunteers enter the points, and the **top 10** go to the final.
3. **Final Treasure Hunt**: all 10 finalists get the same clues to one final location, then a last clue at the same moment. The first team to show the box with the logo to a volunteer wins.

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
- Round 1: the clues of the team's own path, one by one, each with its own timer. Typed answers are **checked straight away**; most clues need a photo of the place too.
- The **location task**: upload a photo or short video, then wait for a volunteer to check it. A rejected task shows the reason and can be sent again.
- **Mystery clues** that appear during Round 1: extra hints, or bonus questions worth points.
- Round 2: the team's group, current station, station timer and full route.
- Round 3: the mystery message, the final clues and the last clue.

**For organisers (admin page)**
- One **next step** button that walks the event through every stage and says what it will do.
- **Task Check** (accept or reject photos and videos), **Round 2 Points**, and **Mystery Clues** (release one now, or all at random times).
- Edit every clue, path, task, location name, station and message, and the numbers: time per clue, teams per location, finalists, time per station.
- Live progress, **Disqualify** and **Reinstate**, a decision log, and the winner form.
- Pause and resume, publish results, and **Show login code** for teams whose email doesn't arrive.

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
- On first start, demo teams (`server/teams.js`) and the draft clues, tasks and mystery clues from `server/hunt.js` are added.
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
When the server starts on a database from before the 3-round version, it adds the draft clues, tasks and mystery clues from `server/hunt.js`, marks the old clues **Not used**, and prints a line in the log. Teams are kept. Then:
1. Press **Restart hunt (testing)** once to clear old answers.
2. Check **Round 1 length**, because the old value is kept.
3. Optional: press **View Questions → Delete unused clues**. The old clues stay in `server/questions.js`.

---

## Running the event

### A week before
- [ ] Push the final code and check the site shows **Live** on Render.
- [ ] Change `ADMIN_PASSWORD` to a strong one that hasn't been shared in chats. Volunteers who check tasks or enter points need it too.
- [ ] Add every team in **Team Management**, with the leader's real email.
- [ ] In **View Questions**, walk every path and replace the draft clues. The last clue of a path must lead to its location. Add other names students use with `|`.
- [ ] Replace the three **DRAFT** Round 3 clues. The Hunt tab shows a red warning until you do.
- [ ] Check the 5 location tasks, the mystery clues, and **Names and messages** in the Hunt tab.
- [ ] Set the rules (time per clue, teams per location, time per station, finalists) and the **Round 1 length**.
- [ ] Do a full practice run, then press **Restart hunt (testing)**.

**Type the real clues in Admin, never in the code.** The GitHub repository is public, so anyone can read the clues and answers in `server/hunt.js`. That matters most for the final location.

### On the day
- [ ] Ask teams to **log in 30–60 minutes before the start**. For any team without an email, use **Show login code**.
- [ ] Follow the green button in the **Hunt** tab:

| Button | What happens |
|---|---|
| **Start Round 1** | Teams are split evenly over the locations and paths, and get their first clue. |
| | *During Round 1: check tasks in **Task Check**, release **Mystery Clues**.* |
| **Close Round 1** | No more answers or tasks. It also closes by itself when the time runs out. |
| **Announce Round 2 teams** | Works once every task that matters is checked. Teams see their group and first station. |
| **Start Round 2** | The first station timer starts. |
| | *Press **Move to station 2, 3, 4, 5** when time is up. Volunteers type points in **Round 2 Points**.* |
| **Close Round 2** | Finish entering the points. |
| **Announce finalists** | Works once every team has all its points. The finalists see the mystery message. |
| **Start Round 3** | All finalists get the first final clue. |
| **Release the final clue** | All finalists see it at the same moment. The box search begins. |
| **End the hunt** | Works once you have saved the winner under **Winner**. |

- [ ] Press **Publish results** at any time, and open `/leaderboard` on the projector. Each round appears there once its teams are announced.
- [ ] **Don't push code during the hunt.** A deploy restarts the server.

---

## Admin guide

Open `/admin` and log in with `ADMIN_PASSWORD`.

| Tab | What you do there |
|---|---|
| **Hunt** | The next-step button, Pause, Refresh all team screens, Publish results, End hunt early, Restart hunt (testing), the Round 1 length, the rules, live progress, the winner form, Disqualify and Reinstate, names and messages, and the decision log. |
| **Task Check** | Round 1 photos and videos, oldest first, with Accept and Reject. Filter by location so each volunteer can take one. |
| **Round 2 Points** | One box per team and station. Points save as soon as you leave the box. The highlighted box is where the group is now. |
| **Mystery Clues** | Add, edit and release extra hints and bonus questions. |
| **Add Question** | A Round 1 path clue (location, path, clue number), a location task, or a Round 3 clue. |
| **View Questions** | Every clue with where it is used, a filter, search, Edit and Delete, and **Delete unused clues**. |
| **Teams** | Each team's answers and photos. |
| **Results** | Every team's Round 1 time, Round 2 points and rank, and result. |
| **Team Management** | Add teams, **Edit leader**, **Show login code**, delete teams. |

**Restart hunt (testing)** wipes all answers, points, disqualifications and the decision log, and resets the hunt to **Not started**. Use it only before the event.

---

## How the hunt works

### Round 1: paths and clues
- When Round 1 starts, teams are split evenly: 100 teams means 20 per location, spread over its paths.
- Clues on a path come in a fixed order. Each has a **timer** (default 15 minutes) counted by the server, so a refresh or a new phone doesn't reset it.
- A wrong answer can be tried again while the timer runs. When it runs out, the team moves on to the next clue. There is no skipping.

### Round 1: location task
- After its last clue, the team sees the task and uploads **one photo (up to 10 MB) or video (up to 40 MB)**.
- A volunteer accepts or rejects it. **Places go by when the team sent it, not by when it was checked.** A rejected task that is sent again counts from the new time.
- The first 10 accepted teams at each location qualify. If fewer than 10 are accepted at a location, those places stay empty.
- If a team is disqualified before Round 2 is announced, the next team at that location moves up.

### Mystery clues
- They appear on every team's screen, only during Round 1. **Release the rest at random times** spreads them over the time left.
- Bonus points are added to the team's **Round 2 total**, once per team.

### Checking answers
The server compares the typed answer with the clue's expected answer:
- capitals, spaces, punctuation and a leading "the", "a" or "an" are ignored;
- one wrong letter is allowed in answers of 5 letters or more, and two in answers of 10 or more;
- other accepted answers are separated with `|`, like `music room | music studio`;
- **if a clue has no expected answer, any typed answer is accepted.** The admin page warns about this.

For **photo clues**, the team needs a photo and the typed place name. The typed name decides whether it's correct, and the photo is kept for organisers to check. After a wrong answer the photo is kept, so the team doesn't upload it again.

Expected answers are never sent to team phones.

### Round 2: stations
- Each group starts at a different station and visits all 5. Each group gets teams from every location.
- The station timer is a guide: groups move only when you press **Move to station…**.
- Total = station points + bonus points. Equal totals are ordered by who finished Round 1 first.
- After **Announce finalists**, points are locked. If a finalist is disqualified, the next team in the ranking moves up.

### Round 3: final
- All finalists get the same clues in the same order, with no timer. Admin shows when each team solved them all.
- The winner is decided on the ground. Save 1st, 2nd and 3rd under **Winner** in the Hunt tab.

### Leaderboards
`/leaderboard` shows the winners, the Round 2 ranking and the qualified teams per location. Each part appears only after **Publish results** and once that round's teams are announced. It refreshes every 15 seconds.

### Pause and unsent answers
- **Pause** freezes the clue timers, the Round 1 clock, the station timer and scheduled mystery clues. **Resume** carries on with the same time left.
- Anything a team typed but didn't send when a round closed is kept as **Unsent when the hunt ended**. It is never counted as correct.

### Login codes
- Each team gets **one code that works for 24 hours**. Only the first **Send login code** sends an email. After that, the page says the code was already emailed, and the team uses the same code again, even after logging out or on another phone. For 100 teams that is about 100 emails.
- **Resend code** emails the same code again, for teams that lost the email: at most once a minute and 3 emails a day per team.
- After 5 wrong tries, the team waits 15 minutes and can then use the same code again.
- **Show login code** in Admin shows the same code and sends no email.
- A team stays logged in on its phone for 2 days.

### The team screen
It checks for changes every 15 seconds (every 5 while waiting for the start), and retries every 3 seconds if the server can't be reached. The countdowns on the phone are only a display: the server's clock decides.

### Not built (organiser decisions)
- The Round 2 challenges are played at the stations, not on the website.
- The website doesn't check locations by GPS. The photos are the proof.
- Photos and videos stay in Cloudinary until you delete them there.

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
This was measured on the old format, before videos and the three rounds. Run it again after deploying.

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
| **Announce Round 2 teams** is refused | Some tasks that could change who qualifies are still unchecked. Open **Task Check**. |
| **Announce finalists** is refused | A team has an empty box in **Round 2 Points**. Enter 0 if it missed a station. |
| **Start Round 1** is refused | The message names the location without clues or a task, or says that old answers must be cleared with **Restart hunt (testing)**. |
| Local: `DBPathInUse` | An old copy of the server is still running. Close it, or end the `mongod` and `node` processes. |

---

## Project files

```
server/index.js         starts the website, leaderboard API, updates older databases
server/dev.js           local run with the built-in test database (npm run dev)
server/models.js        teams, questions, answers, mystery clues, settings
server/hunt.js          draft clues, tasks, stations and messages for a new database (public!)
server/common.js        login cookies, photo uploads, memory cache, answer checking, paths, rounds, ranking
server/mail.js          login code emails (ZeptoMail, Brevo, Gmail)
server/teams.js         demo teams for local testing
server/questions.js     the 122 clues of the old format, kept as a library (not used by the site)
server/routes/team.js   team login, current clue, timers, drafts, answers, tasks, bonus
server/routes/admin.js  hunt steps, task check, points, clues, teams, results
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
