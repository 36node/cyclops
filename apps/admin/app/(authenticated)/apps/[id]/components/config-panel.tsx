"use client";

import type { AppDetail } from "@repo/services/deploy";
import { Button, toast } from "@repo/ui";
import { Textarea } from "@repo/ui/components/shadcn/textarea";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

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
import { AppSecretsCard } from "./app-secrets-card";

const SMALL = "h-[30px] rounded-lg px-2.5 text-[13px]";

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
      const result = await saveAppValuesAction({
        id: app.id,
        values,
        deploy,
        expectedUpdatedAt: app.valuesUpdatedAt,
      });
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
    <div className="space-y-5">
      <section className="rounded-[10px] border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-[15px]">Helm values</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              覆盖 chart 默认值的 YAML，没写的项用 chart
              的默认值。保存后重新部署才生效。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button className={SMALL} onClick={openEditor} variant="outline">
              全屏编辑，对照默认值
            </Button>
            <Button
              className={SMALL}
              disabled={pending || !dirty || problem !== null}
              onClick={() => save(text, false)}
              variant="outline"
            >
              保存
            </Button>
            <Button
              className={SMALL}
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
          className="field-sizing-fixed mt-3.5 min-h-[304px] resize-y rounded-lg bg-neutral-50 px-3.5 py-3 font-mono text-[13px] leading-5 shadow-none md:text-[13px] dark:bg-neutral-900"
          onChange={(event) => setText(event.target.value)}
          rows={14}
          spellCheck={false}
          value={text}
        />
        <p
          className={
            problem
              ? "mt-2 text-destructive text-xs"
              : "mt-2 text-muted-foreground text-xs"
          }
        >
          {problem
            ? `YAML 有问题：${problem}`
            : `最后修改：${app.valuesUpdatedBy ?? "—"}，${formatTime(app.valuesUpdatedAt)}。保存时会检查 YAML 格式；密码一类的值不要写在这里，放到下面的 Secrets。`}
        </p>
      </section>

      <AppSecretsCard app={app} />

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
