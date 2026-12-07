# Treasure Hunt

A treasure hunt website in the style of last year's hunt, with the dark Paradox theme. Teams log in, solve clues one by one (with a photo when needed), and the admin accepts or rejects each answer.

## Run it

```
npm install
npm run dev
```

Open http://localhost:3000. Choose **Participant** or **Admin** on the login screen.

- Demo team accounts in `server/teams.js` (and the clues in `server/questions.js`, last year's 122 clues) are created the first time the server starts with an empty database. After that, manage teams and questions on the admin page.
- Admin password is `ADMIN_PASSWORD` in `.env`.

`npm run dev` uses a built-in test database. For the real event, put your MongoDB link in `MONGODB_URI` in `.env` and run `npm start`.

## Deploy (all free)

Website pages on **Vercel**, server on **Render**, database on **MongoDB Atlas**, photos on **Cloudinary**.

### 1. MongoDB Atlas (database)
1. Create a free **M0** cluster.
2. **Database Access**: add a user with a password.
3. **Network Access**: add `0.0.0.0/0` (Render has no fixed address).
4. **Connect → Drivers**: copy the link and put the database name before the `?`, like `mongodb+srv://user:pass@cluster0.xxxx.mongodb.net/treasurehunt?retryWrites=true&w=majority`.

### 2. Cloudinary (photos)
1. Sign up free.
2. On the dashboard copy the **API environment variable**. It looks like `cloudinary://123:abc@your-cloud`.

### 3. Render (server)
1. Push this project to GitHub.
2. On Render: **New → Blueprint**, pick the repository. It reads `render.yaml`.
3. Fill in `MONGODB_URI`, `ADMIN_PASSWORD` and `CLOUDINARY_URL`. `JWT_SECRET` is made for you.
4. When it is live, open `https://<your-app>.onrender.com/api/health`. It should show `{"ok":true}`.

The Render link alone is a full working website. Vercel is optional.

### 4. Vercel (pages)
1. In `vercel.json` replace both `YOUR-RENDER-APP.onrender.com` with your Render address and push.
2. On Vercel: **Add New → Project**, pick the repository and deploy. The settings come from `vercel.json`.
3. Open the Vercel link. All `/api` calls go through Vercel to Render, so logins work as normal.

### Before the event
- On the real database the demo teams are not created. Add teams in **Team Management**.
- The 122 clues from last year are added once if the database has no questions. Delete or edit them in **View Questions**.
- Render's free server sleeps after 15 minutes with no visits, and the first visit then takes about a minute. Open the site 5 minutes before the start, or set a free monitor (for example UptimeRobot) to open `/api/health` every 10 minutes.
- Keep Render at **1 instance**. The server keeps the hunt in memory to stay fast.
- Remove the **Restart hunt** button before the event if you don't want it.

## Files

```
server/index.js         starts the website
server/models.js        teams, questions, answers, settings
server/common.js        login cookies, photo uploads (Cloudinary or uploads/), memory cache, leaderboard
server/teams.js         team names and passwords
server/routes/team.js   login, get clue (random order per team), send answer
server/routes/admin.js  hunt control, questions, teams, review answers, leaderboard
public/                 the pages (index, play, leaderboard, admin)
render.yaml             Render server settings
vercel.json             Vercel pages settings, sends /api to Render
```

## How it works

1. The hunt is running from the start. Each team gets the clues in its own random order.
2. Each question has a "How teams answer" setting: Text only, Photo only, Text and photo (both needed), or Text or photo (either one). The team screen only shows the boxes that clue needs.
3. Each team's clues are split into groups of 10 (changeable) and one random clue in each group is a timed bonus, so every team gets the same number of bonuses at different spots. A countdown starts (5 minutes by default). Answering in time gives extra points (+5 by default). After the time runs out the team can still answer for the normal points. Pausing the hunt also pauses the countdown. Change these numbers in the **Hunt** tab.
4. In **Teams** the admin opens a team and presses **Accept** or **Reject** on each answer. Only accepted answers score points.
5. **Results** shows the leaderboard (points, then clues solved, then earliest finish).
6. **Hunt** tab: pause/resume, refresh all team screens, end the hunt, publish results for teams.
7. **Hunt clock** (Hunt tab): set the hunt length in minutes and press **Start clock now**. Teams see time done and time left. Pausing freezes the clock. When the time is up the hunt ends by itself.
8. Nothing typed is lost: answers being typed and attached photos are saved on the server as the team works. When the hunt ends (by the clock or **End hunt**), any unsent answer for a team's last clue is submitted for them and marked **Auto-submitted** in the Teams tab.
9. Bonus timers start only after the clue has finished decrypting on the team's screen, so no bonus time is lost.
