import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { listMenuCompanies } from "@/lib/permissions";
import { AppShell } from "@/components/app/app-shell";
import { AccountSettings } from "@/components/account/account-settings";
import { ConnectedApps } from "@/components/account/connected-apps";
import { CalendarLink } from "@/components/account/calendar-link";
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
        <CalendarLink
          createdAt={
            user.icalToken.startsWith("sha256:") && user.icalTokenCreatedAt
              ? user.icalTokenCreatedAt.toISOString()
              : null
          }
        />
      </AccountSettings>
      {connections.length > 0 ? (
        <div className="mt-8">
          <ConnectedApps rows={connections} />
        </div>
      ) : null}
    </AppShell>
  );
}
