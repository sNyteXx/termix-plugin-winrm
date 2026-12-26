import { useEffect, useState } from "react";
import {
  usePermission,
  useTranslation,
  type TermixApp,
} from "@termix-ssh/plugin-sdk/frontend";
import { LoadingState } from "@termix-ssh/plugin-sdk/ui";
import { winrmEnabled } from "./host-form";

const query = String.raw`
$ErrorActionPreference = 'Stop'
function ServiceState($name) {
  $service = Get-Service -Name $name -ErrorAction SilentlyContinue
  if ($service) { $service.Status.ToString() }
}
$counter = Get-CimInstance -ClassName Win32_PerfFormattedData_LocalSessionManager_TerminalServices -ErrorAction SilentlyContinue
$file = Get-Item "$env:ProgramFiles\FSLogix\Apps\frxsvc.exe" -ErrorAction SilentlyContinue
[pscustomobject]@{
  agent = ServiceState 'RAS RD Session Host Agent'
  watchdog = ServiceState 'RAS Service Watchdog'
  active = $counter.ActiveSessions
  inactive = $counter.InactiveSessions
  fslogix = $file.VersionInfo.FileVersion
} | ConvertTo-Json -Compress
`;

interface Metrics {
  agent: string | null;
  watchdog: string | null;
  active: number | null;
  inactive: number | null;
  fslogix: string | null;
}
interface Row {
  id: string;
  host: string;
  metrics?: Metrics;
  failed?: boolean;
}

export function SessionHosts({
  app,
  isVisible,
}: {
  app: TermixApp;
  isVisible: boolean;
}) {
  const { t } = useTranslation();
  const allowed = usePermission("run");
  const [generation, refresh] = useState(isVisible ? 1 : 0);
  const [rows, setRows] = useState<Row[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (isVisible && !generation) refresh(1);
  }, [isVisible, generation]);
  useEffect(() => {
    if (!allowed || !generation) return;
    let cancelled = false;
    async function read() {
      setState("loading");
      setRows([]);
      try {
        const hosts = (await app.listHosts()).filter(
          (host) =>
            host.tags?.includes("role:rdsh") &&
            !host.tags.includes("lifecycle:retired") &&
            winrmEnabled(host),
        );
        const result: Row[] = [];
        for (const host of hosts) {
          if (cancelled) return;
          try {
            const { data } = await app.api.post<{
              state: string;
              output: string;
              errors: string[];
            }>("/run", {
              hostId: Number(host.id),
              script: query,
              timeoutSec: 15,
            });
            if (data.state !== "completed" || data.errors.length)
              throw new Error();
            result.push({
              id: host.id,
              host: host.name,
              metrics: JSON.parse(data.output) as Metrics,
            });
          } catch {
            result.push({ id: host.id, host: host.name, failed: true });
          }
          if (!cancelled) setRows([...result]);
        }
        if (!cancelled) setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    }
    void read();
    return () => {
      cancelled = true;
    };
  }, [app, allowed, generation]);

  if (!allowed) return <p className="p-4">{t("overview.denied")}</p>;
  return (
    <section className="space-y-4 overflow-auto p-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">{t("overview.title")}</h2>
        <button
          type="button"
          className="rounded border px-3 py-1"
          disabled={state === "loading"}
          onClick={() => refresh((value) => value + 1)}
        >
          {t("overview.refresh")}
        </button>
      </div>
      {state === "error" && <p role="alert">{t("overview.error")}</p>}
      {state === "loading" && (
        <LoadingState compact label={t("overview.loading")} />
      )}
      {state === "ready" && rows.length === 0 && <p>{t("overview.empty")}</p>}
      {rows.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              {[
                "host",
                "agent",
                "watchdog",
                "active",
                "inactive",
                "fslogix",
              ].map((key) => (
                <th className="border-b p-2" key={key} scope="col">
                  {t(`overview.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th className="border-b p-2" scope="row">
                  {row.host}
                </th>
                {row.failed ? (
                  <td colSpan={5} className="border-b p-2">
                    {t("overview.failed")}
                  </td>
                ) : (
                  (
                    [
                      "agent",
                      "watchdog",
                      "active",
                      "inactive",
                      "fslogix",
                    ] as const
                  ).map((key) => (
                    <td className="border-b p-2" key={key}>
                      {row.metrics?.[key] ?? "—"}
                    </td>
                  ))
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
