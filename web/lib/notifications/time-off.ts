import { prisma } from "@/lib/db";
import { parsePermissions, levelMeets } from "@/lib/roles";
import { pushToUsers } from "@/lib/push";
import { appBaseUrl } from "@/lib/app-url";
import { escapeHtml } from "./html";
import { sendEmail } from "./email";

// Email and push for time-off requests. Never throws.

/** Everyone whose role in the company can approve time off. */
export async function timeOffApprovers(companyId: string) {
  const rows = await prisma.directory.findMany({
    where: { companyId, deactivated: false, user: { confirmedAndActive: true } },
    select: { userId: true, role: { select: { permissions: true, systemKey: true } } },
  });
  return rows
    .filter((row) =>
      levelMeets(parsePermissions(row.role.permissions, row.role.systemKey).availability ?? "none", "edit"),
    )
    .map((row) => row.userId);
}

function dayLabel(value: Date) {
  return value.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

function rangeLabel(start: Date, end: Date) {
  return start.getTime() === end.getTime() ? dayLabel(start) : `${dayLabel(start)} – ${dayLabel(end)}`;
}

async function load(requestId: string) {
  return prisma.timeOffRequest.findUnique({
    where: { id: requestId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      company: { select: { id: true, name: true } },
    },
  });
}

export async function notifyTimeOffRequested(requestId: string) {
  try {
    const request = await load(requestId);
    if (!request) return;
    const approverIds = (await timeOffApprovers(request.companyId)).filter((id) => id !== request.userId);
    if (approverIds.length === 0) return;
    const who = request.user.name || request.user.email;
    const when = rangeLabel(request.startDate, request.endDate);
    const path = `/app/companies/${request.companyId}/availability#time-off`;
    await pushToUsers(approverIds, {
      title: "Time-off request",
      body: `${who} asked for ${when} off.`,
      url: path,
      tag: `time-off-${request.id}`,
    });
    const approvers = await prisma.user.findMany({
      where: { id: { in: approverIds } },
      select: { email: true },
    });
    const link = `${appBaseUrl()}${path}`;
    const note = request.note ? `<p>Note: ${escapeHtml(request.note)}</p>` : "";
    await Promise.all(
      approvers.map((approver) =>
        sendEmail({
          to: approver.email,
          subject: `${who} asked for time off`,
          html: `<p>${escapeHtml(who)} asked for ${escapeHtml(when)} off at ${escapeHtml(request.company.name)}.</p>${note}<p><a href="${escapeHtml(link)}">Approve or deny</a></p>`,
        }),
      ),
    );
  } catch (error) {
    console.error("[time-off] request notice failed", error);
  }
}

export async function notifyTimeOffDecided(requestId: string) {
  try {
    const request = await load(requestId);
    if (!request) return;
    const when = rangeLabel(request.startDate, request.endDate);
    const verb =
      request.status === "approved" ? "approved" : request.status === "denied" ? "denied" : "cancelled";
    const path = `/app/companies/${request.companyId}/availability#time-off`;
    const reason = request.decisionNote ? ` ${request.decisionNote}` : "";
    await pushToUsers([request.userId], {
      title: `Time off ${verb}`,
      body: `Your time off for ${when} was ${verb}.${reason}`,
      url: path,
      tag: `time-off-${request.id}`,
    });
    const link = `${appBaseUrl()}${path}`;
    await sendEmail({
      to: request.user.email,
      subject: `Your time off was ${verb}`,
      html: `<p>Your time off for ${escapeHtml(when)} at ${escapeHtml(request.company.name)} was ${verb}.${escapeHtml(reason)}</p><p><a href="${escapeHtml(link)}">See your requests</a></p>`,
    });
  } catch (error) {
    console.error("[time-off] decision notice failed", error);
  }
}
