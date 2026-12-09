"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Building2,
  CalendarDays,
  CalendarOff,
  ChevronDown,
  ChevronRight,
  Handshake,
  LogOut,
  Settings,
  UserRound,
  Users,
} from "lucide-react";
import { logoutAction } from "@/lib/actions/auth";
import { cn } from "@/lib/utils";
import type { MenuCapabilities } from "@/lib/roles";

export type AppMenuCompany = {
  id: string;
  name: string;
  capabilities: MenuCapabilities;
  teams: { id: string; name: string }[];
  /** Time-off requests waiting for this person to approve. */
  pendingTimeOff?: number;
};

export type AppNavProps = {
  companyId?: string;
  capabilities?: MenuCapabilities;
  teams?: { id: string; name: string }[];
  companies?: AppMenuCompany[];
  loanSwaps?: { id: string; name: string }[];
  narrowMenu?: boolean;
  pendingTimeOff?: number;
  /** Called after a link is followed, so the phone menu can close. */
  onNavigate?: () => void;
};

const NO_CAPABILITIES: MenuCapabilities = {
  employees: false,
  schedule: false,
  settings: false,
  loans: false,
  switchCompany: false,
  shiftSwap: false,
  availability: false,
};

function NavLink({
  href,
  icon: Icon,
  children,
  onNavigate,
  exact = false,
  indent = false,
  badge,
}: {
  href: string;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  onNavigate?: () => void;
  exact?: boolean;
  indent?: boolean;
  badge?: number;
}) {
  const pathname = usePathname();
  const path = href.split("?")[0]!;
  const active = exact ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium",
        indent && "pl-9",
        active ? "bg-teal/10 text-teal-dark" : "text-ink hover:bg-black/5",
      )}
    >
      {Icon ? <Icon className={cn("h-4 w-4 shrink-0", active ? "text-teal-dark" : "text-muted")} /> : null}
      <span className="min-w-0 truncate">{children}</span>
      {badge ? (
        <span
          className="ml-auto rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-800"
          aria-label={`${badge} waiting`}
        >
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-3 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wide text-muted">
      {children}
    </div>
  );
}

function CompanyLinks({
  company,
  onNavigate,
  indent = false,
}: {
  company: AppMenuCompany;
  onNavigate?: () => void;
  indent?: boolean;
}) {
  const base = `/app/companies/${company.id}`;
  const caps = company.capabilities;
  const teams = caps.schedule ? company.teams : [];
  return (
    <>
      {teams.length === 1 ? (
        <NavLink
          href={`${base}/teams/${teams[0]!.id}/scheduling`}
          icon={CalendarDays}
          onNavigate={onNavigate}
          indent={indent}
        >
          Schedule
        </NavLink>
      ) : null}
      {teams.length > 1 ? (
        <>
          <div className={cn("flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-ink", indent && "pl-9")}>
            <CalendarDays className="h-4 w-4 shrink-0 text-muted" />
            Schedules
          </div>
          {teams.map((team) => (
            <NavLink
              key={team.id}
              href={`${base}/teams/${team.id}/scheduling`}
              onNavigate={onNavigate}
              indent
            >
              {team.name}
            </NavLink>
          ))}
        </>
      ) : null}
      {caps.employees ? (
        <NavLink href={`${base}/employees`} icon={Users} onNavigate={onNavigate} indent={indent}>
          Employees
        </NavLink>
      ) : null}
      {caps.availability ? (
        <NavLink href={`${base}/availability`}
          icon={CalendarOff}
          onNavigate={onNavigate}
          indent={indent}
          badge={company.pendingTimeOff}
        >
          Availability
        </NavLink>
      ) : null}
      {caps.shiftSwap ? (
        <NavLink href={`${base}/shift-swaps`} icon={ArrowLeftRight} onNavigate={onNavigate} indent={indent}>
          Shift Swap
        </NavLink>
      ) : null}
      {caps.loans ? (
        <NavLink href={`${base}/loans`} icon={Handshake} onNavigate={onNavigate} indent={indent}>
          Employee loans
        </NavLink>
      ) : null}
      {caps.settings ? (
        <NavLink href={`${base}/settings`} icon={Settings} onNavigate={onNavigate} indent={indent}>
          Settings
        </NavLink>
      ) : null}
    </>
  );
}

function CompanyGroup({ company, onNavigate }: { company: AppMenuCompany; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-medium text-ink hover:bg-black/5"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" />
        )}
        <span className="min-w-0 truncate">{company.name}</span>
      </button>
      {open ? <CompanyLinks company={company} onNavigate={onNavigate} indent /> : null}
    </div>
  );
}

export function AppNav({
  companyId,
  capabilities,
  teams = [],
  companies = [],
  loanSwaps = [],
  narrowMenu = false,
  pendingTimeOff,
  onNavigate,
}: AppNavProps) {
  const current: AppMenuCompany | null = companyId
    ? { id: companyId, name: "", capabilities: capabilities ?? NO_CAPABILITIES, teams, pendingTimeOff }
    : null;
  const showAvailability =
    !current &&
    !narrowMenu &&
    companies.length > 1 &&
    companies.some((company) => company.capabilities.availability);
  const canSwitchCompany = Boolean(
    capabilities?.switchCompany || companies.some((company) => company.capabilities.switchCompany),
  );

  return (
    <nav className="flex flex-col gap-0.5 text-ink" aria-label="Main">
      {current ? (
        <>
          <CompanyLinks company={current} onNavigate={onNavigate} />
          {loanSwaps.length ? <GroupLabel>On loan</GroupLabel> : null}
          {loanSwaps.map((loan) => (
            <NavLink
              key={loan.id}
              href={`/app/companies/${loan.id}/shift-swaps`}
              icon={ArrowLeftRight}
              onNavigate={onNavigate}
            >
              Shift Swap · {loan.name}
            </NavLink>
          ))}
        </>
      ) : null}

      {!current && companies.length === 1 ? (
        <CompanyLinks company={companies[0]!} onNavigate={onNavigate} />
      ) : null}
      {!current && companies.length > 1 ? (
        <>
          <GroupLabel>Companies</GroupLabel>
          {companies.map((company) => (
            <CompanyGroup key={company.id} company={company} onNavigate={onNavigate} />
          ))}
        </>
      ) : null}
      {showAvailability ? (
        <NavLink href="/app/availability" icon={CalendarOff} onNavigate={onNavigate}>
          Availability
        </NavLink>
      ) : null}

      <div className="my-2 border-t border-border" />
      {canSwitchCompany || !current ? (
        <NavLink href="/app" icon={Building2} onNavigate={onNavigate} exact>
          {current ? "Switch company" : "Your companies"}
        </NavLink>
      ) : null}
      <NavLink href="/account" icon={UserRound} onNavigate={onNavigate}>
        My account
      </NavLink>
      <form action={logoutAction}>
        <button
          type="submit"
          className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm font-medium text-ink hover:bg-black/5"
        >
          <LogOut className="h-4 w-4 shrink-0 text-muted" />
          Log out
        </button>
      </form>
    </nav>
  );
}
