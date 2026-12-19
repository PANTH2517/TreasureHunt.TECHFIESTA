# Treasure Hunt

A mobile-first treasure hunt website with the dark **Paradox** theme. Teams log in with a code emailed to their leader, complete timed main questions and a common final question, then the site selects four qualifiers and two standby teams after admin closes the final round. Organisers determine the actual 1st–4th places later through offline mini competitions.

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
8. [Final competition technical specification](#final-competition-technical-specification)
9. [Load testing](#load-testing)
10. [Moving to another region](#moving-to-another-region)
11. [Troubleshooting](#troubleshooting)
12. [Project files](#project-files)

---

## Features

**For teams (phone screen)**
- Log in with the team name and a 6-digit code sent to the leader's email. There are no passwords.
- A **Get ready** screen until the organisers press **Start hunt**.
- The configured main questions, each with a server-authoritative timer. The default is 15 questions and 15 minutes per question.
- Wrong answers can be retried without resetting the question timer. Correctly completing every required main question unlocks the common final question.
- For a photo question, enter the place name and upload photo evidence. The text answer controls progression; the evidence is kept for human verification after the event.
- Draft answers and attached photos can be saved while working; a draft is not a submitted or correct answer.
- Timed **bonus clues** with a countdown and extra points.
- After final-round closure, the frozen qualification results show the four qualifying teams and two standby teams. Actual places are decided later offline.

**For organisers (admin page)**
- Start the main hunt, configure question count/timer, and explicitly close the final round. Pause/resume behavior is subject to the organiser decision documented below.
- Add, edit and delete clues, with an optional picture and an expected answer only admins see.
- Configure the main-question count and timer, close the final round, and manage qualification, disqualification and standby promotion.
- Review retained photo evidence after the event. Human photo verification does not decide whether a text answer advances during the hunt.
- Add teams, edit leaders, and **Show login code** for teams whose email doesn't arrive.
- View the frozen qualification and standby lists and their audit history.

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
- [ ] Configure the main-question set/count and per-question timer (defaults: 15 questions, 15 minutes).
- [ ] Confirm the common final question, accepted answer alternatives, and photo evidence settings.
- [ ] Check the **Bonus clues** settings if bonuses are retained for this event.
- [ ] Send yourself a test login code and check that it arrives, including in spam.
- [ ] Run a [load test](#load-testing), then press **Restart hunt (testing)**.
- [ ] Optional: switch Render to **Starter** ($7/month, charged by the day) for the event week. It never sleeps and has 5× the CPU.

### On the day
- [ ] Ask teams to **log in 30–60 minutes before the start**, so 250 logins don't hit the server in the same minute. A login lasts 2 days.
- [ ] Tell teams to check spam for the code. For any team without an email, use **Show login code**.
- [ ] Check Admin shows **Not started**, then press **Start hunt**.
- [ ] Keep Admin open to monitor the hunt and resolve operational issues.
- [ ] Do not close the final round until eligible teams have had the opportunity to finish. Closing freezes qualification results and rejects participant submissions.
- [ ] **Don't push code during the hunt.** A deploy restarts the server.

### After
- [ ] Use **Close final round** when the event is officially closed. Confirm the frozen four-team qualification and two-team standby list.
- [ ] Review any retained photo evidence. If a qualifier is disqualified, record the reason; the next standby is promoted automatically.
- [ ] Keep the qualification, disqualification and promotion audit record. Conduct the actual 1st–4th place mini competitions offline.

---

## Admin guide

Open `/admin` and log in with `ADMIN_PASSWORD`.

| Tab | What you do there |
|---|---|
| **Hunt** | **Start / Pause / Resume** (one button), **Refresh all team screens**, **Close final round**, and **Restart hunt (testing)**. Configure the main-question count and per-question timer (15 and 15 minutes by default). Keep any existing bonus-clue settings separate from qualification. |
| **Add Question** | Clue text, points (if retained for non-qualification display), expected answer and accepted alternatives (admins only), and optional clue picture. Configure the common final question separately from the main-question set. |
| **View Questions** | Edit or delete clues before the event; lock the event's question set at start. Do not expose expected answers or accepted alternatives to participants. |
| **Teams** | Manage registered teams and inspect their progress. Correct text answers progress automatically; the admin does not accept/reject an answer to determine competition qualification. |
| **Results** | After final-round closure, show the frozen elapsed-time ranking, qualifiers (positions 1–4), standby teams (positions 5–6), and qualification audit trail. |
| **Team Management** | Add teams, **Edit leader**, **Show login code**, delete teams. |
| **Qualification management** | Disqualify a selected team with a required reason and server timestamp; promote the next standby in ranking order. Admin controls remain available after participant submissions close. |

**Restart hunt (testing)** wipes all answers and resets the hunt to **Not started**. Use it only before the event.

---

## How the hunt works

The competition has four distinct milestones:

1. **Main hunt completion.** Every registered team may participate. Admin configures the main-question set/count; the default count is 15. Each active question has a default 15-minute timer, configurable by admin. A correct answer completes that question. An incorrect answer can be retried until its deadline; it never resets the deadline. Skipping or timing out any required main question makes that team ineligible for the final. Completing all required main questions unlocks the final for that team.
2. **Common final completion.** Every team that completed all main questions gets the same final question; access is not limited to the first four teams. Apply answer validation and timer rules to the final as well. Store the successful completion timestamp using server time and prevent duplicate or invalid completion records.
3. **Qualification after closure.** Admin explicitly closes the final round. Before closure, eligible teams may submit their final answer. At closure, the server freezes the results and rejects further participant submissions. Rank teams that successfully completed the final by total elapsed time from hunt start to successful final completion. The fastest four qualify; positions 5 and 6 are standby.
4. **Offline winner selection.** The website's responsibility ends at qualification and standby management. Organisers decide actual 1st, 2nd, 3rd and 4th place later in face-to-face mini competitions; those competitions are not website features.

Text answer validation uses normalized text matching, admin-defined accepted alternatives, and conservative typo tolerance. The precise normalization and typo-tolerance policy must be agreed before implementation (see [open organiser decisions](#open-organiser-decisions)). For photo questions, participants must submit both photo evidence and the place name. The place-name text decides progression; retain the photo for human verification after the event.

The existing login-code rules remain: a code works for 10 minutes and allows 5 wrong tries; asking again within a few minutes sends the same code; a new code can be asked for every 60 seconds, up to 6 times an hour per team; a team stays logged in on its phone for 2 days.

The team screen may continue checking for changes every 15 seconds (every 5 while waiting for the start), and retrying every 3 seconds if the server cannot be reached. Client countdowns are display-only; server timestamps and deadlines control acceptance.

---

## Final competition technical specification

> **Target requirements, not a claim about the current implementation.** This section specifies the finalized competition behavior for backend and frontend implementation. The current codebase still has a hunt-wide clock, answer-review flow, and points-based leaderboard; those are not substitutes for the rules below. This task changes documentation only.

### Existing specification contradictions

The following legacy README/code assumptions conflict with the finalized competition rules and are superseded for this competition:

| Legacy assumption | Final requirement |
|---|---|
| A single hunt-wide countdown controls all clue work. | Each main question and the final question has its own server-authoritative timer; default 15 minutes each. |
| Every clue in the question pool is traversed in a per-team random order. | Admin configures the required main-question count (default 15); the exact selected set/order policy remains an organiser decision. |
| Questions may be photo-only, either text or photo, or reviewed manually before progression. | For photo questions, require both evidence and place-name text; validated text controls progression. Keep photos for later human verification. |
| Unsent drafts can be auto-submitted at hunt end, and admin accept/reject controls scoring. | Drafts are not answers. Only server-validated correct submissions advance; timeout/skip makes a main-question team ineligible. |
| The public leaderboard ranks by points, clues solved, then finish time. | Qualification ranks successful final completers by total elapsed time; points and bonus scores never affect qualifier/standby positions. |
| Results are published as a general points leaderboard, with no separate final close, qualification snapshot or standby process. | Admin closes the final round, freezing four qualifiers and two standby teams; disqualification/promotion is audited. |
| Ending the hunt may auto-submit current drafts; there is no participant-submission lock tied to final closure. | After final closure, reject every participant submission with the specified game-over popup, while keeping admin functions available. |
| Local disk uploads may be used when Cloudinary is unset, including a deployment where those files disappear on restart. | Production competition evidence must be stored durably in Cloudinary with private access, validation and a defined retention policy. |

### State machine and participant flow

Persist competition state in MongoDB. Model the lifecycle explicitly rather than overloading the existing `live` / `paused` / `ended` state:

| State | Participant behavior | Transition |
|---|---|---|
| `setup` | Teams may log in; no submissions accepted. Admin configures/finalizes the question set and timer. | Admin starts the hunt. |
| `main_open` | Teams work through required main questions. Each team has a persisted current question, deadline, attempts and completion status. | A team completes every required main question and is granted the final; admin may pause if pause semantics are confirmed. |
| `final_open` | Teams that completed all main questions can attempt the common final question. Others may still be completing main questions. | Admin closes the final round. |
| `closed` | Freeze the result snapshot. Reject every participant submission, including main, final, draft-finalization and photo submission. Admin dashboard and management actions continue to work. | No participant transition. Admin may disqualify qualifiers and promote standby teams. |

Per-team main-question status is `not_started`, `active`, `correct`, `skipped`, or `timed_out`. Only `correct` satisfies a required main question. Skipped/timed-out records permanently make the team ineligible for the final; a later correct answer must not restore eligibility. A wrong attempt leaves the question active and its original deadline unchanged. The participant UI needs a skip action because skipping has a defined eligibility consequence.

Use the admin's persisted main-question configuration as the event's required set and freeze it at hunt start. Record a server-generated `huntStartedAt`. When a question is issued, persist `issuedAt` and `deadlineAt = issuedAt + configuredQuestionDuration`; the final question gets the same treatment when unlocked. Never accept a client-supplied timestamp as authoritative. A request received after its persisted deadline is late even if the client says it was sent earlier. A timeout reconciler must mark overdue questions after a server restart as well as during normal operation.

The server stores drafts separately from attempts/completions. Draft text or photo, an automatic draft submission, a duplicate HTTP request, or an answer that merely matches a partial field must not count as a correct completion. A correct main answer advances exactly once. A correct final answer creates exactly one final-completion record.

### Answer validation and photo evidence

- Keep expected answers and accepted alternatives in admin-only storage and admin-only API responses. Never include them in participant state, HTML, JavaScript bundles, logs returned to participants, or public leaderboard data.
- Normalize submitted and configured answer strings using one documented server-side normalization function before matching. Apply admin-defined accepted alternatives. Typo tolerance must be conservative and must not silently broaden accepted answers; define and test the policy before launch.
- Evaluate answers on the server. An incorrect answer returns an explicit incorrect result and leaves the same question active with the same deadline. A correct text response is the progression event.
- For a photo question, require both a non-empty place-name answer and photo evidence. Validate the text answer as above; upload success alone never advances the team. Retain the image for post-event human verification.
- Proposed upload limits: maximum 10 MiB, allow JPEG, PNG, WebP and HEIC only, and validate actual file content/signature in addition to the declared MIME type. Reject unsupported, oversized, malformed and empty files explicitly. The current upload path accepts `image/*`; tighten it to the agreed allowlist for the competition.
- Upload via an authenticated server-mediated or correctly signed Cloudinary flow. Do not expose Cloudinary secrets or permit arbitrary unsigned public uploads. Store provider asset identifiers and metadata; participant access must be limited to their own evidence, and evidence review must require admin authorization. Do not serve evidence through a public static `/uploads` path in production.
- Retain evidence through the post-event verification period, then delete it from Cloudinary and remove its reference according to the retention policy. The retention duration needs organiser confirmation.

### MongoDB data model requirements

These are logical schema requirements; names may be adapted to the repository's Mongoose conventions. Existing `Team`, `Question`, `Answer` and `Settings` documents must be migrated without deleting valid registration or question data.

| Record | Required fields and constraints |
|---|---|
| `CompetitionSettings` (or expanded singleton `Settings`) | `phase`; `huntStartedAt`; configured `mainQuestionIds`; `mainQuestionCount` (default 15); `questionDurationSeconds` (default 900); common `finalQuestionId`; `finalClosedAt`; `closedByAdminId`; frozen `resultSnapshot` or snapshot reference; snapshot version. Keep lifecycle and configuration durable, not only in process memory. |
| `Question` | Preserve clue text and current metadata. Add a role (`main` or `final`), normalized expected answer, and admin-defined accepted alternatives. Store the configured main set separately; enforce exactly one common final question for an event. Do not return answer fields from participant endpoints. |
| Per-team progress / main attempt | `teamId`, `questionId`, `status`, `issuedAt`, `deadlineAt`, attempt count/history, `completedAt` when correct, and skip/timeout reason/time. Enforce one active progression record per team/question. Keep all timestamps in UTC. |
| `FinalCompletion` (or equivalent immutable completion record) | `teamId` unique, `questionId`, `completedAt` set by server, validation result/reference, and request idempotency key. A unique team/final-question constraint prevents duplicate completion. Invalid answers must not create this record. |
| `Qualification` | Frozen rank, elapsed milliseconds, team ID, `qualifier` / `standby` / `not_selected` status, snapshot ID, and later current slot/status. Preserve the original frozen ranking when an admin disqualifies or promotes a team. |
| `CompetitionAuditEvent` | Append-only actor, action, affected team, reason where required, server timestamp, prior/new state, ranking/snapshot reference, and correlation/request ID. Record close, qualification snapshot, disqualification, promotion, and failed promotion due to no standby. |
| Photo asset metadata | Team/question IDs, Cloudinary asset ID, safe content type, size, upload timestamp, verification status, and retention/deletion status. Keep storage private and do not store upload credentials. |

Create unique indexes for one final completion per team, one progress record per team/question, and one qualification entry per team per snapshot. Use a unique idempotency key for mutating submissions where clients may retry. A duplicate-key response must return the already-committed logical outcome or a clear conflict; it must never award progression twice.

### API contract

Keep the existing `/api/team` and `/api/admin` prefixes and authentication. Existing endpoints can be extended or replaced as appropriate, but conform to these behaviors:

| Operation | Suggested endpoint | Contract |
|---|---|---|
| Get participant state | `GET /api/team/state` | Return phase, own progress, current question, server deadline/remaining-time reference, whether final is unlocked, and closed-state message. Never return answers or another team's data. |
| Save draft/evidence | `POST /api/team/draft` | Authenticated, validate upload, persist draft only. Drafts do not satisfy a question. Reject after closure. |
| Submit a main answer | `POST /api/team/answer` | Require active team/question and idempotency key; validate server-side; return `correct` or `incorrect`, progress and next state. No timer reset for incorrect answers. Reject stale, skipped, timed-out, wrong-team, wrong-question and late submissions. |
| Skip a main question | `POST /api/team/questions/:id/skip` | Only the team's active main question may be skipped. Atomically mark skipped and main-ineligible. |
| Submit final answer | `POST /api/team/final/answer` | Require main eligibility, final access, open round, correct common question, unexpired server deadline and valid answer/evidence. On success atomically store `completedAt`; reject duplicate/invalid completions. |
| Configure event | `PUT /api/admin/competition` | Admin-only. Validate the selected main set/count, common final, and timer; configure before start and freeze at start. |
| Start hunt | Existing admin start operation | Record one durable server timestamp and transition out of setup atomically. Duplicate start requests must not reset it. |
| Close final round | `POST /api/admin/final/close` | Admin-only, idempotent/explicit conflict semantics. Atomically set close timestamp, reject future participant submissions and create the immutable ranking snapshot from eligible final completions. Return the snapshot and close time. |
| View qualification/admin state | `GET /api/admin/qualification` | Admin-only; show frozen ranking, four current qualifier slots, up to two standby slots, disqualifications, promotions and audit history. |
| Disqualify qualifier | `POST /api/admin/qualification/:teamId/disqualify` | Require a non-empty reason. In one durable transaction, record admin, reason and server timestamp, remove the team from the current qualifying slots, promote the highest-ranked available standby if any, and append audit events. |
| View photo evidence | Admin-only evidence endpoint | Return authorized metadata and a short-lived access URL or equivalent. Never expose a public bucket URL as a substitute for authorization. |

For submissions racing with final closure, serialize the decision against the same persisted lifecycle record (for example with a transaction and conditional phase/version update). A successful final completion is included only if its transaction wins before the close transition. A request ordered after closure returns HTTP `409` (or the established conflict status) with the exact participant-facing text:

> The game is over. Submissions are now closed.

The client must show that response in a clear popup and must not claim success. This closure check applies to all participant submission endpoints. It must not block authenticated admin dashboard reads, team management, disqualification, promotion, or audit access.

### Timer, ranking and concurrency rules

- The backend is the source of truth for question issue/deadline, hunt start, final completion, closure and administrative timestamps. Client clocks only render a countdown.
- Persist deadlines and state transitions before responding to the participant. Recompute from persisted timestamps after refresh, reconnect or process restart; never grant a fresh timer on reconnect.
- Reject an answer received after deadline even if it is otherwise correct. At timeout, atomically set `timed_out`, remove final eligibility and prevent further attempts for that main question.
- For two concurrent submissions on one question, only one conditional state transition may succeed. A stale/losing request receives the saved result or a clear conflict; it must not advance twice.
- For duplicate requests, use unique constraints and idempotency to make retries safe. A retry of a successful final submission returns its existing completion result without inserting another completion.
- For a submission racing with timeout, compare the authoritative server receipt time and persisted deadline inside the same atomic transition. Exactly one of correct completion or timeout wins.
- At final closure, rank only teams that completed every required main question without skip/timeout and successfully completed the common final before closure. Compute `elapsedMs = finalCompletedAt - huntStartedAt`; sort ascending. This is independent of points, bonus points, answer-review status, or final submission arrival order.
- Freeze the ordered list and four qualifier / two standby assignments at closure. Do not recalculate ranks after closure. A disqualification changes current slot assignments, not the historical snapshot or original ranks.
- A disqualified qualifier promotes the highest-ranked remaining standby. If both standby positions have been exhausted, record the unfilled qualifier slot and an audit event; do not silently select rank 7 or later. Admin dashboard remains available to record the outcome. The event organizer must decide whether to authorize any exceptional replacement.
- Do not choose actual first through fourth place in the website. Do not add the offline mini competitions to the app.

### Admin controls and auditability

Admin must be able to configure the event before it starts, start the hunt once, monitor durable per-team progress, close the final round, inspect the frozen snapshot, disqualify a selected team with a reason, and see/preserve the next standby promotion. Disqualification and promotion must be atomic, timestamped by the server, attributable to the admin, and append-only in the audit history. Repeated disqualification requests must not promote two teams for one vacancy.

After closure, lock all participant mutation routes, but leave admin authentication, dashboard, question/team management as permitted by event policy, qualification management, evidence review and audit reads operational. Changes to team registration, question set or answers after closure must never mutate the frozen result snapshot.

### Infrastructure and security requirements

- Production source of truth: MongoDB for registrations, competition state, attempts, timestamps, final completions, qualification snapshots and audit events. Cloudinary for photo evidence. Deploy the application on cloud hosting.
- Do not rely on process memory for authoritative settings, timers, eligibility or leaderboard state. Memory caches may be used only as rebuildable caches. Confirm MongoDB is configured for transactions/atomic operations required by the implementation.
- Use server-authoritative timestamps and atomic/concurrency-safe writes. Persist a versioned lifecycle state so a restart or reconnect does not reset timers, reopen a closed round or erase results.
- Require admin authentication and authorization on all configuration, close, evidence, disqualification and promotion operations. Protect cookie-authenticated mutations against CSRF using the project's chosen origin/CSRF controls, and rate-limit participant answer/upload endpoints.
- Validate upload size, allowed type and file signature; use generated object names; reject path-like names; avoid logging photo contents, secrets or expected answers. Cloudinary credentials remain server-side.
- Return only the team's own state and evidence. Keep expected answers and alternatives out of participant responses, static assets and public leaderboard payloads.
- Keep server and database clocks synchronized. Store UTC timestamps with adequate precision and retain the original server timestamp used for ranking.

### MongoDB migration and rollout

This is a forward-compatible schema migration plan, not an instruction to run a migration as part of this documentation task:

1. Back up the production MongoDB database and test migration on a copy.
2. Add competition configuration, progress, final-completion, qualification and audit fields/collections with safe defaults. Preserve existing teams, questions, answers, login data and photo references.
3. Create/verify unique indexes only after checking for duplicate legacy data; report conflicts instead of deleting records automatically.
4. Mark existing questions as main/final only through an explicit event configuration. Do not guess which of the legacy question pool belongs in the default 15-question set or infer a final question.
5. Do not manufacture final completion timestamps or qualification snapshots from old `Answer.createdAt`, `Team.finishedAt`, points or published leaderboard values. Keep prior event results as legacy data and begin this qualification model for a newly configured event.
6. Make migration steps idempotent and observable, with a dry-run/report mode, rollback/restore plan and post-migration checks. Deploy code that can read old documents before requiring new fields; enable the new event flow only after data and indexes are verified.

### Required test cases

Add backend/API integration tests for these cases; assert persisted state and response behavior, not just UI or helper outputs.

| Scenario | Expected result |
|---|---|
| Defaults and admin configuration | New event defaults to 15 main questions and 900 seconds per question; admin can configure a valid count/set and timer; invalid settings are rejected. |
| All registered teams | Teams beyond the first four can complete main questions and unlock the same final. No first-four gate exists. |
| Main progress | Correct answer completes exactly one question and advances; all required correct answers unlock final. Wrong answer stays on same question. |
| Timer integrity | Repeated wrong answers, refresh, reconnect and server restart do not reset a deadline. An answer after deadline is rejected and marks the main question timed out/ineligible. |
| Skip behavior | Skipping an active required main question marks the team ineligible; a later answer cannot restore eligibility or unlock final. |
| Text validation | Normalized equivalent text and configured accepted alternatives pass; clearly incorrect text fails; conservative typo cases follow the agreed policy. |
| Photo question | Missing text or missing photo is rejected; correct place name plus valid photo progresses; incorrect place name does not progress even with a photo; retained evidence is admin-only and available for post-event verification. |
| Common final | Every main-eligible team receives the same final question. Final answer validation/deadline matches the configured rules. Main-ineligible and timed-out teams cannot submit it. |
| Final completion integrity | Server timestamp is stored; client timestamps are ignored; invalid answers create no completion; duplicate request/replay creates one completion; two simultaneous valid requests yield one completion record and one logical success. |
| Concurrent final submissions | Simultaneous requests from different teams are both accepted when valid and before closure; simultaneous attempts by one team cannot double-complete. |
| Closure race | If a valid completion commits before closure it appears in the frozen snapshot; if closure commits first, the request is rejected with the exact game-over message. No completion can be added after closure. |
| Ranking | Rank by elapsed time from hunt start to final completion, not score or request arrival order. Verify four qualifiers and positions 5–6 as standby; fewer than six completers produces only available entries. |
| Ties | Exact equal elapsed values use the documented tie policy once organisers decide it; no unstable database iteration order is used. |
| Disqualification/promotion | Required reason, admin identity and server timestamp are stored. Highest-ranked available standby is promoted exactly once. A repeated request cannot promote twice. |
| Exhausted standby | After both standby teams are unavailable/disqualified, the vacancy remains unfilled and is audited; rank 7 is not automatically substituted. |
| Admin after closure | Participant writes are rejected, but admin dashboard, qualification view, disqualification, promotion and audit access still succeed. |
| Persistence/recovery | Restart/reconnect during main, final and after closure preserves deadlines, eligibility, completions, snapshot and audit; closed state never reopens. |
| Upload validation/security | Oversized, unsupported MIME, spoofed signature, malformed file and unauthenticated upload are rejected. Valid allowlisted images are stored via Cloudinary, not publicly served, and only authorized admin evidence access works. |
| Migration | Dry-run identifies legacy conflicts, migration preserves existing teams/questions/answers, indexes are safe, repeated migration is idempotent, and no fabricated completion/ranking is created. |

### Open organiser decisions

Resolve and record these before the relevant implementation is considered complete:

1. Which exact 15 main questions are selected from the current pool, and do all teams receive the same set and order or a per-team shuffled order? The requirement fixes the count/default but does not state selection/order policy.
2. Does the timer begin when the server assigns/issues a question (the specified implementation default), or only when the participant first views it? Should the final timer use the same event-wide duration or a separately configured value?
3. Does pausing remain available during the competition? If so, confirm whether pause time is excluded from per-question deadlines and from total elapsed qualification time. The literal elapsed-time ranking includes wall-clock pause time; the existing app excludes paused time from its hunt clock.
4. Define the precise text normalization and conservative typo-tolerance algorithm/threshold, including Unicode, punctuation and case handling. Existing rules require normalized matching and accepted alternatives but do not define thresholds.
5. Set the photo retention duration and who may review evidence. The upload allowlist and 10 MiB cap above are proposed based on the existing upload limit and supported formats; confirm them.
6. Decide how equal elapsed times are resolved, especially a tie across qualifier/standby positions 4–6. Do not use an arbitrary team ID or request order without approval.
7. Confirm whether the two published standby positions are the only promotion pool. The defined safe behavior when both are exhausted is to leave a vacancy and require organiser action, not silently promote rank 7.
8. Confirm whether existing bonus clues/points remain as a separate optional feature. They must not affect qualification ranking. Also confirm whether legacy score/points displays and answer review are retained for a separate purpose or removed from the competition interface.
9. Confirm whether registration/team edits are allowed after hunt start or final closure, and what happens if an account is deleted after it has completion/audit history.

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
