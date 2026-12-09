# Getting around

## Signing in

The home page is the sign-in screen. Use the email and password for your account. After you sign in, Schedmaker takes you to **Your companies**.

If you do not have an account yet, use **Sign up**. You will get an activation email. Open the link, set your name, phone, and password, and the account becomes active.

If you forgot your password, use **Reset**. Schedmaker emails a link that expires after a couple of hours. After you set a new password, other devices that were signed in will need to sign in again.

After five wrong passwords in a row, Schedmaker stops accepting sign-ins for that account from your network for 15 minutes. Wait, or use **Reset**.

If you turned on two-step sign-in, Schedmaker asks for the 6-digit code from your authenticator app after your password. If you lost your phone, type one of your recovery codes in the same box. Each recovery code works once.

If a manager added you as an employee, you may get an email (and a text if they entered your phone number). Use the activation link in that message the first time you sign in.

## Your companies

This is the first screen after login. Each card is a company you belong to. The number under the name is how many teams that company has.

- Click a company to go to the first page your role allows — usually Employees, then Scheduling, then Settings.
- **New company** creates a separate workplace. You become its Administrator, and it starts with one team.

A company is the whole workplace. A team is a group you schedule inside that workplace. Most people work in one company; some managers work in more than one.

## The menu

On a computer or tablet the menu is the sidebar on the left. On a phone, the menu icon (three lines) in the top-left opens it.

When you are inside a company, the menu can show:

- **Schedule**, or **Schedules** with each team underneath
- **Employees** — the people directory (if your role can see it)
- **Availability** — times you can't work, and time-off requests. A number next to it means requests are waiting for you to approve
- **Shift Swap** and **Employee loans**
- **Settings** — hours, roles, teams, and other company setup
- **Switch company** — back to Your companies (if your role can create companies)
- **My account** and **Log out**

When you are not inside a company (on Your companies or My account), the menu lists the companies you can open.

Items you do not have permission to see are hidden. That is expected — an Employee will not see Employees or Company settings.

The Schedmaker logo always takes you back to Your companies.

## My account

![My account](../screenshots/account.png)

**My account** is about you, not about the company.

- Update your name, email, or phone.
- Change your password. This signs other devices out.
- Turn on **Two-step sign-in**. Scan the key into an authenticator app (Google Authenticator, 1Password, Microsoft Authenticator and others), type the code it shows, and save the ten recovery codes somewhere safe. Schedmaker shows them only once. To turn two-step sign-in off or get new recovery codes, you need your password and a current code.
- **Phone notifications**: get a notification on this phone or computer when a schedule is posted, a shift swap changes, a shift is up for grabs, or a time-off request is decided. Turn it on separately on each device. On iPhone, add Schedmaker to your home screen first (Share, then **Add to Home Screen**) and open it from there.
- **Calendar link**: create a private link that puts your published shifts in Google Calendar, Apple Calendar, or Outlook. Schedmaker shows the link only once, so copy it into your calendar app right away. Anyone who has the link can see your published shifts. If it leaks, create a new link; the old one stops working at once.

You cannot change your own role from this page. A manager with the right permission does that on the Employees page.

## Use it like an app on your phone

Schedmaker can sit on your home screen and open full screen, like an app from a store.

- **iPhone**: open Schedmaker in Safari, tap **Share**, then **Add to Home Screen**.
- **Android**: open it in Chrome, tap the three dots, then **Install app** or **Add to Home screen**.

Then turn on **Phone notifications** in My account. If the button says notifications aren't set up, the server is missing its notification keys; whoever runs your Schedmaker site sets them up as described in the README under **Phone notifications (VAPID keys)**.
