# Treasure Hunt

A treasure hunt website in the style of last year's hunt. Teams log in, solve clues one by one (with a photo when needed), and the admin accepts or rejects each answer.

## Run it

```
npm install
npm run dev
```

Open http://localhost:3000. Choose **Participant** or **Admin** on the login screen.

- Demo team accounts in `server/teams.js` (and the clues in `server/questions.js`, last year's 122 clues) are created the first time the server starts with an empty database. After that, manage teams and questions on the admin page.
- Admin password is `ADMIN_PASSWORD` in `.env`.

`npm run dev` uses a built-in test database. For the real event, put your MongoDB link in `MONGODB_URI` in `.env` and run `npm start`.

## Files

```
server/index.js         starts the website
server/models.js        teams, questions, answers, settings
server/common.js        login cookies, photo uploads, leaderboard
server/teams.js         team names and passwords
server/routes/team.js   login, get clue (random order per team), send answer
server/routes/admin.js  hunt control, questions, teams, review answers, leaderboard
public/                 the pages (index, play, leaderboard, admin)
```

## How it works

1. The hunt is running from the start. Each team gets the clues in its own random order.
2. Each question has a "How teams answer" setting: Text only, Photo only, Text and photo (both needed), or Text or photo (either one). The team screen only shows the boxes that clue needs.
3. Each team's clues are split into groups of 10 (changeable) and one random clue in each group is a timed bonus, so every team gets the same number of bonuses at different spots. A countdown starts (5 minutes by default). Answering in time gives extra points (+5 by default). After the time runs out the team can still answer for the normal points. Pausing the hunt also pauses the countdown. Change these numbers in the **Hunt** tab.
4. In **Teams** the admin opens a team and presses **Accept** or **Reject** on each answer. Only accepted answers score points.
5. **Results** shows the leaderboard (points, then clues solved, then earliest finish).
6. **Hunt** tab: pause/resume, refresh all team screens, end the hunt, publish results for teams.
