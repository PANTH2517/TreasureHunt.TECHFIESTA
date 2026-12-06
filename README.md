# Treasure Hunt

A simple quiz-style treasure hunt website. Teams log in, answer the questions one by one (with a photo when needed), and the admin checks answers and publishes the leaderboard.

## Run it

```
npm install
npm run dev
```

Open http://localhost:3000. Choose **Team** or **Admin** on the login screen.

- Demo team accounts in `server/teams.js` (and demo questions in `server/questions.js`) are created the first time the server starts with an empty database. After that, manage teams and questions on the admin page.
- Admin password is `ADMIN_PASSWORD` in `.env`.

`npm run dev` uses a built-in test database. For the real event, put your MongoDB link in `MONGODB_URI` in `.env` and run `npm start`.

## Files

```
server/index.js         starts the website
server/models.js        teams, questions, answers, settings
server/common.js        login cookies, leaderboard
server/teams.js         team names and passwords
server/routes/team.js   login, get question, send answer
server/routes/admin.js  questions, start/end, mark answers, leaderboard
public/                 the pages (index, play, leaderboard, admin)
```

## How it works

1. Admin manages teams (add, reset password, delete) and questions (add, edit, delete) on the admin page.
2. Admin presses **Start hunt**. Teams see question 1.
3. Teams answer each question and go to the next one.
4. Answers matching the correct answer are marked correct automatically. Admin can change any mark.
5. Admin presses **End hunt**, then **Publish results** to show the leaderboard.
