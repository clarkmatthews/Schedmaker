# Schedmaker

Employee scheduling for restaurants, retail, and other shift-based teams. Build a week or a single day on a 15-minute grid, assign jobs and breaks, and see meal-break warnings and overtime as you go.

The app lives in [`web/`](web/). It is released under the [MIT License](LICENSE).

## Features

### Week and day calendars

Managers work from a team calendar with **Week** and **Day** views. Navigate with Previous/Next, jump by URL (`?view=week|day&date=YYYY-MM-DD`), and switch **View by employee** or **View by job**.

- Shifts snap to a **15-minute grid** (96 slots per day, including a midnight end).
- Each bar shows start/end time and the **job name**, color-coded by job.
- **Unassigned** is a first-class row so open shifts stay visible.
- Publish or unpublish a day or an entire week in one action.
- Employee and manager login, iCal feeds, and weekly schedule MMS on publish
- Copy last week or last week same day of week and replace current day schedule

### Hours, overtime, and labor overview (overtime rules by state California default)

The calendar is built for estimated labor cost, hours, and coverage.

- Sticky **Hours/OT** totals per person (or job) and per day.
- Day view adds a per-hour footer so you can see who is on the floor at 2:00 PM.
- On-clock time subtracts scheduled breaks.
- The **Schedule overview** panel sums hours, overtime, meal violations, and flagged shifts for the visible range.
- Overtime uses the location’s rules: daily after 8, double after 12, weekly after 40, and optional seventh-day overtime (California defaults). Weekly OT is computed from the full workweek even when you are looking at a single day.
- Estimated labor uses one rate per shift. An **Override Hourly Rate** above $0.00 replaces the job rate. Otherwise the shift uses that job’s **default hourly rate** when it is above $0.00. A blank or $0.00 override means “use the job rate.” Shifts with neither rate add hours but no dollars. Overtime is 1.5× whichever rate applies.
- Hours worked at another restaurant count toward daily and weekly overtime on the schedule you are looking at. Those other-restaurant shifts stay out of this store’s labor dollars.

### Meal-break warnings - California break support and multi state support

When meal rules are on, shifts that miss a required meal show a red **!** on the card. Hover the icon for the reason.

- First meal after 5 hours, 30 minutes, must start by the end of the 5th hour; waivable if the shift is 6 hours or less.
- Second meal after 10 hours; waivable up to 12 hours only if the first meal was taken.
- A scheduled break of at least the meal length counts as that meal.
- Adjacent breaks (one ends when the next starts) are allowed; overlapping breaks are rejected.
- Per-employee **first meal-break waiver** suppresses the first-meal warning when the shift is within the waiver window.

Warnings are visual. They do not block save, so you can still post a non-compliant schedule when you need to.

### Availability and time off

**Enable Availability** is on for each company until it is turned off under Scheduling settings. While it is off, the menu item, page, schedule bars, and overlap warnings are hidden for that company.

**Availability** is in the company menu. An employee sees the items their role already shows. A manager sees the full company menu.

Everyone can record times they cannot work. An entry is either one calendar day or the same weekday every week, for the whole day or a start and end time. It is saved on that person and applies at every restaurant, including loans, as soon as it is saved. There is no approval step.

**Time off** is on the same page and does have an approval step. A person asks for a range of days (up to 31), all day or between two times, with an optional note. Anyone whose role has Availability **Edit** approves or denies it, sees any published shifts the person already has on those days, and sees a count of waiting requests next to Availability in the menu. Both sides get a phone notification and an email. Approved days become ordinary unavailable entries, so the red bars and warnings work as above; cancelling removes them. Approvers' own requests are approved straight away. Approvals, denials and cancellations of approved time off are in the audit log.

- The Employee role stays at None. People still add and remove only their own entries.
- **Availability** is a role section with None, View, and Edit, in the same group as Employees and Scheduling. Restaurant managers and company managers have Edit. Existing Restaurant manager roles are updated to Edit. Other custom roles stay None until an administrator changes them.
- View opens the company list and cannot change it. Edit can add and remove entries for anyone in that company’s directory or on an active loan there.
- Managers with View or Edit see **Defined availability** at the bottom of the page. It lists only people who already have entries, with those times under the name. Choosing a name opens that person.

On the week view, a thin red bar sits at the top of that person’s day. All day is a full-width bar. A time range is the same bar with the hours written on it. On the day view, the bar covers only those hours, or the whole visible day when the entry is all day.

A shift on this schedule that overlaps the time shows a warning that names the day or the hours, next to the meal and minor warnings. Save, drag, copy, and publish stay allowed. Grey shifts from another restaurant do not get this warning.

### Shift Swap

**Enable Shift Swapping** is off until a company turns it on under Scheduling settings. While it is off, the menu item, page, and actions are hidden for everyone at that company.

Anyone in the company directory, and anyone on an active loan there, can offer one of their own published shifts on a day after today, or request a published shift that is already on the board. An employee-offered shift stays on that person’s schedule until a manager approves. A published shift with no owner can be requested the same day; earlier days cannot. The person requesting it must already have that job, must not overlap the shift on any restaurant’s schedule, and must not pick up a shift that would create a minor-rule warning.

**Shift Swap** is a role section with None, View, and Edit, in the same group as Employees and Scheduling. The Employee role stays None, and people can still offer and request their own shifts. View opens the approval list and cannot change it. Edit can approve, deny, or cancel an employee’s offer. Restaurant managers and other custom roles stay None until an administrator assigns Shift Swap. Company managers do not receive it automatically.

Approving a request assigns the published shift to that person and closes the other pending requests. Denying one request leaves the offer open. Each approval tile shows the claimer, who is giving the shift up when it is not unassigned, and the on-clock hours that day and workweek that would result.

When company MMS is on, a text goes to eligible employees when a swap is offered or when an unassigned shift gets its first request. Approval texts the person who received the shift. A denial texts the original owner, when there is one, and the person who asked. Cancelling an employee’s offer texts that person and anyone with a pending request. If Twilio is not fully configured, the message is written to the server console and the swap is still saved.

### Shift editing

Click a shift or an empty cell to create or edit.

- Worker, job, date, start/stop on the 15-minute grid.
- Multiple breaks per shift, shown as a hatch on the bar.
- Copy a shift to another day.
- A person cannot be booked on two overlapping shifts.
- Optional **historical lock**: when enabled, today and earlier dates cannot be created, moved, copied, deleted, or published.

### Jobs and pay

Each job on a team can have a **default hourly rate**. On the employee, **Override Hourly Rate** is optional and wins only when it is above $0.00.

- The home store assigns jobs from that company’s list. One job is **primary**. Saving jobs with none marked primary is rejected.
- A new shift defaults to the primary job. The job list is only jobs assigned to that person. Someone with no assigned job does not appear on the week or day schedule and cannot be placed on a shift.
- An open shift can still have no job. Copy week keeps the job when the person is still assigned to it, otherwise it uses their primary job.

### Loaning employees

Every person has one **home store**. The home store can loan them to other companies with **Loaned to**. A loan puts them on that store’s schedule without adding a directory role there.

- At the loaned store their name has a black circle with a white **L**. Hover shows “Loaned from {home store}.”
- Their job list is the jobs assigned at the home store, including the primary job. Pay uses the home store’s override rate.
- Shifts they work at another restaurant show on this calendar in light grey, with the time and the other company’s name. Those cards are view-only: they are not opened, dragged, edited, or copied.
- Meal, minor, and overtime rules are the rules of the restaurant on the screen. The person’s meal-break waiver and birth date still come from the home store. Grey shifts are included when calculating overtime and minor limits for the week, and the on-screen restaurant’s own shifts pick up the overtime share. Meal warnings stay on each local shift.

### Employee loan management

**Employee loans** is a management tool in the menu. It is available to Administrators and to anyone whose role can edit Company settings.

- The list is everyone currently loaned out from a store you can administer: name, home store, and each destination.
- **Change** replaces that person’s full set of loans. **Remove** ends one destination. When the last destination is removed, they leave the list.
- Only the home store can change loans (or administrators). A loan cannot point at the home store, and a store where the person already has a directory entry is not a loan.

### Hours templates

Each location can assign an hours template that shapes the day-view grid.

- **Earliest in / latest out** set the scheduling window (for example 8:00 AM–midnight).
- Optional **business hours** paint a lighter band inside that window (for example 10:00 AM–10:00 PM).
- Closed days, copy Monday to all days, and per-location assignment so brands can differ.

### People, teams, and jobs

- Directory of employees with team membership and admin flags.
- **Deactivate** hides someone from the schedule picker and People settings without deleting their history. Existing shifts stay on the calendar as **Unassigned**.
- **Show deactivated** is off by default (`?deactivated=1` to review).
- You cannot deactivate yourself.
- Teams have their own timezone, week start, color, and jobs (Server, Cook, Host, …).
- Responsibilities are a company-level duty list you can maintain alongside the schedule.

### Company and account

Settings:

| Section | What it covers |
| --- | --- |
| Company | Name, default timezone, week-start day |
| Hours | Templates and the location’s assigned window |
| Scheduling | Historical lock, US state, meal rules, overtime rules, fair workweek rules, availability, shift swap and AI assistant switches |
| Staffing and shifts | Head count per job by weekday and hour, shift shapes (Open/Mid/Close), min/max shift length, and the requests Generate week follows |
| Teams | Team identity, jobs, colors, and each job’s default hourly rate |
| Responsibilities | Shared duties |
| People | Directory, home store, jobs, override hourly rate, loans, and who manages other stores |
| Account | Name, email, phone, password, and a personal **iCal** feed |
| Roles | Role based permissions for all the features of the schedule app |

Choosing a US state loads that state’s meal and overtime defaults (California is first). You can then tune the numbers. Minor hour and curfew rules are next.

### Access and notifications

- Sign up, login, activation links, and password reset via Auth.js.
- Company admins manage people and settings; workers see their own schedule context.
- The app can be installed on a phone's home screen (web app manifest and a service worker). People turn on **Phone notifications** per device in My account and then get Web Push notifications when a schedule is posted, a shift swap changes or a shift is offered, and when time off is asked for or decided. Set the `VAPID` variables to turn this on.
- Email (Mailgun) is optional. Weekly schedule MMS is configured per company in Settings → MMS (Twilio). If MMS is off, publish messages print to the server console.

### AI agents (MCP server)

- People can connect Claude or another MCP client to `<your app URL>/api/mcp`. It uses OAuth 2.1 with PKCE and Dynamic Client Registration, built into the app, so no extra keys or services are needed.
- Off by default. An Administrator turns it on in Settings → AI agents, where they also see every connection and a log of every call, and can revoke any connection.
- Each person picks what the assistant may do: read their own schedule, read all schedules and employees, change their availability, or offer and pick up shifts. Their current role always limits this.
- See [docs/guide/ai-agents.md](docs/guide/ai-agents.md).

## Quick start

```bash
cd web
cp .env.example .env
npm install
npx prisma migrate deploy
npx prisma db seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

| Role | Email | Password |
| --- | --- | --- |
| Manager | `manager@schedmaker.local` | `scheduler123` |
| Support | `support@schedmaker.local` | `scheduler123` |

These accounts are for a local database only. The Support account must set up two-step sign-in before it can do anything.

Set `DATABASE_URL` to your Postgres instance and generate `AUTH_SECRET`. The seed targets the `scheduler` database as `schedUser`. `npx prisma migrate deploy` does not need `CREATEDB` for a shadow database.

Optional disposable Postgres on port 5433:

```bash
docker compose up -d
```

## Deploy to Vercel

1. Import the repository in Vercel and set **Root Directory** to `web`. Vercel runs the `vercel-build` script, which applies pending migrations (`prisma migrate deploy`) before `next build`.
2. Create two Postgres databases (for example Prisma Postgres): one for Production and one for Preview. Never point Preview at the production database, because every preview deploy runs migrations.
3. Set environment variables per environment:

| Variable | Production | Preview |
| --- | --- | --- |
| `DATABASE_URL` | Production database, plain `postgres://` connection string | Preview database |
| `AUTH_SECRET` | `openssl rand -hex 32` | A different value |
| `AUTH_URL` | `https://your-domain` | Leave unset; links use the deployment's own URL |
| `MAILGUN_*`, `TWILIO_*` | As needed | Optional |
| `ANTHROPIC_API_KEY` | Optional. Turns on the AI assistant (Claude Haiku) for companies that switch it on | Optional |
| `SOLVER_SECRET` | Optional. When unset, the app and the solver function derive a shared secret from `AUTH_SECRET` | Optional |
| `SOLVER_URL` | Leave unset; the app calls its own `/api/solve` | Leave unset |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Phone notifications. See [Phone notifications (VAPID keys)](#phone-notifications-vapid-keys) below | Same values, or leave unset |
| `CRON_SECRET` | `openssl rand -hex 32`. Vercel Cron sends it to `/api/cron/cleanup`, which deletes expired tokens, codes and old logs once a day | Optional |

### Phone notifications (VAPID keys)

Push notifications use the Web Push standard, which needs one VAPID key pair per site. It is free and needs no outside account: browsers' own push services (Apple, Google, Mozilla, Microsoft) deliver the messages.

1. Make a key pair once, on any computer:

   ```bash
   cd web
   npx web-push generate-vapid-keys
   ```

   It prints a **Public Key** and a **Private Key**.
2. In Vercel → Settings → Environment Variables, add:

   | Variable | Value |
   | --- | --- |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | The public key |
   | `VAPID_PRIVATE_KEY` | The private key. Mark it **Sensitive**; never commit it |
   | `VAPID_SUBJECT` | `mailto:` plus an address push services can contact about problems, for example `mailto:ops@your-domain` |

   Use the same three values for Production and Preview if they share a database. Subscriptions are saved in the database and only work with the key pair that made them.
3. Redeploy. My account now shows **Turn on notifications**. Until the keys are set, it says notifications aren't set up and nothing is sent.

Keep the same key pair from then on. A new pair makes every saved subscription stop working, and people have to turn notifications on again on each device. If the private key leaks, make a new pair anyway and tell people to turn notifications back on.

For local development, put the same three variables in `web/.env.local` (any pair works; make a separate one for local). Push needs HTTPS or `localhost`, and does not work in private or incognito windows. On iPhone and iPad (iOS 16.4 or later), notifications only work after Schedmaker is added to the home screen and opened from there.

Database migrations run during the build only for production deployments (`scripts/migrate-if-production.mjs`). Give Preview its own `DATABASE_URL` and run `npx prisma migrate deploy` against it yourself; a preview build never changes the production database.

The schedule generator runs as a Python function (`web/api/solve.py`, OR-Tools) in the same project, and Vercel installs `web/requirements.txt` for it. On protected preview deployments, turn on **Protection Bypass for Automation** (Settings → Deployment Protection) so the app can call its own solver. In local development there is no Python function: set `SOLVER_URL` to a deployed `/api/solve` and `SOLVER_SECRET` to the same value as there.

Do not run the seed against production: it creates demo accounts with known passwords. Vercel's servers run on UTC, and the app works in each company's own time zone, so no time zone setting is needed. On Vercel, unconfigured MMS messages go to the function log, and the preview image is not kept.

## Stack

- [Next.js](https://nextjs.org/) App Router and React
- [PostgreSQL](https://www.postgresql.org/) with [Prisma](https://www.prisma.io/)
- [Auth.js](https://authjs.dev/) sessions
- Tailwind CSS

---

## Screenshots

### Week view

People down the side, days across the top, Hours/OT on the right, staffing needs under the grid, and a labor overview at the bottom. Rule warnings appear as a red mark on the shift, unavailable times as red bars, and drafts with a dashed outline. Previous, Today and Next, Week or Day, People or Jobs, Publish, and a More menu sit in one toolbar.

![Week calendar](docs/screenshots/week-view.png)

### Day view

A 15-minute timeline with grey hours-template bands, compact shift bars, and per-hour totals along the bottom.

![Day calendar](docs/screenshots/day-view.png)

### Rule Warnings Described

![Rule violations](docs/screenshots/rule-violations.png)

### Estimated labor breakdown by job $

Dollars use the job’s default hourly rate, or the employee’s override when that override is above $0.00.

![Estimated labor](docs/screenshots/estimated-labor.png)

### Overtime scheduled view

![Overtime](docs/screenshots/overtime.png)

### Generate week

More → Generate week fills the week with draft shifts from staffing needs, hour limits, availability and labor rules. With the AI assistant on, you can add requests in plain English.

![Generate week](docs/screenshots/generate-week.png)

### Availability

One-off dates and every-week days when someone cannot work. They show as thin red bars on the schedule, and a shift that overlaps one gets a warning.

![Availability](docs/screenshots/availability.png)


### Loan Management

<img width="1213" height="491" alt="image" src="https://github.com/user-attachments/assets/5de73f9a-c645-40a1-85ac-f255b7578fca" />

### Shift Swapping Marketplace

Employees offer and request shifts; a manager approves, seeing each person’s day and week hours after the swap.

![Shift swaps](docs/screenshots/shift-swaps.png)


### Scheduling settings

Feature switches (Availability, Shift Swap, AI assistant), location state, meal-break, overtime and minor rules, fair workweek rules, and the optional lock on historical dates.

![Scheduling settings for California meal and overtime rules](docs/screenshots/settings-scheduling.png)

### Hours templates

Earliest in, latest out, and optional business hours for each day of the week.

![Hours template editor for restaurant hours](docs/screenshots/settings-hours.png)

### Company settings

Name, default timezone, and the day the workweek starts.

![Company settings accordion](docs/screenshots/settings-company.png)

### Role configuration

None, View, or Edit for each section, including the ability to create companies.

![Role configuration](docs/screenshots/settings-roles.png)

### Employee Management

![Employees](docs/screenshots/employees.png)

### AI agents

Settings → AI agents: turn on connections, copy the MCP server URL, see who is connected, revoke access, and follow every action an agent takes.

![AI agents settings](docs/screenshots/settings-agents.png)

### Audit log

Role changes, password resets, deactivations, settings changes and agent connections, with who did it and when.

![Audit log](docs/screenshots/audit-log.png)

### My account

Profile, password, two-step sign-in, a private calendar link, and the AI assistants you have connected.

![My account](docs/screenshots/account.png)

---

Schedmaker is an [MIT-licensed](LICENSE) project. It started from [Staffjoy](https://github.com/Staffjoy/v2), the open-source employee scheduler created by StaffJoy, Inc.
