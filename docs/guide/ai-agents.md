# AI agents

You can connect an AI assistant, such as Claude, to Schedmaker. The assistant can then answer questions like "When do I work next week?" or do simple tasks like "Mark me off December 24 to 26", acting as you.

## Turning it on

An Administrator turns it on in **Settings → AI agents → Allow AI agent connections**. It's off for every new company. Turning it off stops every connected assistant right away, and nobody can connect a new one.

![AI agents settings](../screenshots/settings-agents.png)

Who can see and change this page is set by the **AI agents** row in **Settings → Roles**. Administrators have Edit. Other roles start at None.

## Connecting an assistant

1. Copy the **MCP server URL** from Settings → AI agents. It ends in `/api/mcp`.
2. In Claude, open **Settings → Connectors → Add custom connector** and paste the URL. Other assistants that support MCP with OAuth work the same way.
3. Your browser opens Schedmaker. Sign in if you aren't already.
4. Pick the company, tick what the assistant may do, and click **Approve**.

The approval screen shows the app's name and the address it sends you back to. Any app can call itself anything, so check the address: it should belong to the assistant you are connecting (for example claude.ai). Only approve apps you trust.

## What an assistant may do

You choose these when you approve. An assistant can never do more than your role allows, even if you tick more. If your role changes later, the assistant's access changes with it straight away.

| Choice | What the assistant can do | Your role also needs |
|---|---|---|
| Read your own schedule | See your published shifts, your unavailable times, your jobs and the swap board | Nothing extra |
| Read all schedules and employees | See every team's schedule, including drafts and open shifts. See the employee list and everyone's unavailable times | Scheduling **Edit**. Employees **View** for the employee list. Availability **View** for other people's times. Pay rates on the employee list only with Employees **Edit** |
| Change your availability | Add or remove times you can't work. Ask for time off, up to 31 days at a time | Availability turned on for the company |
| Offer and pick up shifts | Offer your shifts, ask for offered or open shifts, take back your offers. Approve or deny requests and cancel offers, if your role can | Shift Swap turned on for the company. Shift Swap **Edit** to approve or deny |

**Labor dollars.** If your role can edit the schedule, the assistant also sees what each shift costs: the pay rate, regular and overtime hours, and an estimated cost, with totals by person and by job. This is the same estimate as the labor summary under the schedule: the person's pay rate, or the job's rate if they have none, with overtime at 1.5 times. Open shifts and people without a rate add nothing. Overtime counts each person's whole workweek, including shifts on other teams and at other companies, so it can be a little higher than the summary for a single team.

Time off asked for through the assistant is a normal time-off request: it waits for a manager to approve it, unless your role can approve time off, and then it is approved straight away. The assistant tells you which it is, and about any published shifts you already have on those days. It can also show your recent requests and whether they were approved.

Shift swaps follow the usual rules. A manager still approves who gets a shift, and the same text messages go out as when you use the Shift Swap page.

## Activity log and revoking access

Every call an assistant makes is listed under **Settings → AI agents → Activity**. Each row shows who, which app, what it did and the result:

- **In progress** while the call is running.
- **Done**, **Denied** (not allowed by the connection or the role) or **Error**.
- **No result** if a call never finished.

You can filter by person or result, and click **Refresh** to see new calls.

**Connected agents** lists every live connection. An Administrator can **Revoke** any of them. You can revoke your own under **My account → Connected apps**. A revoked assistant stops working at once. To use it again, connect it again.

## Limits

- An assistant may make 120 calls an hour.
- Its sign-in lasts an hour and renews itself for up to 30 days of use. After that, you approve it again.
- Schedule and availability questions cover at most 31 days at a time.
