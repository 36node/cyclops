"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, toast } from "@repo/ui";
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import { Maximize2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { SecretsPanel } from "@/app/(authenticated)/deploy/apps/[appId]/[environmentId]/[profile]/components/secrets-panel";
import {
  type ChartDefaults,
  checkValuesYaml,
  formatTime,
  ValuesEditor,
} from "@/features/apps";
import {
  chartDefaultsAction,
  saveAppValuesAction,
} from "@/features/apps/action";

const APP_PROFILE = "default";

export function ConfigPanel({ app }: { app: AppDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [text, setText] = useState(app.values);
  const [editing, setEditing] = useState(false);
  const [defaults, setDefaults] = useState<ChartDefaults>({ state: "loading" });

  // 别人改了（或者回滚了）并且自己没有未保存的改动时，跟着更新
  const [saved, setSaved] = useState(app.values);
  useEffect(() => {
    if (app.values !== saved) {
      setSaved(app.values);
      setText((current) => (current === saved ? app.values : current));
    }
  }, [app.values, saved]);

  const problem = checkValuesYaml(text);
  const dirty = text !== app.values;
  const canDeploy = app.chartVersion !== null;

  const save = (values: string, deploy: boolean) =>
    startTransition(async () => {
      const result = await saveAppValuesAction({ id: app.id, values, deploy });
      if (result.success) {
        setText(values);
        setEditing(false);
        toast.success(deploy ? "已保存，已下发部署" : "已保存，下次部署生效");
        router.refresh();
      } else {
        toast.error(result.error.message);
      }
    });

  const openEditor = () => {
    setEditing(true);
    setDefaults({ state: "loading" });
    startTransition(async () => {
      const result = await chartDefaultsAction({
        environmentId: app.environmentId,
        namespace: app.namespace,
        chartRef: app.chartRef,
        ...(app.chartVersion && { chartVersion: app.chartVersion }),
      });
      setDefaults(
        result.success
          ? { state: "ready", text: result.data }
          : { state: "error", message: result.error.message }
      );
    });
  };

  return (
    <div className="space-y-6">
      <section className="rounded-lg border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold">Helm values</h2>
            <p className="mt-1 text-muted-foreground text-sm">
              覆盖 chart 默认值的 YAML，没写的项用 chart
              的默认值。保存后重新部署才生效。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={openEditor} variant="outline">
              <Maximize2Icon />
              全屏编辑，对照默认值
            </Button>
            <Button
              disabled={pending || !dirty || problem !== null}
              onClick={() => save(text, false)}
              variant="outline"
            >
              保存
            </Button>
            <Button
              disabled={pending || problem !== null || !canDeploy}
              onClick={() => save(text, true)}
              title={
                canDeploy ? undefined : "还没部署过，先到「版本」里选一个版本"
              }
            >
              保存并部署
            </Button>
          </div>
        </div>
        <Textarea
          aria-label="Helm values"
          className="mt-4 min-h-72 font-mono text-xs leading-5"
          onChange={(event) => setText(event.target.value)}
          spellCheck={false}
          value={text}
        />
        <p
          className={
            problem
              ? "mt-2 text-destructive text-sm"
              : "mt-2 text-muted-foreground text-sm"
          }
        >
          {problem
            ? `YAML 有问题：${problem}`
            : `最后修改：${app.valuesUpdatedBy ?? "—"}，${formatTime(app.valuesUpdatedAt)}。密码一类的值不要写在这里，放到下面的 Secrets。`}
        </p>
      </section>

      <section className="rounded-lg border p-5">
        <h2 className="font-semibold">Secrets</h2>
        <p className="mt-1 mb-4 text-muted-foreground text-sm">
          值用集群公钥加密后直接写进集群，这里不保存也看不到值。只给这个应用用，全部存在
          Secret{" "}
          <span className="font-mono text-foreground">
            {app.release}-cyclops-secrets
          </span>{" "}
          里；部署时 cyclops 把这个名字填进 values 的{" "}
          <span className="font-mono">cyclops.secretName</span>，chart
          按它引用。改了以后要重新部署才生效。
        </p>
        <SecretsPanel
          target={{
            appId: app.key,
            environmentId: app.environmentId,
            profile: APP_PROFILE,
          }}
        />
      </section>

      <ValuesEditor
        actions={(value, valid) => (
          <>
            <Button
              disabled={pending || !valid}
              onClick={() => save(value, false)}
              variant="outline"
            >
              保存
            </Button>
            <Button
              disabled={pending || !valid || !canDeploy}
              onClick={() => save(value, true)}
            >
              保存并部署
            </Button>
          </>
        )}
        defaults={defaults}
        initial={text}
        onCancel={() => setEditing(false)}
        open={editing}
        subtitle={`${app.name} · ${app.chartName} ${app.chartVersion ?? "（未部署）"}`}
      />
    </div>
  );
}
