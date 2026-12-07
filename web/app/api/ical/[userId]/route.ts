import { addMonths, subMonths } from "date-fns";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { icalTokenMatches } from "@/lib/ical-token";
import { takeRateLimit } from "@/lib/rate-limit";
import { clientIpFrom } from "@/lib/client-ip";

function escapeText(value: string) {
  return value.replace(/[\\,;]/g, "\\$&").replace(/\n/g, "\\n");
}

function formatIcsDate(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  const { userId } = await context.params;
  const token = new URL(request.url).searchParams.get("token");
  if (!token) {
    return NextResponse.json({ error: "Missing token" }, { status: 401 });
  }

  if (!(await takeRateLimit(`ical:${clientIpFrom(request.headers)}`, 120, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return NextResponse.json({ error: "Invalid feed" }, { status: 401 });
  }
  // Only a hash of the token is stored (see lib/ical-token.ts).
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, icalToken: true, confirmedAndActive: true },
  });
  if (!user || !user.confirmedAndActive || !icalTokenMatches(token, user.icalToken)) {
    return NextResponse.json({ error: "Invalid feed" }, { status: 401 });
  }

  const now = new Date();
  const shifts = await prisma.shift.findMany({
    where: {
      userId,
      published: true,
      start: { gte: subMonths(now, 1), lt: addMonths(now, 3) },
    },
    include: { team: true, job: true },
    orderBy: { start: "asc" },
  });

  const events = shifts
    .map((shift) => {
      const summary = shift.job?.name
        ? `${shift.job.name} @ ${shift.team.name}`
        : `Shift @ ${shift.team.name}`;
      return [
        "BEGIN:VEVENT",
        `UID:${shift.id}@schedmaker`,
        `DTSTAMP:${formatIcsDate(now)}`,
        `DTSTART:${formatIcsDate(shift.start)}`,
        `DTEND:${formatIcsDate(shift.stop)}`,
        `SUMMARY:${escapeText(summary)}`,
        "END:VEVENT",
      ].join("\r\n");
    })
    .join("\r\n");

  const body = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Schedmaker//EN",
    "CALSCALE:GREGORIAN",
    events,
    "END:VCALENDAR",
  ].join("\r\n");

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${userId}.ics"`,
    },
  });
}
