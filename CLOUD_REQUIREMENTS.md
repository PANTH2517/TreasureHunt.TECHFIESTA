# TECHFIESTA Treasure Hunt – Cloud requirements

**Event size:** 250 teams playing at the same time, for about 4–5 hours.
**App:** Node.js website plus a MongoDB database. Teams upload photos for 7 of the 15 clues.
**Domain:** not included in this list.

## Recommended specs (one server)

| Item | Minimum | Recommended |
|---|---|---|
| CPU | 1 vCPU | **2 vCPU** |
| RAM | 1 GB | **2–4 GB** |
| Disk (server) | 10 GB SSD | **20–30 GB SSD** |
| Database storage | 512 MB | **1–2 GB** (the real data is under 100 MB) |
| Photo storage | 1 GB | **2–5 GB** (about 2,000 photos of about 250 KB each) |
| Bandwidth for the event | 10 GB | **20 GB** |
| Number of servers | 1 | **1** (the app must run as a single instance) |
| Uptime needed | During the event | Event week, with no sleep or auto-shutdown |

## Software and access needed

| Item | Detail |
|---|---|
| Operating system (if a VM) | Ubuntu 22.04 or 24.04 LTS |
| Runtime | Node.js 22 |
| Database | MongoDB 7 (managed MongoDB Atlas, or installed on the same VM) |
| Network | Public IP, ports 80 and 443 open, HTTPS/SSL certificate |
| Access for the tech team | SSH or a dashboard login, and the ability to set environment variables (passwords and keys) |
| Email | Brevo free plan (300 emails a day) is enough: one login email per team, about 250 in total |

## Option A – Managed services (easiest, what the app runs on now)

| Service | Plan | Purpose |
|---|---|---|
| Render (Singapore region) | **Standard** (1 CPU, 2 GB) or Starter (0.5 CPU, 512 MB) | Website and server |
| MongoDB Atlas (Mumbai or Singapore) | Free M0 (512 MB) is enough; Flex for extra safety | Database |
| Cloudinary | Free plan (about 25 GB) | Photo storage |
| Brevo + Gmail | Free | Login code emails |

Only the Render plan needs payment, for the event month. Everything else works on free plans.

## Option B – One cloud VM (AWS / Azure / GCP / DigitalOcean)

| Item | Example |
|---|---|
| VM | 2 vCPU, 4 GB RAM, 30 GB SSD (for example AWS t3.medium or a 4 GB DigitalOcean droplet), in the Mumbai region |
| Database | MongoDB on the same VM, or MongoDB Atlas free M0 |
| Photos | Cloudinary free plan, or 5 GB of object storage (for example S3) |
| Extras | Static/elastic public IP and an SSL certificate (free with Let's Encrypt) |

