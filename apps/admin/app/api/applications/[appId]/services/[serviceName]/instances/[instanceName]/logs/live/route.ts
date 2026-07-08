import { streamApplicationInstanceLogs } from "@/features/application";
import { streamLogEntriesAsSse } from "@/features/application/logs/sse";
import { requireSession } from "@/lib/require-session";

type Params = {
  params: Promise<{
    appId: string;
    serviceName: string;
    instanceName: string;
  }>;
};

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: Params) {
  const gate = await requireSession();
  if (!gate.ok) {
    return gate.response;
  }

  const { appId, instanceName, serviceName } = await params;
  const url = new URL(request.url);
  const startNs = url.searchParams.get("sinceNs") ?? undefined;

  return streamLogEntriesAsSse({
    request,
    open: (signal) =>
      streamApplicationInstanceLogs({
        appId,
        instanceName,
        serviceName,
        signal,
        startNs,
      }),
  });
}
