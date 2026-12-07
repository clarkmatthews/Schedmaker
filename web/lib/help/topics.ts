export const HELP_TOPICS = {
  companyVsTeam: {
    title: "Company and team",
    body: "A company is the workplace you schedule for. A team is a group inside that workplace with its own calendar — for example Front of House. You can have more than one team in the same company.",
  },
  weekVsDay: {
    title: "Week and day",
    body: "Week shows seven days across. Day shows one date as a timeline, with a per-hour footer so you can see who is on the floor at a given time. Click a day name in week view to jump there.",
  },
  viewBy: {
    title: "View by employee or job",
    body: "Employee view is a row per person. Job view is a row per position. The same shifts appear in both — only the grouping changes.",
  },
  publish: {
    title: "Publish",
    body: "New shifts start as drafts. Employees only see published shifts assigned to them. Publish day or week publishes every shift on a date that can still be changed. When today and earlier dates are locked, drafts on those days are deleted and the later days are published. Shifts already published on locked days stay as they are. Unpublish hides them again.",
  },
  generateWeek: {
    title: "Generate week",
    body: "Fills this week with draft shifts using AI, from your staffing needs, shift shapes, hour limits, availability and labor rules. An optimization engine picks the shifts, and the same rule checks as the calendar run on every one before it is saved. With the AI assistant on, you can also add requests in plain English and ask why a shift went to someone. Published shifts, shifts you made or changed, and locked or past days are kept. Earlier generated drafts you have not touched are replaced. Needs nobody can cover become Unassigned shifts. Nothing is sent to staff until you publish.",
  },
  scheduleToolbar: {
    title: "Schedule toolbar",
    body: "Arrows and Today move between weeks or days. Week shows seven days; Day shows one date as a timeline. People or Jobs picks a row per person or a row per position. Publish makes drafts visible to staff (Unpublish hides them again). More has Generate week, Copy last week, Clear, and Print week.",
  },
  clearSchedule: {
    title: "Clear day or week",
    body: "Deletes this team's shifts on the day or week you are looking at. You can clear only the drafts, or everything including published shifts. People who lose a published future shift get an email. Shifts on locked days are kept. This cannot be undone.",
  },
  staffingRows: {
    title: "Staffing needed",
    body: "One row per job with a staffing need, from Company settings → Staffing and shifts. Day view shows scheduled/needed people for each hour; week view shows how many person-hours are still short each day. A shift counts for an hour when it covers the whole hour. Unassigned shifts do not count.",
  },
  printWeek: {
    title: "Print week",
    body: "Opens a printer-friendly page in a new tab. Employees who open it only see their own published shifts.",
  },
  copyLastWeek: {
    title: "Copy last week",
    body: "Copies last week (or the same weekday last week) onto the dates you are looking at. This replaces what is already there — it does not merge. You will be asked to confirm first.",
  },
  hoursOt: {
    title: "Hours and overtime",
    body: "Hours are time on the clock after unpaid breaks. OT is overtime using this company’s rules — usually after 8 hours in a day or 40 in the week. Weekly overtime uses the workweek from Week starts in Company settings, even in day view.",
  },
  unassigned: {
    title: "Unassigned",
    body: "Open shifts with no person yet. Only managers see this row. Assign someone in the shift window when you know who will work it.",
  },
  laborOverview: {
    title: "Schedule overview",
    body: "Totals for the day or week you are looking at. Hours are on-clock time. Overtime uses the company’s rules and includes hours worked at other restaurants that week. Estimated labor uses the job rate, or the employee’s override when that is above $0.00, with overtime at 1.5×. Click a tile for the breakdown.",
  },
  laborWarnings: {
    title: "Rule warnings",
    body: "A red ! on a shift means a meal or minor-work rule looks off. Hover the mark to read why. Warnings do not block save — you can still publish and follow up.",
  },
  shiftBreaks: {
    title: "Breaks",
    body: "Unpaid time inside the shift, shown as a hatch on the bar. Breaks snap to 15 minutes, must stay inside the shift, and cannot overlap. On-clock hours and labor cost subtract this time.",
  },
  shiftPublish: {
    title: "Publish this shift",
    body: "Check this to make this one shift visible to the assigned person. You can also publish a whole day or week from the calendar toolbar.",
  },
  shiftResponsibilities: {
    title: "Responsibilities",
    body: "Optional duty labels for this shift, such as Closer. Turn the feature on and add labels under Company settings → Responsibilities.",
  },
  employeeRole: {
    title: "Role",
    body: "The role decides what this person can see and change in this company. You cannot change your own role. The company must keep at least one Administrator.",
  },
  employeeRate: {
    title: "Override Hourly Rate",
    body: "Replaces the job’s default rate when estimating labor. Leave this blank or 0.00 to use the rate on the job. Overtime is costed at 1.5× whichever rate applies.",
  },
  employeeWaiver: {
    title: "Meal-break waiver",
    body: "When meal rules are on, this can hide the first-meal warning on shorter shifts (up to 6 hours in California). It does not remove the break from the shift.",
  },
  employeeDeactivated: {
    title: "Deactivated people",
    body: "Deactivating takes someone off the roster without deleting their account or past shifts. Their old shifts show as unassigned. Check this box to find them again and reactivate.",
  },
  settingsCompany: {
    title: "Company",
    body: "The workplace name, time zone, and the weekday the workweek starts on. Time zone and week starts apply to every team calendar. Changing week starts also recalculates weekly overtime.",
  },
  settingsHours: {
    title: "Hours",
    body: "Templates that say when this workplace may be scheduled. Assign one template to the company. You can keep extras for holidays or seasonal weeks.",
  },
  settingsScheduling: {
    title: "Scheduling rules",
    body: "Lock past dates, pick a labor state for defaults, and tune meal, overtime, and minor-work rules. These drive the Hours/OT column and the warning marks on the calendar.",
  },
  settingsStaffing: {
    title: "Staffing and shifts",
    body: "How many people each job needs, hour by hour, on each weekday, plus the shift patterns (Open, Mid, Close) and shift lengths you use. The schedule generator aims at these numbers. They do not change existing shifts.",
  },
  settingsMms: {
    title: "MMS",
    body: "Optional picture-message of the week when you publish. Needs Twilio credentials. Staff still get email about published future shifts when this is off.",
  },
  settingsTeams: {
    title: "Teams",
    body: "Teams are the calendars in the menu. Each team has a name, color, and jobs (positions) that color the shift bars. Time zone and week start come from Company settings.",
  },
  settingsResponsibilities: {
    title: "Responsibilities",
    body: "Optional duty labels you can attach to a shift. Turn the feature on here, then add labels. A label can be company-wide or limited to one team.",
  },
  settingsRoles: {
    title: "Roles",
    body: "Each role sets None, View, or Edit for Employees, Scheduling, Create companies, and every settings section. Create extra roles if the three defaults are not enough.",
  },
  settingsAgents: {
    title: "AI agents",
    body: "Lets people connect AI assistants such as Claude to Schedmaker through its MCP server. Each person signs in and approves what the app may do, and it can never do more than their role allows. Every action is logged here, and you can revoke any connection.",
  },
  settingsAudit: {
    title: "Audit log",
    body: "Sensitive changes made in this company: role changes, password resets, deactivations, settings changes and AI agent access. Each row shows who did it, to whom and when. Entries can't be edited or deleted here.",
  },
  hoursWindows: {
    title: "Schedule window vs open hours",
    body: "Earliest in and latest out are the times you are allowed to save a shift. Business open and close only shade the “we are open” band on day view. You can allow a 6:00 AM prep shift even if the dining room opens at 10:00.",
  },
  permissionLevels: {
    title: "None, View, and Edit",
    body: "None hides that area. View can open it but not save. Edit can change it. Scheduling View is special: that person only sees their own published shifts.",
  },
  administratorLock: {
    title: "Administrator",
    body: "This role always has Edit on every area. You cannot weaken it or delete it. The company must keep at least one Administrator.",
  },
  icalFeed: {
    title: "Calendar feed",
    body: "A private link to your published shifts for Google Calendar, Apple Calendar, or Outlook. Anyone with the URL can see those shifts, so treat it like a password. Schedmaker shows it only once; creating a new link turns off the old one.",
  },
  historicalLock: {
    title: "Lock past dates",
    body: "When this is on, nobody can create, move, copy, delete, or publish shifts on today or any earlier date in the company time zone. Publishing a week deletes drafts on those days and publishes the later days. Shifts already published on locked days stay put. Future dates still edit normally.",
  },
} as const;

export type HelpTopicId = keyof typeof HELP_TOPICS;

export const SETTINGS_HELP = {
  company: "settingsCompany",
  hours: "settingsHours",
  scheduling: "settingsScheduling",
  staffing: "settingsStaffing",
  mms: "settingsMms",
  teams: "settingsTeams",
  responsibilities: "settingsResponsibilities",
  roles: "settingsRoles",
  agents: "settingsAgents",
  audit: "settingsAudit",
} as const satisfies Record<string, HelpTopicId>;
