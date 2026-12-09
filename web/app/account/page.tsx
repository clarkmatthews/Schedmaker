import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { listMenuCompanies } from "@/lib/permissions";
import { AppShell } from "@/components/app/app-shell";
import { PageHeader } from "@/components/ui/page-header";
import { AccountSettings } from "@/components/account/account-settings";
import { ConnectedApps } from "@/components/account/connected-apps";
import { CalendarLink } from "@/components/account/calendar-link";
import { PushSettings } from "@/components/account/push-settings";
import { pushConfigured } from "@/lib/push";
import { TwoFactorSettings } from "@/components/account/two-factor-settings";
import { loadMyConnections } from "@/lib/agents/activity";

export default async function AccountPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");

  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  if (!user) redirect("/");

  const [menuCompanies, connections] = await Promise.all([
    listMenuCompanies(session.user.id, session.user.support),
    loadMyConnections(session.user.id),
  ]);


  return (
    <AppShell companies={menuCompanies}>
      <PageHeader title="My account" description="Your profile, sign-in and calendar. These follow you to every company you work for." />
      <AccountSettings
        user={{
          name: user.name,
          email: user.email,
          phoneNumber: user.phoneNumber,
          photoUrl: user.photoUrl,
        }}
      >
        <TwoFactorSettings
          enabled={Boolean(user.totpEnabledAt)}
          recoveryLeft={user.totpRecoveryCodes.length}
          required={user.support}
        />
        <PushSettings publicKey={pushConfigured() ? process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY! : null} />
        <CalendarLink
          createdAt={
            user.icalToken.startsWith("sha256:") && user.icalTokenCreatedAt
              ? user.icalTokenCreatedAt.toISOString()
              : null
          }
        />
        {connections.length > 0 ? <ConnectedApps rows={connections} /> : null}
      </AccountSettings>
    </AppShell>
  );
}
