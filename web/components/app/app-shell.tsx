import Link from "next/link";
import { auth } from "@/auth";
import { AppMenu, type AppMenuCompany } from "@/components/app/app-menu";
import { AppNav } from "@/components/app/app-nav";
import type { MenuCapabilities } from "@/lib/roles";

export async function AppShell({
  children,
  companyId,
  companyName,
  teams,
  capabilities,
  companies,
  loanSwaps,
  narrowMenu,
  pendingTimeOff,
}: {
  children: React.ReactNode;
  companyId?: string;
  companyName?: string;
  teams?: { id: string; name: string }[];
  capabilities?: MenuCapabilities;
  companies?: AppMenuCompany[];
  loanSwaps?: { id: string; name: string }[];
  narrowMenu?: boolean;
  pendingTimeOff?: number;
}) {
  const session = await auth();
  const userLabel = session?.user?.name || session?.user?.email;
  const nav = { companyId, capabilities, teams, companies, loanSwaps, narrowMenu, pendingTimeOff };

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-ink text-white print:hidden">
        <div className="flex items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <AppMenu {...nav} />
            <Link href="/app" className="text-lg font-bold text-teal">
              Schedmaker
            </Link>
            {companyName ? (
              <span className="truncate text-sm text-white/80">{companyName}</span>
            ) : null}
          </div>
          {userLabel ? <span className="hidden text-sm text-white/80 sm:inline">{userLabel}</span> : null}
        </div>
      </header>
      <div className="flex min-h-[calc(100vh-53px)]">
        <aside className="hidden w-56 shrink-0 border-r border-border bg-white lg:block print:hidden">
          <div className="sticky top-[53px] max-h-[calc(100vh-53px)] overflow-y-auto px-2 py-4">
            <AppNav {...nav} />
          </div>
        </aside>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-[1400px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
