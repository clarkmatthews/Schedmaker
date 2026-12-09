import { formatInTimeZone } from "date-fns-tz";

export type AuditRow = {
  id: string;
  createdAt: string;
  actor: string;
  target: string | null;
  action: string;
  summary: string;
};

const LABELS: Record<string, string> = {
  "role.assigned": "Changed a role",
  "role.created": "Created a role",
  "role.permissions_changed": "Changed role permissions",
  "role.deleted": "Deleted a role",
  "password.set_by_admin": "Set a temporary password",
  "password.reset_link_sent": "Sent a password reset link",
  "employee.deactivated": "Deactivated",
  "employee.reactivated": "Reactivated",
  "managed_stores.changed": "Changed managed stores",
  "settings.company_changed": "Changed company settings",
  "settings.scheduling_changed": "Changed scheduling rules",
  "settings.mms_changed": "Changed MMS settings",
  "agents.enabled": "Turned on AI agent connections",
  "agents.disabled": "Turned off AI agent connections",
  "agents.connected": "Connected an AI agent",
  "agents.connection_revoked": "Revoked an AI agent",
  "time_off.approved": "Approved time off",
  "time_off.denied": "Denied time off",
  "time_off.cancelled": "Cancelled approved time off",
};

export function AuditLog({ rows, timezone }: { rows: AuditRow[]; timezone: string }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted">Nothing recorded yet.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-sm text-muted">The 200 most recent changes.</p>
      <table className="w-full text-left text-sm">
        <thead className="text-xs uppercase text-muted">
          <tr>
            <th className="py-2 pr-3">When</th>
            <th className="py-2 pr-3">Who</th>
            <th className="py-2 pr-3">What</th>
            <th className="py-2">Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border align-top">
              <td className="whitespace-nowrap py-2 pr-3">
                {formatInTimeZone(new Date(row.createdAt), timezone, "MMM d, yyyy h:mm a")}
              </td>
              <td className="py-2 pr-3">{row.actor}</td>
              <td className="py-2 pr-3">
                {LABELS[row.action] ?? row.action}
                {row.target ? <span className="text-muted"> · {row.target}</span> : null}
              </td>
              <td className="py-2 text-muted">{row.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
