import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { appBaseUrl } from "@/lib/app-url";
import { listMenuCompanies } from "@/lib/permissions";
import { AppShell } from "@/components/app/app-shell";
import { AccountSettings } from "@/components/account/account-settings";
import { ConnectedApps } from "@/components/account/connected-apps";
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

  const base = appBaseUrl();
  const icalUrl = `${base}/api/ical/${user.id}?token=${user.icalToken}`;

  return (
    <AppShell companies={menuCompanies}>
      <AccountSettings
        user={{
          name: user.name,
          email: user.email,
          phoneNumber: user.phoneNumber,
          photoUrl: user.photoUrl,
        }}
        icalUrl={icalUrl}
      />
      {connections.length > 0 ? (
        <div className="mt-8">
          <ConnectedApps rows={connections} />
        </div>
      ) : null}
    </AppShell>
  );
}
