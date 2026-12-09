"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { SETTINGS_HELP } from "@/lib/help/topics";
import { SETTINGS_SECTIONS, type SettingsSection, type SettingsSectionId } from "@/lib/settings/sections";
import { cn } from "@/lib/utils";
import { HelpTip } from "@/components/ui/help-tip";
import { Select } from "@/components/ui/input";

const GROUPS: { label: string; ids: SettingsSectionId[] }[] = [
  { label: "Workplace", ids: ["company", "hours", "teams", "responsibilities"] },
  { label: "Scheduling", ids: ["scheduling", "staffing"] },
  { label: "Notifications", ids: ["mms"] },
  { label: "Access", ids: ["roles", "agents", "audit"] },
];

/**
 * Settings as one page per section: a list of sections on the left (a menu on
 * narrow screens) and the chosen section on the right.
 */
export function SettingsAccordion({
  companyId,
  section,
  panels,
  sections = SETTINGS_SECTIONS,
  readOnly,
}: {
  companyId: string;
  section: SettingsSectionId;
  panels: Partial<Record<SettingsSectionId, React.ReactNode>>;
  sections?: SettingsSection[];
  readOnly?: Partial<Record<SettingsSectionId, boolean>>;
}) {
  const router = useRouter();
  const visible = new Set(sections.map((item) => item.id));
  const grouped = GROUPS.map((group) => ({
    label: group.label,
    items: group.ids.flatMap((id) => sections.filter((item) => item.id === id)),
  })).filter((group) => group.items.length > 0);
  const ungrouped = sections.filter((item) => !GROUPS.some((group) => group.ids.includes(item.id)));
  if (ungrouped.length) grouped.push({ label: "More", items: ungrouped });
  const current = sections.find((item) => item.id === section) ?? sections[0];
  const href = (id: string) => `/app/companies/${companyId}/settings?section=${id}`;

  if (!current) return null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <div className="lg:hidden">
        <Select
          aria-label="Settings section"
          value={current.id}
          onChange={(event) => router.push(href(event.target.value))}
        >
          {grouped.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>

      <nav className="sticky top-20 hidden space-y-4 lg:block" aria-label="Settings sections">
        {grouped.map((group) => (
          <div key={group.label}>
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              {group.label}
            </div>
            {group.items.map((item) => {
              const active = item.id === current.id;
              return (
                <Link
                  key={item.id}
                  href={href(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "block rounded-md px-3 py-1.5 text-sm font-medium",
                    active ? "bg-teal/10 text-teal-dark" : "text-ink hover:bg-black/5",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <section className="min-w-0 rounded-lg border border-border bg-white">
        <div className="flex items-center gap-2 border-b border-border px-5 py-4">
          <h2 className="text-lg font-semibold text-ink">{current.label}</h2>
          {SETTINGS_HELP[current.id] ? <HelpTip topic={SETTINGS_HELP[current.id]} /> : null}
          {readOnly?.[current.id] ? (
            <span className="ml-auto rounded bg-black/5 px-2 py-0.5 text-xs text-muted">View only</span>
          ) : null}
        </div>
        <div className="p-5">
          {visible.has(current.id) ? (
            <fieldset disabled={Boolean(readOnly?.[current.id])} className="min-w-0 space-y-4">
              {panels[current.id]}
            </fieldset>
          ) : null}
        </div>
      </section>
    </div>
  );
}
