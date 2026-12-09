# How it decides

This page is the “why did it do that?” list. The rules are the product, not hidden settings.

## One person, one time

A person cannot have two overlapping shifts. That check looks across **every team**, not only the calendar you are editing. If someone is already scheduled 4–10 elsewhere, you cannot also book them 5–9 here.

Unassigned shifts do not participate in that check, because they have no person yet.

## Closed days and hours windows

The assigned hours template is a hard stop on save. A closed weekday rejects the shift. A start or end outside the schedule window is rejected. The calendar also nudges new shifts to stay inside the window so you hit the error less often.

## Copy last week replaces

Copy last week (or copy the same weekday) **deletes** the target day or week, then writes the copied shifts. It is not a merge. Confirm only when you mean to replace what is there.

Copied shifts skip deactivated people. Jobs that were archived are cleared off the copies.

## Clear day or week

**Clear day** or **Clear week** deletes this team's shifts on the dates you are looking at. You choose between clearing only the drafts, or everything including published shifts. People who lose a published future shift get the same email as for a single delete. Shifts on locked days are kept. There is no undo.

## Draft vs published

| | Managers (Scheduling Edit) | Employees (Scheduling View) |
|---|---|---|
| Draft shifts | Visible | Hidden |
| Published shifts | Visible | Own shifts only |
| Unassigned | Visible | Hidden |
| Labor overview | Visible | Hidden |
| Print | Full week | Own published shifts |

New shifts start unpublished. Publish day/week, or the publish checkbox on one shift, is what makes them real for staff.

Email goes out for **published, future, assigned** shifts when they are created, changed, unpublished, or deleted. Reassigning a published future shift notifies the old person and the new person.

## Historical lock

When the lock is on, any action that would change today or an earlier calendar date (in the company time zone) is refused — create, edit, drag, copy, delete, or publish. Tomorrow is still editable.

## Overtime math

Overtime is computed when the page loads.

- Group a person’s shifts by calendar day in the company time zone.
- Daily overtime is hours past the daily threshold (8 by default).
- If seventh-day overtime is on, a seventh consecutive workday can count as overtime.
- Weekly overtime is remaining hours past the weekly threshold (40 by default), applied after daily overtime, working backward through the workweek that starts on the company’s Week starts day.
- On a day with several shifts, overtime is split across those bars in proportion to their length.

Unassigned shifts only use the daily rule.

## Availability and time off

Employees record times they **cannot** work from **Availability** in the menu. An entry is one calendar day or the same weekday every week, either all day or between a start and end time. It is saved on the person and takes effect right away, with no approval step. It applies at every restaurant that person works, including loans.

For days off that a manager should agree to, use **Time off** at the bottom of the same page. Pick the first and last day (up to 31 days), all day or between two times, and add a note if you like. Your request waits until someone whose role has **Availability** Edit approves or denies it, and you get a notification and an email either way. Once approved, the days show as unavailable on the schedule, with the same red bars and warnings. People who can approve time off get their own requests approved straight away. Approvers see the waiting requests on the Availability page, with any published shifts the person already has on those days, and a count next to **Availability** in the menu. Either side can cancel a request; cancelling removes the days again.

Everyone can add and remove their own entries. A role with **Availability** View can see everyone’s entries in the company. Edit can change them.

On the schedule, unavailable time shows as a thin red bar on that person’s day. A shift that overlaps it gets a warning that names the day or hours. It is a warning, not a block, so save, drag, copy, and publish still work. Grey shifts from another restaurant do not get this warning.

**Enable Availability** in Company settings → Scheduling rules turns the feature off for a company. While it is off, the menu item, page, bars, and warnings are hidden there. The entries are kept and come back when it is turned on again.

## Warning marks

Meal, minor, availability, rest, and weekly-maximum checks are warnings, not blockers. The red **!** is the notice. Saving and publishing still work.

A scheduled break that is at least as long as the required meal, and that starts in time, counts as that meal. The employee’s meal-break waiver can suppress the first-meal warning when the shift is short enough.

Minor warnings need a birth date on the person’s account.

**Weekly maximum.** When a person has a maximum weekly hours limit, the schedule adds up their on-clock hours for the workweek on every team and at every restaurant. If the total is over the limit, their last shift of the week on this calendar gets the mark. A loaned person’s limit comes from their home store.

**Rest between shifts.** When Fair workweek rules are on, a shift that starts less than the minimum rest hours after the same person’s previous shift ends gets a mark (for example, a close followed by an open). This also counts shifts on other teams and at other restaurants.

**Late publish.** When Fair workweek rules are on, publishing a day or week that starts sooner than the advance-notice days asks you to confirm first.

## Generate week

**Generate week** on the week view fills that week of the team with draft shifts. It needs staffing needs in Company settings → Staffing and shifts.

**What it keeps.** Published shifts, shifts you created, and generated shifts you have edited or moved all stay as they are and count toward coverage and hours. Days in the past, today when the historical lock is on, and closed days are skipped. Earlier generated drafts you have not touched are deleted and made again.

**Hard rules.** The generator never breaks these:

- Only people with a job on this team, scheduled in that job. Deactivated people are left out.
- One shift per person per day, never on a day they already work (on any team or at another restaurant), and never overlapping another shift.
- Inside the hours template's schedule window, and the shortest and longest shift length.
- Not during their unavailable times or confirmed time-off requests.
- Not above their maximum weekly hours (counting shifts elsewhere), or a manager's hour-limit request.
- Minors: the minor rules' earliest start, latest end, and daily and weekly hours.
- When Fair workweek rules are on, the minimum rest between shifts, also across other teams and restaurants.

**Goals, most important first.** Cover every staffing need; give requested shifts; keep shifts within the preferred longest shift and people within the weekly hours target; keep pay and overtime down; reach each person's minimum weekly hours, then get close to their preferred hours; use the saved shift shapes; use people's primary jobs; avoid more people than the need.

**Soft goals** (Company settings → Staffing and shifts) are the preferred longest shift (8 hours on the clock by default) and the weekly hours target (35 by default). The generator only goes past them when a staffing need would otherwise go uncovered, and the result lists each time it did. The weekly target applies to people without their own preferred weekly hours, and never pushes anyone below their own minimum. The longest shift and each person's maximum weekly hours stay hard limits.

**Meal breaks.** Each generated shift gets the meal breaks the meal rules require, placed to start in time. Coverage while someone is on a break is not counted yet.

**Checking.** Before anything is saved, every generated shift goes through the same checks as a shift you make by hand: times, hours window, overlaps, and the meal, minor, availability, rest and weekly-maximum warnings. A shift that fails a hard check is saved as Unassigned and listed. Warning marks are listed in the result.

**Needs nobody can cover** become Unassigned shifts for that job, so you can see them and fill them.

Everything it makes is a draft. Nothing is sent to staff until you publish. Generated drafts have a small ✦. Open one and choose **Why this shift?** to see why it went to that person and why others did not.

## AI requests and explanations

When **Enable AI assistant** is on in Scheduling rules and the server has an Anthropic API key, Generate week has a **Describe a request** box. Type what you want in plain words, for example “Maria can’t close on Tuesdays this month” or “one more server Friday 6 to 9pm”.

Claude reads the sentence and turns it into requests. The app, not the model, matches names to people, shapes to times and checks the dates, then shows one line per request. Nothing is saved until you press **Confirm**. If something is unclear, it asks instead of guessing.

The requests the generator understands are: someone cannot work (days and times), at most or at least some weekly hours, a specific shift for someone, and more or fewer people for a job at some hours. Active requests are listed in Company settings → Staffing and shifts, where you can remove them.

**Why this shift?** shows the facts the generator used (staffing need, shape, primary job, weekly hours, and why each other person who does that job did not get it). With the AI assistant on, Claude also writes them as a short paragraph, using only those facts.

What is sent to Anthropic: employee names, job and shift-shape names, dates, shift times, and the text you type. Pay rates, phone numbers and email addresses are never sent.

## Times are in the company time zone

Every shift time you pick, and every date on the calendar, is in the company’s time zone from Company settings. It does not matter where the server runs or what time zone your own computer uses. Copy last week keeps shifts at the same clock time when daylight saving time changes between the two weeks.

## Labor dollars

Estimated labor only includes people with an hourly rate greater than zero. Overtime hours are costed at 1.5× that rate. Breaks are not paid in this estimate.

## iCal

Each account has a private calendar feed URL on My account. It lists that person’s **published** shifts about one month back and three months forward, across teams. The link does not expire unless you treat it as compromised and an administrator helps you rotate access. Do not post it publicly.

## Notifications

| What happened | What people get |
|---|---|
| Added to a company | Email invite, and a text if a phone number was saved |
| Published future shift created or changed | Email to the assigned person |
| Published future shift unpublished or deleted | Email to the assigned person |
| Published week (MMS on and configured) | Picture message of the week |
| Password changed or reset | Other sessions are signed out |

If email or text is not configured on the server, the app still saves the schedule. Messages may only show up in the server log.

## Things the app does not do (yet)

- Employees can say when they cannot work, but not when they would prefer to work. Weekly minimum, preferred, and maximum hours are set by a manager on the Employees page.
- The schedule generator does not create shifts that end after midnight, and does not plan who covers the floor during breaks.
- There is no recurring “every Tuesday” shift template. Copy last week is the bulk shortcut.
- Break coverage (someone else watching the floor during a break) is not assigned in the shift window yet.
