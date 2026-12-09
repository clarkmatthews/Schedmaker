# Company settings

Open **Settings** from the menu. The sections are listed on the left, in four groups: Workplace, Scheduling, Notifications and Access. Click one to open it. On a phone, pick the section from the list at the top. What you can see or change depends on your role; a section you can only look at is marked **View only**.

![Company settings](../screenshots/settings-company.png)

## Company

The company name, time zone, and the weekday the workweek starts on. Time zone and week starts apply to every team calendar. Changing week starts also recalculates weekly overtime.

## Hours

Hours templates define when the workplace may be scheduled.

![Hours templates](../screenshots/settings-hours.png)

You can keep more than one template (for example a regular week and a holiday week). One template is **assigned** to the company at a time. The first template you create is assigned automatically.

For each weekday:

- **Closed** — no shifts that day
- **Schedule start / end** — the earliest start and latest end you can save
- **Business start / end** — the open-hours shading on day view (what guests would think of as “we are open”)

Schedule window and open hours are not the same thing. You might allow a 6:00 AM prep shift even though the dining room opens at 10:00.

## Scheduling rules

![Scheduling rules](../screenshots/settings-scheduling.png)

- **Lock historical schedule** — blocks edits on today and earlier. See [Hours and labor](hours-and-labor.md).
- **Labor state** — picks default meal, overtime, and minor-rule presets. California is fully filled in.
- **Meal, overtime, and minor rules** — turn each set on or off and adjust the numbers. These drive the warnings and OT column on the calendar.
- **Enable Availability**: on by default. It lets people record when they cannot work and shows those times and warnings on the schedule. Turn it off to hide the Availability page, bars, and warnings for this company. See [How it decides](how-it-decides.md#availability-and-time-off).
- **Fair workweek rules**: off by default. Predictive scheduling laws differ by city and industry, so turn this on only where one applies to this location. It sets how many days ahead the schedule should be published and the minimum hours off between shifts. See [How it decides](how-it-decides.md#warning-marks).
- **Enable Shift Swapping**: lets employees offer published shifts to coworkers. A manager with Shift Swap Edit approves before the shift changes hands. While it is off, shift swapping is hidden for everyone at this company.
- **Enable AI assistant**: off by default. It lets managers type scheduling requests in plain English in **Generate week** and read a short explanation of why a generated shift went to someone. It uses Claude from Anthropic, and only works when the server has an Anthropic API key. Employee names, job and shift-shape names, dates and shift times are sent. Pay rates, phone numbers and email addresses are not. The schedule generator works without it. See [How it decides](how-it-decides.md#ai-requests-and-explanations).

## Staffing and shifts

What the schedule generator aims at. Saving here does not change any shifts.

- **Staffing needs**: pick a team and a weekday, then enter how many people each job needs in each hour (company time). The hours shown follow the assigned hours template. Tick other weekdays under **Also save this grid to** to copy the same grid to them.
- **Soft goals**: the preferred longest shift (8 hours on the clock by default) and a weekly hours target (35 by default). The generator stays within them unless a staffing need would otherwise go uncovered, and lists each time it went past one. The target applies to people without their own preferred weekly hours. Leave a box empty to turn that goal off.
- **Shift shapes and lengths**: the shortest and longest shift to create, and your usual shifts (for example Open 6:00 AM–2:00 PM, Close 4:00 PM–12:00 AM). An end time earlier than the start means the shift ends the next day. Limit a shape to certain days or jobs, or leave them blank for any.

- **Requests**: the time off, hour limits, requested shifts and staffing changes that **Generate week** follows, from today on. Managers add them from the Generate week dialog. **Remove** stops the generator from following one.

The generator only creates shifts that end by midnight, so shapes that end the next day are not used yet.

Restaurant managers have Edit here by default.

## Teams

Create and rename teams, and set each team’s color. Teams are the calendars in the menu. Time zone and week starts come from Company settings.

**Jobs** live on a team. Give a job a name and color. Archived jobs disappear from the shift picker but stay on shifts that already used them.

## Responsibilities

Optional duty labels you can attach to a shift (for example “Closer” or “Bar backup”). Turn the feature on here, then add labels. A responsibility can be company-wide or limited to one team.

Archived labels cannot be added to new shifts. Shifts that already have them keep them.

## MMS

Optional text-message picture of the week when you publish. You will need Twilio credentials, a from-number, and a manager phone. If MMS is on but not fully configured, Schedmaker logs the message instead of sending it.

Employees still get email about published future shifts even when MMS is off.

## Audit log

A list of who changed what: roles, passwords, deactivations, managed stores, company settings, scheduling rules, MMS settings and AI agent connections. See [Roles and access](roles-and-access.md#audit-log).
