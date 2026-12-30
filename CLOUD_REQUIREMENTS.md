# TECHFIESTA Treasure Hunt – Cloud requirements

**Event size:** about 100 teams playing at the same time, in 3 rounds, for about 4–5 hours. Sized to handle up to 250 teams.
**App:** Node.js website plus a MongoDB database. Teams upload a photo for each Round 1 clue, and one photo or short video for their location task.
**Domain:** not included in this list.
**Goal:** the smallest paid setup that runs the event smoothly, with no lag, no sleep and no crash.

## 1. What to buy

| # | Service | Plan | Specs | Purpose | Approx. cost |
|---|---|---|---|---|---|
| 1 | **Render** (Singapore region) | **Standard** web service | 1 CPU, 2 GB RAM, never sleeps | Website and server | about $25 / month |
| 2 | **MongoDB Atlas** (Mumbai region) | **Flex** cluster | 5 GB storage, up to 500 operations a second, daily backups | Database (teams, answers, scores) | about $8–30 / month (billed by use) |
| 3 | **Cloudinary** | Free plan | about 25 GB | Photo storage | Free |
| 4 | **Brevo** | Free plan, with Gmail as backup | 300 emails a day (Gmail adds about 500 more) | Login code emails | Free |
| | | | | **Total for one month** | **about $35–55 (about ₹3,000–4,600)** |

Prices are approximate list prices in USD and can change. Check each site when buying. Render and Atlas bill monthly and can be cancelled after the event, so only the event month needs to be paid for.

**Payment needed:** a college credit or debit card for Render and MongoDB Atlas. The other two are free.

## 2. Why this is enough

- **A 250-team load test ran on Render's free plan (0.1 CPU, 512 MB)** with no crashes and no lost answers, but it was slow: answers took about 2 seconds, and logins 10–17 seconds when everyone logged in at once. Render Standard has 10× that CPU and 4× the memory. That test was before video uploads, so it should be run again on the paid plan.
- The app runs as **one server** and keeps the live game in memory, so the database gets few requests. Atlas Flex handles that easily and adds daily backups that the free M0 plan does not have.
- Each team gets **one login code for the whole day**, so 100 teams need about 100 emails (250 teams: about 250). Brevo free (300 a day) plus Gmail as backup covers that.
- Photos are about 250 KB each and videos at most 40 MB, so 100 teams need at most about 4–5 GB, under Cloudinary's free 25 GB (storage and viewing together).

## 3. Specs summary

| Item | Needed |
|---|---|
| Server CPU | 1 vCPU |
| Server RAM | 2 GB |
| Number of servers | 1 (the app must run as a single instance) |
| Database storage | 5 GB (the real data is under 100 MB), with daily backups |
| Photo storage | 5 GB |
| Bandwidth for the event | 20 GB |
| Emails | about 100 on the event day |
| HTTPS / SSL | included free with Render |
| Uptime | event week, with no sleep or auto-shutdown |

## 4. Do not go lower than this

| Cheaper choice | Problem |
|---|---|
| Render Free | Sleeps after 15 minutes, the first visit then takes about a minute, and it has only 512 MB RAM. |
| Render Starter (0.5 CPU, 512 MB, about $7) | Not load tested. It has little spare memory, so a spike of uploads could slow it down or restart it mid-event. |
| Atlas free M0 | Works, but is shared with other users and has no backups. If data is lost, the scores are gone. |

## 5. Software used

| Item | Detail |
|---|---|
| Runtime | Node.js 22 |
| Database | MongoDB 7 (managed, on MongoDB Atlas) |
| Code | GitHub repository, auto-deployed by Render |
| Secrets the tech team must be able to set | admin password, login-token secret, database link, Cloudinary key, Brevo key, Gmail app password |

## 6. Access the tech team needs

- A login (or team invite) on **Render**, **MongoDB Atlas**, **Cloudinary** and **Brevo**, created with a college email address.
- Permission to set environment variables (secrets) on Render.
- Access to the GitHub repository for deploys.
- The accounts ready **at least 1 week before the event**, so a load test can be run on the paid setup.

## 7. Alternative: one cloud server (AWS / Azure / GCP)

Only if the college already has an AWS, Azure or Google Cloud account it prefers to use.

| Item | Minimum |
|---|---|
| Server (VM) | 2 vCPU, 2 GB RAM, 20 GB SSD, Ubuntu 22.04 or 24.04, Mumbai region (for example AWS t3.small, about $15–20 / month) |
| Network | Static public IP, ports 80 and 443 open, SSL certificate (free with Let's Encrypt) |
| Database | MongoDB Atlas Flex as above |
| Photos | Cloudinary free plan |
| Email | Brevo free plan, with Gmail as backup |
| Access | SSH login for the tech team |

This needs more setup and upkeep by the tech team than the Render option.
