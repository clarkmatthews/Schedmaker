import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { can, getCompanyAccess, hasSettingsAccess } from "@/lib/permissions";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "@/lib/settings/sections";
import type { PermissionSectionId } from "@/lib/roles";
import { CompanySettingsForm } from "@/components/settings/company-settings-form";
import { CreateTeamForm } from "@/components/settings/create-team-form";
import { ResponsibilitiesSettings } from "@/components/settings/responsibilities-settings";
import { SettingsAccordion } from "@/components/settings/settings-accordion";
import { TeamSettings } from "@/components/settings/team-settings";
import { HoursSettings } from "@/components/settings/hours-settings";
import { SchedulingSettings } from "@/components/settings/scheduling-settings";
import { aiConfigured } from "@/lib/ai/client";
import { ScheduleRequests } from "@/components/settings/schedule-requests";
import { zonedTodayKey } from "@/lib/scheduling/zoned";
import { MmsSettings } from "@/components/settings/mms-settings";
import { RolesSettings } from "@/components/settings/roles-settings";
import { StaffingSettings } from "@/components/settings/staffing-settings";
import { toHoursTemplateView } from "@/lib/scheduling/hours";
import { parseShiftLengthRules } from "@/lib/scheduling/generator-rules";
import { AgentsSettings } from "@/components/settings/agents-settings";
import { AuditLog } from "@/components/settings/audit-log";
import { loadAgentActivity, loadAgentConnections } from "@/lib/agents/activity";
import { appBaseUrl } from "@/lib/app-url";
import { headersOrigin, mcpResourceUrl } from "@/lib/oauth/tokens";
import { PageHeader } from "@/components/ui/page-header";

function parseSection(
  value: string | undefined,
  visible: { id: SettingsSectionId }[],
): SettingsSectionId {
  if (visible.some((item) => item.id === value)) return value as SettingsSectionId;
  return visible[0]?.id ?? "company";
}

export default async function CompanySettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/");
  const { companyId } = await params;
  const { section: sectionParam } = await searchParams;
  const access = await getCompanyAccess(session.user.id, companyId);
  if (!hasSettingsAccess(access, "view")) {
    redirect("/account");
  }

  const visibleSections = SETTINGS_SECTIONS.filter((item) =>
    can(access, item.id as PermissionSectionId, "view"),
  );
  const section = parseSection(sectionParam, visibleSections);

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    include: {
      teams: {
        where: { archived: false },
        include: { jobs: { orderBy: { name: "asc" } } },
        orderBy: { name: "asc" },
      },
      responsibilities: { orderBy: { name: "asc" } },
      hoursTemplates: { include: { days: true }, orderBy: { name: "asc" } },
      roles: { orderBy: { sortOrder: "asc" } },
      shiftShapes: { orderBy: [{ startSlot: "asc" }, { name: "asc" }] },
    },
  });
  if (!company) notFound();

  const staffingRequirements =
    section === "staffing"
      ? await prisma.staffingRequirement.findMany({
          where: { job: { team: { companyId }, archived: false } },
          select: { jobId: true, weekday: true, hour: true, count: true },
        })
      : [];
  const scheduleRequests =
    section === "staffing"
      ? await prisma.scheduleRequest.findMany({
          where: {
            companyId,
            active: true,
            endDate: { gte: new Date(`${zonedTodayKey(company.defaultTimezone || "UTC")}T00:00:00Z`) },
          },
          orderBy: { startDate: "asc" },
          select: { id: true, summary: true, sourceText: true },
        })
      : [];
  const agents =
    section === "agents"
      ? await (async () => {
          const [connections, activity, loggedUsers] = await Promise.all([
            loadAgentConnections(companyId),
            loadAgentActivity(companyId, {}),
            prisma.agentActionLog.findMany({
              where: { companyId },
              distinct: ["userId"],
              select: { user: { select: { id: true, name: true, email: true } } },
            }),
          ]);
          const people = new Map<string, string>();
          for (const row of loggedUsers) people.set(row.user.id, row.user.name || row.user.email);
          for (const row of connections) people.set(row.userId, row.person);
          return {
            connections,
            activity,
            people: [...people].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
            mcpUrl: mcpResourceUrl(headersOrigin(await headers()) ?? appBaseUrl()),
            renderedAt: new Date().getTime(),
          };
        })()
      : null;
  const auditRows =
    section === "audit"
      ? await (async () => {
          const rows = await prisma.auditLog.findMany({
            where: { companyId },
            include: { actor: { select: { name: true, email: true } } },
            orderBy: { createdAt: "desc" },
            take: 200,
          });
          const targetIds = [...new Set(rows.map((row) => row.targetUserId).filter((id): id is string => Boolean(id)))];
          const targets = await prisma.user.findMany({
            where: { id: { in: targetIds } },
            select: { id: true, name: true, email: true },
          });
          const names = new Map(targets.map((user) => [user.id, user.name || user.email]));
          return rows.map((row) => ({
            id: row.id,
            createdAt: row.createdAt.toISOString(),
            actor: row.actor ? row.actor.name || row.actor.email : "Someone",
            target: row.targetUserId ? (names.get(row.targetUserId) ?? null) : null,
            action: row.action,
            summary: row.summary,
          }));
        })()
      : [];
  const assignedHours = company.hoursTemplates.find(
    (template) => template.id === company.hoursTemplateId,
  );

  const hoursTemplates = company.hoursTemplates.map(toHoursTemplateView);
  const readOnly = Object.fromEntries(
    visibleSections.map((item) => [
      item.id,
      !can(access, item.id as PermissionSectionId, "edit"),
    ]),
  ) as Partial<Record<SettingsSectionId, boolean>>;
  // The AI agents panel checks Edit itself, so viewers can still filter the log.
  readOnly.agents = false;

  return (
    <div>
      <PageHeader title="Settings" description={company.name} />
      <SettingsAccordion
        companyId={companyId}
        section={section}
        sections={visibleSections}
        readOnly={readOnly}
        panels={{
          company: (
            <CompanySettingsForm
              company={{
                id: company.id,
                name: company.name,
                defaultTimezone: company.defaultTimezone,
                defaultDayWeekStarts: company.defaultDayWeekStarts,
              }}
            />
          ),
          hours: (
            <HoursSettings
              companyId={companyId}
              companyName={company.name}
              assignedTemplateId={company.hoursTemplateId}
              templates={hoursTemplates}
            />
          ),
          scheduling: (
            <SchedulingSettings
              companyId={companyId}
              companyName={company.name}
              lockHistoricalSchedule={company.lockHistoricalSchedule}
              availabilityEnabled={company.availabilityEnabled}
              shiftSwapEnabled={company.shiftSwapEnabled}
              aiEnabled={company.aiEnabled}
              aiConfigured={aiConfigured()}
              laborState={company.laborState}
              mealRules={company.mealRules}
              overtimeRules={company.overtimeRules}
              minorRules={company.minorRules}
              fairWorkweekRules={company.fairWorkweekRules}
            />
          ),
          staffing: (
            <div className="space-y-10">
            <StaffingSettings
              companyId={companyId}
              teams={company.teams.map((team) => ({
                id: team.id,
                name: team.name,
                jobs: team.jobs
                  .filter((job) => !job.archived)
                  .map((job) => ({ id: job.id, name: job.name, color: job.color })),
              }))}
              requirements={staffingRequirements}
              hoursTemplate={assignedHours ? toHoursTemplateView(assignedHours) : null}
              shapes={company.shiftShapes.map((shape) => ({
                name: shape.name,
                startSlot: shape.startSlot,
                endSlot: shape.endSlot,
                jobIds: shape.jobIds,
                weekdays: shape.weekdays,
              }))}
              shiftLengthRules={parseShiftLengthRules(company.shiftLengthRules)}
            />
            <ScheduleRequests
              companyId={companyId}
              requests={scheduleRequests}
              canEdit={can(access, "staffing", "edit") || can(access, "schedule", "edit")}
            />
            </div>
          ),
          mms: (
            <MmsSettings
              companyId={companyId}
              enabled={company.mmsEnabled}
              accountSid={company.mmsAccountSid}
              fromNumber={company.mmsFromNumber}
              managerPhone={company.mmsManagerPhone}
              authTokenSet={Boolean(company.mmsAuthToken)}
            />
          ),
          teams: (
            <div className="space-y-8">
              {company.teams.map((team) => (
                <TeamSettings
                  key={team.id}
                  companyId={companyId}
                  team={{
                    id: team.id,
                    name: team.name,
                    color: team.color,
                  }}
                  jobs={team.jobs.map((job) => ({
                    id: job.id,
                    name: job.name,
                    color: job.color,
                    archived: job.archived,
                    hourlyRate: job.hourlyRate == null ? null : Number(job.hourlyRate),
                  }))}
                />
              ))}
              <CreateTeamForm companyId={companyId} />
            </div>
          ),
          responsibilities: (
            <ResponsibilitiesSettings
              companyId={companyId}
              enabled={company.responsibilitiesEnabled}
              responsibilities={company.responsibilities}
            />
          ),
          agents: agents ? (
            <AgentsSettings
              companyId={companyId}
              enabled={company.agentsEnabled}
              canEdit={can(access, "agents", "edit")}
              mcpUrl={agents.mcpUrl}
              timezone={company.defaultTimezone || "UTC"}
              connections={agents.connections}
              people={agents.people}
              initialActivity={{ rows: agents.activity.rows, hasMore: agents.activity.hasMore }}
              renderedAt={agents.renderedAt}
            />
          ) : null,
          audit: <AuditLog rows={auditRows} timezone={company.defaultTimezone || "UTC"} />,
          roles: (
            <RolesSettings
              companyId={companyId}
              canEdit={can(access, "roles", "edit")}
              roles={company.roles}
            />
          ),
        }}
      />
    </div>
  );
}
