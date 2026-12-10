"use server";

import {
  type AppLogsCursor,
  type AppLogsRange,
  type AppMetricsRange,
  getAppLogs,
  getAppMetrics,
  listAppAlerts,
  listAppLogPods,
} from "@repo/services/cyclops";
import {
  allowAppRepository,
  createApp,
  createNamespace,
  createNamespacePattern,
  deleteApp,
  deleteNamespace,
  deleteNamespacePattern,
  deployApp,
  dismissBlockedDeploy,
  enableNamespaceRegistry,
  ensureDeployListener,
  getApp,
  getChartDefaults,
  listChartVersions,
  newAppId,
  rollbackApp,
  setNamespaceAccount,
  setPatternAccount,
  transferNamespaceOwner,
  unbindAppRepository,
  uninstallApp,
  updateAppChart,
  updateAppValues,
} from "@repo/services/deploy";
import { revalidatePath } from "next/cache";

import { createAction } from "@/lib/action";
import { requireViewer } from "@/lib/viewer";

const appPath = (id: string) => `/apps/${id}`;

function refresh(id?: string) {
  revalidatePath("/apps");
  if (id) {
    revalidatePath(appPath(id));
  }
}

/** 创建页打开时先要一个 id：Secret 的名字里带着它 */
export const newAppIdAction = createAction(async () => {
  await requireViewer();
  return newAppId();
});

export type CreateAppInput = {
  id: string;
  name: string;
  chartRef: string;
  environmentId: string;
  namespace: string;
  values: string;
};

/** 只创建记录；Secret 和首次部署由页面接着调用 */
export const createAppAction = createAction(async (input: CreateAppInput) => {
  const viewer = await requireViewer();
  const app = await createApp(viewer, input);
  refresh();
  return app;
});

export const deployAppAction = createAction(
  async (input: { id: string; chartVersion?: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    const operation = await deployApp(viewer, input.id, input.chartVersion);
    refresh(input.id);
    return operation;
  }
);

export const rollbackAppAction = createAction(
  async (input: { id: string; operationId: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    const operation = await rollbackApp(viewer, input.id, input.operationId);
    refresh(input.id);
    return operation;
  }
);

export const uninstallAppAction = createAction(async (id: string) => {
  const viewer = await requireViewer();
  await ensureDeployListener();
  const operation = await uninstallApp(viewer, id);
  refresh(id);
  return operation;
});

export const deleteAppAction = createAction(
  async (id: string, confirmation: string) => {
    const viewer = await requireViewer();
    const app = await getApp(viewer, id);
    if (confirmation !== app.name) {
      throw new Error("请输入完整应用名确认删除");
    }
    await ensureDeployListener();
    const deleted = await deleteApp(viewer, id);
    refresh(id);
    return { deleted };
  }
);

/** 保存 values；deploy 为 true 时接着用当前版本部署 */
export const saveAppValuesAction = createAction(
  async (input: {
    id: string;
    values: string;
    deploy?: boolean;
    /** 打开编辑器时的 valuesUpdatedAt：期间被 CI 或别人改过就拒绝保存 */
    expectedUpdatedAt?: string | null;
  }) => {
    const viewer = await requireViewer();
    await updateAppValues(
      viewer,
      input.id,
      input.values,
      input.expectedUpdatedAt
    );
    if (input.deploy) {
      await ensureDeployListener();
      await deployApp(viewer, input.id);
    }
    refresh(input.id);
  }
);

export const updateAppChartAction = createAction(
  async (input: { id: string; chartRef: string }) => {
    await updateAppChart(await requireViewer(), input.id, input.chartRef);
    refresh(input.id);
  }
);

export const chartVersionsAction = createAction(
  async (input: {
    environmentId: string;
    namespace: string;
    chartRef: string;
  }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await listChartVersions(viewer, input);
  }
);

export const chartDefaultsAction = createAction(
  async (input: {
    environmentId: string;
    namespace: string;
    chartRef: string;
    chartVersion?: string;
  }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    return await getChartDefaults(viewer, input);
  }
);

export const appMetricsAction = createAction(
  async (input: { id: string; range: AppMetricsRange }) => {
    const app = await getApp(await requireViewer(), input.id);
    return await getAppMetrics(
      {
        clusterId: app.environmentId,
        namespace: app.namespace,
        release: app.release,
      },
      input.range
    );
  }
);

/**
 * 历史日志（Loki）。集群、namespace、release 都从应用记录里取，
 * 调用方只能在这个应用的范围里选服务、实例和关键字。
 */
export const appLogsAction = createAction(
  async (input: {
    id: string;
    range: AppLogsRange;
    service?: string;
    instance?: string;
    keyword?: string;
    cursor?: AppLogsCursor;
  }) => {
    const app = await getApp(await requireViewer(), input.id);
    return await getAppLogs(
      {
        clusterId: app.environmentId,
        namespace: app.namespace,
        release: app.release,
      },
      {
        range: input.range,
        service: input.service,
        instance: input.instance,
        keyword: input.keyword,
        cursor: input.cursor,
        workloads: (app.live?.workloads ?? []).map((item) => item.name),
      }
    );
  }
);

/** 这段时间里有历史日志的实例，包括已经不存在的 */
export const appLogPodsAction = createAction(
  async (input: { id: string; range: AppLogsRange }) => {
    const app = await getApp(await requireViewer(), input.id);
    return await listAppLogPods(
      {
        clusterId: app.environmentId,
        namespace: app.namespace,
        release: app.release,
      },
      input.range
    );
  }
);

export const appAlertsAction = createAction(async (id: string) => {
  const app = await getApp(await requireViewer(), id);
  return await listAppAlerts({
    clusterId: app.environmentId,
    namespace: app.namespace,
    release: app.release,
  });
});

// ─── 命名空间（管理员，在集群页里管）─────────────────────────────────────

export const createNamespaceAction = createAction(
  async (input: { environmentId: string; name: string }) => {
    await createNamespace(
      await requireViewer(),
      input.environmentId,
      input.name
    );
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

export const setNamespaceAccountAction = createAction(
  async (input: {
    environmentId: string;
    name: string;
    account: string;
    allowed: boolean;
  }) => {
    await setNamespaceAccount(await requireViewer(), input);
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

export const createNamespacePatternAction = createAction(
  async (input: { environmentId: string; pattern: string }) => {
    await createNamespacePattern(
      await requireViewer(),
      input.environmentId,
      input.pattern
    );
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

export const setPatternAccountAction = createAction(
  async (input: {
    environmentId: string;
    pattern: string;
    account: string;
    allowed: boolean;
  }) => {
    await setPatternAccount(await requireViewer(), input);
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

export const deleteNamespacePatternAction = createAction(
  async (input: { environmentId: string; pattern: string }) => {
    await deleteNamespacePattern(
      await requireViewer(),
      input.environmentId,
      input.pattern
    );
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

export const deleteNamespaceAction = createAction(
  async (input: { environmentId: string; name: string }) => {
    await deleteNamespace(
      await requireViewer(),
      input.environmentId,
      input.name
    );
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);

/** 被拦下的部署：允许那个代码库部署这个应用 */
export const allowAppRepositoryAction = createAction(async (id: string) => {
  await allowAppRepository(await requireViewer(), id);
  refresh(id);
});

/** 被拦下的部署：不改绑定，只清掉提醒 */
export const dismissBlockedDeployAction = createAction(async (id: string) => {
  await dismissBlockedDeploy(await requireViewer(), id);
  refresh(id);
});

/** 解除代码库绑定 */
export const unbindAppRepositoryAction = createAction(async (id: string) => {
  await unbindAppRepository(await requireViewer(), id);
  refresh(id);
});

export const transferNamespaceOwnerAction = createAction(
  async (input: { environmentId: string; name: string; owner: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    await transferNamespaceOwner(
      viewer,
      input.environmentId,
      input.name,
      input.owner
    );
    revalidatePath(`/clusters/${input.environmentId}`);
    revalidatePath("/secrets");
  }
);

export const enableNamespaceRegistryAction = createAction(
  async (input: { environmentId: string; name: string }) => {
    const viewer = await requireViewer();
    await ensureDeployListener();
    await enableNamespaceRegistry(viewer, input.environmentId, input.name);
    revalidatePath(`/clusters/${input.environmentId}`);
  }
);
