"use client";

import { useState } from "react";
import { saveShiftShapesAction, saveStaffingAction } from "@/lib/actions/staffing";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select } from "@/components/ui/input";
import { TimeSelect } from "@/components/scheduling/time-select";
import { hoursForDateKey, visibleRange, type HoursTemplateView } from "@/lib/scheduling/hours";
import { SLOTS_PER_DAY, formatSlot } from "@/lib/scheduling/time-grid";
import type { ShiftLengthRules } from "@/lib/scheduling/generator-rules";
import { WEEKDAYS, type Weekday } from "@/lib/utils";

type StaffJob = { id: string; name: string; color: string };
type StaffTeam = { id: string; name: string; jobs: StaffJob[] };
type Requirement = { jobId: string; weekday: string; hour: number; count: number };
export type ShiftShapeView = {
  name: string;
  startSlot: number;
  endSlot: number;
  jobIds: string[];
  weekdays: string[];
};

/** counts[weekday][jobId][hour] */
type Counts = Record<string, Record<string, Record<number, number>>>;

const WEEK_ORDER: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

function shortDay(weekday: string) {
  return weekday.slice(0, 1).toUpperCase() + weekday.slice(1, 3);
}

function hourLabel(hour: number) {
  const period = hour >= 12 ? "p" : "a";
  return `${hour % 12 || 12}${period}`;
}

/** A date key on the given weekday, for reading the hours template. */
function keyForWeekday(weekday: Weekday) {
  // 2026-01-04 is a Sunday.
  const day = 4 + WEEKDAYS.indexOf(weekday);
  return `2026-01-${String(day).padStart(2, "0")}`;
}

function hoursForWeekday(template: HoursTemplateView | null, weekday: Weekday) {
  const day = hoursForDateKey(template, keyForWeekday(weekday));
  if (day?.closed) return { closed: true, hours: [] as number[] };
  const range = visibleRange(day);
  const first = Math.floor(range.startSlot / 4);
  const last = Math.min(Math.ceil(range.endSlot / 4), 24);
  return {
    closed: false,
    hours: Array.from({ length: Math.max(last - first, 0) }, (_, i) => first + i),
  };
}

function buildCounts(requirements: Requirement[]): Counts {
  const counts: Counts = {};
  for (const row of requirements) {
    const byJob = (counts[row.weekday] ??= {});
    const byHour = (byJob[row.jobId] ??= {});
    byHour[row.hour] = row.count;
  }
  return counts;
}

const lastSaved = new Map<string, { counts: Counts; shapes: ShiftShapeView[]; lengths: ShiftLengthRules }>();

export function StaffingSettings({
  companyId,
  teams,
  requirements,
  hoursTemplate,
  shapes,
  shiftLengthRules,
}: {
  companyId: string;
  teams: StaffTeam[];
  requirements: Requirement[];
  hoursTemplate: HoursTemplateView | null;
  shapes: ShiftShapeView[];
  shiftLengthRules: ShiftLengthRules;
}) {
  const saved = lastSaved.get(companyId);
  return (
    <div className="space-y-10">
      <StaffingNeeds
        companyId={companyId}
        teams={teams}
        initialCounts={saved?.counts ?? buildCounts(requirements)}
        hoursTemplate={hoursTemplate}
        onSaved={(counts) =>
          lastSaved.set(companyId, {
            counts,
            shapes: lastSaved.get(companyId)?.shapes ?? shapes,
            lengths: lastSaved.get(companyId)?.lengths ?? shiftLengthRules,
          })
        }
      />
      <ShiftShapes
        companyId={companyId}
        teams={teams}
        initialShapes={saved?.shapes ?? shapes}
        initialLengths={saved?.lengths ?? shiftLengthRules}
        onSaved={(nextShapes, lengths) =>
          lastSaved.set(companyId, {
            counts: lastSaved.get(companyId)?.counts ?? buildCounts(requirements),
            shapes: nextShapes,
            lengths,
          })
        }
      />
    </div>
  );
}

function StaffingNeeds({
  companyId,
  teams,
  initialCounts,
  hoursTemplate,
  onSaved,
}: {
  companyId: string;
  teams: StaffTeam[];
  initialCounts: Counts;
  hoursTemplate: HoursTemplateView | null;
  onSaved: (counts: Counts) => void;
}) {
  const [teamId, setTeamId] = useState(teams[0]?.id ?? "");
  const [weekday, setWeekday] = useState<Weekday>("monday");
  const [counts, setCounts] = useState<Counts>(initialCounts);
  const [alsoDays, setAlsoDays] = useState<Weekday[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const team = teams.find((item) => item.id === teamId) ?? teams[0];
  const { closed, hours } = hoursForWeekday(hoursTemplate, weekday);
  const dayCounts = counts[weekday] ?? {};

  const totals = hours.map((hour) =>
    (team?.jobs ?? []).reduce((sum, job) => sum + (dayCounts[job.id]?.[hour] ?? 0), 0),
  );

  if (!team) {
    return (
      <section className="space-y-2">
        <h3 className="font-semibold text-ink">Staffing needs</h3>
        <p className="text-sm text-muted">Add a team with jobs under Teams first.</p>
      </section>
    );
  }

  function setCell(jobId: string, hour: number, value: string) {
    const count = value === "" ? 0 : Math.max(0, Math.min(99, Math.floor(Number(value) || 0)));
    setCounts((current) => {
      const day = { ...(current[weekday] ?? {}) };
      day[jobId] = { ...(day[jobId] ?? {}), [hour]: count };
      return { ...current, [weekday]: day };
    });
    setMessage(null);
  }

  async function save() {
    if (!team) return;
    setPending(true);
    const targets = [weekday, ...alsoDays.filter((day) => day !== weekday)];
    const grid: Record<string, Record<number, number>> = {};
    for (const job of team.jobs) {
      grid[job.id] = {};
      for (const hour of hours) grid[job.id]![hour] = dayCounts[job.id]?.[hour] ?? 0;
    }
    const formData = new FormData();
    formData.set("weekdays", JSON.stringify(targets));
    formData.set("grid", JSON.stringify(grid));
    const result = await saveStaffingAction(companyId, team.id, formData);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    const next = { ...counts };
    for (const day of targets) {
      const copy: Record<string, Record<number, number>> = { ...(next[day] ?? {}) };
      for (const job of team.jobs) copy[job.id] = { ...grid[job.id] };
      next[day] = copy;
    }
    setCounts(next);
    onSaved(next);
    setAlsoDays([]);
    setError(null);
    setMessage(
      targets.length > 1
        ? `Saved for ${targets.map(shortDay).join(", ")}.`
        : `Saved for ${shortDay(weekday)}.`,
    );
  }

  return (
    <section className="space-y-4">
      <div>
        <h3 className="font-semibold text-ink">Staffing needs</h3>
        <p className="text-sm text-muted">
          How many people each job needs during each hour, in company time. Hours follow the
          assigned hours template. Leave a cell empty for none.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {teams.length > 1 ? (
          <div className="w-56">
            <Label htmlFor="staffingTeam">Team</Label>
            <Select
              id="staffingTeam"
              value={team.id}
              onChange={(event) => {
                setTeamId(event.target.value);
                setMessage(null);
              }}
            >
              {teams.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Weekday">
          {WEEK_ORDER.map((day) => (
            <button
              key={day}
              type="button"
              role="tab"
              aria-selected={day === weekday}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                day === weekday ? "bg-teal text-white" : "bg-black/5 text-ink"
              }`}
              onClick={() => {
                setWeekday(day);
                setMessage(null);
              }}
            >
              {shortDay(day)}
            </button>
          ))}
        </div>
      </div>

      {closed ? (
        <p className="text-sm text-muted">The location is closed on {shortDay(weekday)}.</p>
      ) : !team.jobs.length ? (
        <p className="text-sm text-muted">This team has no jobs yet. Add them under Teams.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="text-sm">
            <thead>
              <tr className="bg-black/5">
                <th className="sticky left-0 bg-neutral-100 px-3 py-2 text-left font-semibold">Job</th>
                {hours.map((hour) => (
                  <th key={hour} className="px-1 py-2 text-center text-xs font-semibold text-muted">
                    {hourLabel(hour)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {team.jobs.map((job) => (
                <tr key={job.id} className="border-t border-border">
                  <th
                    scope="row"
                    className="sticky left-0 bg-white px-3 py-1 text-left font-medium whitespace-nowrap"
                  >
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                      style={{ backgroundColor: `#${job.color}` }}
                    />
                    {job.name}
                  </th>
                  {hours.map((hour) => {
                    const value = dayCounts[job.id]?.[hour] ?? 0;
                    return (
                      <td key={hour} className="px-0.5 py-1">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          inputMode="numeric"
                          aria-label={`${job.name} at ${hourLabel(hour)}`}
                          className="w-11 rounded border border-border px-1 py-1 text-center outline-none focus:border-teal"
                          value={value === 0 ? "" : value}
                          onChange={(event) => setCell(job.id, hour, event.target.value)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr className="border-t border-border bg-black/5">
                <th scope="row" className="sticky left-0 bg-neutral-100 px-3 py-1 text-left text-xs font-semibold">
                  Total
                </th>
                {totals.map((total, index) => (
                  <td key={hours[index]} className="px-1 py-1 text-center text-xs font-semibold">
                    {total || ""}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {!closed && team.jobs.length ? (
        <div className="space-y-2">
          <p className="text-sm">Also save this grid to:</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {WEEK_ORDER.filter((day) => day !== weekday).map((day) => (
              <label key={day} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={alsoDays.includes(day)}
                  onChange={(event) =>
                    setAlsoDays((current) =>
                      event.target.checked
                        ? [...current, day]
                        : current.filter((item) => item !== day),
                    )
                  }
                />
                {shortDay(day)}
              </label>
            ))}
          </div>
          <FieldError message={error} />
          {message ? <p className="text-sm text-teal">{message}</p> : null}
          <Button type="button" disabled={pending} onClick={save}>
            {pending ? "Saving…" : "Save staffing"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function shapeHours(shape: { startSlot: number; endSlot: number }) {
  return (shape.endSlot - shape.startSlot) / 4;
}

function ShiftShapes({
  companyId,
  teams,
  initialShapes,
  initialLengths,
  onSaved,
}: {
  companyId: string;
  teams: StaffTeam[];
  initialShapes: ShiftShapeView[];
  initialLengths: ShiftLengthRules;
  onSaved: (shapes: ShiftShapeView[], lengths: ShiftLengthRules) => void;
}) {
  const [shapes, setShapes] = useState<ShiftShapeView[]>(initialShapes);
  const [minHours, setMinHours] = useState(String(initialLengths.minHours));
  const [maxHours, setMaxHours] = useState(String(initialLengths.maxHours));
  const [preferredMaxHours, setPreferredMaxHours] = useState(
    initialLengths.preferredMaxHours == null ? "" : String(initialLengths.preferredMaxHours),
  );
  const [weeklyTargetHours, setWeeklyTargetHours] = useState(
    initialLengths.weeklyTargetHours == null ? "" : String(initialLengths.weeklyTargetHours),
  );
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const jobs = teams.flatMap((team) =>
    team.jobs.map((job) => ({ ...job, label: teams.length > 1 ? `${job.name} (${team.name})` : job.name })),
  );

  function update(index: number, patch: Partial<ShiftShapeView>) {
    setShapes((current) => current.map((shape, i) => (i === index ? { ...shape, ...patch } : shape)));
    setMessage(null);
  }

  function addShape() {
    const presets = [
      { name: "Open", startSlot: 6 * 4, endSlot: 14 * 4 },
      { name: "Mid", startSlot: 11 * 4, endSlot: 19 * 4 },
      { name: "Close", startSlot: 16 * 4, endSlot: 24 * 4 },
    ];
    const used = new Set(shapes.map((shape) => shape.name));
    const preset = presets.find((item) => !used.has(item.name)) ?? {
      name: `Shift ${shapes.length + 1}`,
      startSlot: 9 * 4,
      endSlot: 17 * 4,
    };
    setShapes((current) => [...current, { ...preset, jobIds: [], weekdays: [] }]);
    setMessage(null);
  }

  async function save() {
    setPending(true);
    const lengths = {
      minHours: Number(minHours),
      maxHours: Number(maxHours),
      preferredMaxHours: preferredMaxHours.trim() ? Number(preferredMaxHours) : null,
      weeklyTargetHours: weeklyTargetHours.trim() ? Number(weeklyTargetHours) : null,
    };
    if (!(lengths.minHours > 0) || !(lengths.maxHours >= lengths.minHours) || lengths.maxHours > 23) {
      setPending(false);
      setError("Shift lengths need a minimum above 0 and a maximum between that and 23 hours.");
      return;
    }
    const formData = new FormData();
    formData.set("shapes", JSON.stringify(shapes));
    formData.set("shiftLengthRules", JSON.stringify(lengths));
    const result = await saveShiftShapesAction(companyId, formData);
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    onSaved(shapes, lengths);
    setError(null);
    setMessage("Shift shapes saved.");
  }

  return (
    <section className="space-y-4">
      <div>
        <h3 className="font-semibold text-ink">Shift shapes and lengths</h3>
        <p className="text-sm text-muted">
          The usual shifts you run, such as Open, Mid and Close. The generator prefers these, and
          never makes a shift shorter or longer than the limits below.
        </p>
      </div>
      <div className="grid max-w-md grid-cols-2 gap-3">
        <div>
          <Label htmlFor="shiftMinHours">Shortest shift (hours)</Label>
          <Input
            id="shiftMinHours"
            type="number"
            min={0.25}
            max={23}
            step={0.25}
            value={minHours}
            onChange={(event) => {
              setMinHours(event.target.value);
              setMessage(null);
            }}
          />
        </div>
        <div>
          <Label htmlFor="shiftMaxHours">Longest shift (hours)</Label>
          <Input
            id="shiftMaxHours"
            type="number"
            min={0.25}
            max={23}
            step={0.25}
            value={maxHours}
            onChange={(event) => {
              setMaxHours(event.target.value);
              setMessage(null);
            }}
          />
        </div>
      </div>

      <div className="max-w-xl space-y-2">
        <div>
          <p className="text-sm font-medium text-ink">Soft goals</p>
          <p className="text-sm text-muted">
            The generator aims for these but goes past them when a staffing need would otherwise
            go uncovered. The run result lists every time it did. Leave a box empty to turn that
            goal off.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="shiftPreferredMaxHours">Preferred longest shift (hours)</Label>
            <Input
              id="shiftPreferredMaxHours"
              type="number"
              min={0.25}
              max={23}
              step={0.25}
              placeholder="Off"
              value={preferredMaxHours}
              onChange={(event) => {
                setPreferredMaxHours(event.target.value);
                setMessage(null);
              }}
            />
          </div>
          <div>
            <Label htmlFor="shiftWeeklyTargetHours">Weekly hours target</Label>
            <Input
              id="shiftWeeklyTargetHours"
              type="number"
              min={1}
              max={80}
              step={0.5}
              placeholder="Off"
              value={weeklyTargetHours}
              onChange={(event) => {
                setWeeklyTargetHours(event.target.value);
                setMessage(null);
              }}
            />
          </div>
        </div>
        <p className="text-xs text-muted">
          The weekly target applies to people without their own preferred weekly hours on the
          Employees page. Each person&apos;s maximum weekly hours stays a hard limit.
        </p>
      </div>

      <div className="space-y-3">
        {shapes.map((shape, index) => {
          const endInDay = shape.endSlot % SLOTS_PER_DAY;
          const overnight = shape.endSlot > SLOTS_PER_DAY;
          return (
            <div key={index} className="space-y-3 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-36">
                  <Label htmlFor={`shapeName${index}`}>Name</Label>
                  <Input
                    id={`shapeName${index}`}
                    value={shape.name}
                    maxLength={40}
                    onChange={(event) => update(index, { name: event.target.value })}
                  />
                </div>
                <div className="w-32">
                  <Label htmlFor={`shapeStart${index}`}>Start</Label>
                  <TimeSelect
                    id={`shapeStart${index}`}
                    value={shape.startSlot}
                    onChange={(startSlot) => {
                      const end = shape.endSlot % SLOTS_PER_DAY || SLOTS_PER_DAY;
                      update(index, {
                        startSlot,
                        endSlot: end > startSlot ? end : end + SLOTS_PER_DAY,
                      });
                    }}
                  />
                </div>
                <div className="w-32">
                  <Label htmlFor={`shapeEnd${index}`}>End</Label>
                  <TimeSelect
                    id={`shapeEnd${index}`}
                    value={shape.endSlot === SLOTS_PER_DAY ? SLOTS_PER_DAY : endInDay}
                    includeEnd
                    onChange={(end) =>
                      update(index, {
                        endSlot: end > shape.startSlot ? end : end + SLOTS_PER_DAY,
                      })
                    }
                  />
                </div>
                <p className="pb-2 text-sm text-muted">
                  {shapeHours(shape)}h{overnight ? ", ends the next day" : ""}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => {
                    setShapes((current) => current.filter((_, i) => i !== index));
                    setMessage(null);
                  }}
                >
                  Remove
                </Button>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className="text-muted">Days:</span>
                {WEEK_ORDER.map((day) => (
                  <label key={day} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={shape.weekdays.includes(day)}
                      onChange={(event) =>
                        update(index, {
                          weekdays: event.target.checked
                            ? [...shape.weekdays, day]
                            : shape.weekdays.filter((item) => item !== day),
                        })
                      }
                    />
                    {shortDay(day)}
                  </label>
                ))}
                {!shape.weekdays.length ? <span className="text-muted">(every day)</span> : null}
              </div>
              {jobs.length ? (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="text-muted">Jobs:</span>
                  {jobs.map((job) => (
                    <label key={job.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={shape.jobIds.includes(job.id)}
                        onChange={(event) =>
                          update(index, {
                            jobIds: event.target.checked
                              ? [...shape.jobIds, job.id]
                              : shape.jobIds.filter((item) => item !== job.id),
                          })
                        }
                      />
                      {job.label}
                    </label>
                  ))}
                  {!shape.jobIds.length ? <span className="text-muted">(any job)</span> : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {!shapes.length ? (
          <p className="text-sm text-muted">No shift shapes yet.</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={addShape}>
          Add shift shape
        </Button>
        <Button type="button" disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save shift shapes"}
        </Button>
      </div>
      <FieldError message={error} />
      {message ? <p className="text-sm text-teal">{message}</p> : null}
      <p className="text-xs text-muted">
        Times are in company time. For example, {formatSlot(16 * 4)} to {formatSlot(0)} is a close
        that ends at midnight.
      </p>
    </section>
  );
}
