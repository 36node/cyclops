import { getApplicationServiceLogs } from "@/features/application";
import { requireSession } from "@/lib/require-session";

type Params = { params: Promise<{ appId: string; serviceName: string }> };

export const dynamic = "force-dynamic";

const NS_PER_MS = 1_000_000n;

const DISPLAY_TIMEZONE = "Asia/Shanghai";

const DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  fractionalSecondDigits: 3,
  hour: "2-digit",
  hour12: false,
  minute: "2-digit",
  month: "2-digit",
  second: "2-digit",
  timeZone: DISPLAY_TIMEZONE,
  year: "numeric",
});

function formatEntryDate(tsNs: string): string {
  const ms = Number(BigInt(tsNs) / NS_PER_MS);
  if (!Number.isFinite(ms)) {
    return "";
  }
  const parts = DATE_FORMATTER.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}.${get("fractionalSecond")}`;
}

export async function GET(_request: Request, { params }: Params) {
  const gate = await requireSession();
  if (!gate.ok) {
    return gate.response;
  }

  const { appId, serviceName } = await params;
  const result = await getApplicationServiceLogs({
    appId,
    limit: 10_000,
    serviceName,
  });

  if (!result) {
    return Response.json({ error: "Service not found" }, { status: 404 });
  }

  const text = result.entries
    .map((entry) => `${formatEntryDate(entry.tsNs)} ${entry.line}`)
    .join("\n");

  return new Response(text, {
    headers: {
      "Content-Disposition": `attachment; filename="${serviceName}.log"`,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
