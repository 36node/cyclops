"use client";

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
  SidebarMenuAction,
} from "@repo/ui";
import { PlusIcon } from "lucide-react";
import { createContext, type ReactNode, use, useId, useState } from "react";

import { FIELD, SIDEBAR_ACTION } from "@/components/design/styles";
import { createEnvironmentAction } from "@/features/deploy/action";
import { credentialSecret, type Secret, SecretDialog } from "./secret-dialog";
import { BTN } from "./styles";
import { useRun } from "./use-run";

const CredentialContext = createContext<((secret: Secret) => void) | null>(
  null
);

/** 首次登记后 /clusters 会跳到详情，凭证放在布局层以免随空页面卸载。 */
export function ClusterCredentialProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [secret, setSecret] = useState<Secret | null>(null);
  return (
    <CredentialContext value={setSecret}>
      {children}
      <SecretDialog onClose={() => setSecret(null)} secret={secret} />
    </CredentialContext>
  );
}

/** 「登记集群」按钮：填集群 id，登记后把 agent 凭证显示一次 */
export function RegisterClusterButton({
  sidebar = false,
}: {
  sidebar?: boolean;
}) {
  const fieldId = useId();
  const { pending, run } = useRun();
  const [open, setOpen] = useState(false);
  const [envId, setEnvId] = useState("");
  const showSecret = use(CredentialContext);
  if (!showSecret) {
    throw new Error(
      "RegisterClusterButton 需要放在 ClusterCredentialProvider 内"
    );
  }

  const submit = () =>
    run(
      () => createEnvironmentAction({ id: envId }),
      (credential) => {
        setOpen(false);
        setEnvId("");
        showSecret(credentialSecret(credential));
      }
    );

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        {sidebar ? (
          <SidebarMenuAction
            aria-label="登记集群"
            className={SIDEBAR_ACTION}
            title="登记集群"
          >
            <PlusIcon aria-hidden="true" />
          </SidebarMenuAction>
        ) : (
          <Button className={BTN}>登记集群</Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>登记集群</DialogTitle>
          <DialogDescription>
            一个集群一个 agent。登记后会生成 agent 的凭证。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor={fieldId}>集群 id</Label>
          <Input
            className={FIELD}
            id={fieldId}
            onChange={(event) => setEnvId(event.target.value.trim())}
            placeholder="如 k8s-prod、dengbao-01"
            value={envId}
          />
        </div>
        <DialogFooter>
          <Button
            className={BTN}
            data-dialog-primary=""
            disabled={pending || envId === ""}
            onClick={submit}
          >
            登记
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
