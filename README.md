# PARADOX Treasure Hunt

Website for the TECHFEST PARADOX treasure hunt. Teams register, solve clues one by one, submit an answer (and a photo when needed), and judges score everything after the hunt ends.

## Run it

```
npm install
npm run dev:memory
```

Open http://localhost:3000. The organiser dashboard is at http://localhost:3000/admin/ (login from `.env`: `ADMIN_USERNAME` / `ADMIN_PASSWORD`).

`npm run dev:memory` starts a local test database, so you do not need MongoDB installed. For the real event set `MONGODB_URI` in `.env` and use `npm start`.

`npm run smoke` runs a quick test of the whole flow against a running server (use a fresh database).

## Settings (.env)

| Name | Meaning |
| --- | --- |
| `PORT` | Port to run on (default 3000) |
| `MONGODB_URI` | MongoDB connection string |
| `JWT_SECRET` | Long random string used to sign logins |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | First admin account, created on first start |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Optional. Without them photos are saved in `uploads/` |

## Files

```
server/
  index.js        starts the app
  models.js       database tables
  helpers.js      progress, scoring, CSV, photo checks
  auth.js         login cookies
  routes/auth.js  team and staff login
  routes/team.js  clue, submit, next, hint, photo upload
  routes/admin.js dashboard actions
public/
  index.html      team login / register
  play.html       team play screen
  leaderboard.html
  admin/          organiser login and dashboard
  js/, css/
```

## How the hunt works

- Admin adds clues, then presses **Start hunt**. Teams waiting in the lobby get clue 1.
- Each clue: type an answer, add a photo if required, press **Submit**, then **Next clue** to lock it and move on. One submission per clue.
- Hints cost the points shown. Answers are not marked during the hunt.
- Admin can pause, resume, send a broadcast, and **End hunt** (type END). Ending locks all submissions.
- After the end, judges approve (full points), give partial (half) or reject each submission.
- Admin publishes the leaderboard. Ties go to the team whose last valid answer came first.
- Roles: **admin** can do everything; **judge** sees overview, teams and the evaluation queue.
