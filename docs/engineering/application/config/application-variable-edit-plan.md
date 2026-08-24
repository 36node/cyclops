# 应用变量编辑与部署计划

## 背景

当前应用部署任务通过 `Task.parameters.extraVarsJson` 将应用变量传给 runner，runner 再通过 `ansible-playbook --extra-vars` 执行 playbook。现有配置中的 `playbook.extraVars` 是简单的 `Record<string, string>`，无法区分哪些变量允许用户修改，也无法复用上次成功部署时的变量。

本计划用于实现「应用设置 - 变量」页面：

- 点击应用设置按钮进入变量编辑界面。
- 当前变量展示当前应用部署时使用的变量值。
- 只允许修改默认配置文件中声明为可覆盖的变量。
- 保存后创建重新部署任务，并跳转回应用服务列表页。
- 重置并部署会恢复默认变量并重新部署。
- 应用部署、重新部署、后续卸载任务都应使用上次成功部署变量，并用默认配置补全缺失项。

---

## 产品规则

### 编辑应用参数

用户从应用详情页点击设置按钮，跳转到应用设置的变量界面。

页面展示两类变量：

| 区域 | 含义 |
| --- | --- |
| 当前变量 | 当前应用部署文件实际使用的变量值 |
| 更新文件 | 本次准备更新的变量值，仅包含可开放变更的变量 |

保存规则：

- 只能修改预定义的可覆盖变量。
- 不能新增配置文件未声明的变量。
- 不支持空白变量。
- 未填写的变量不作为空字符串保存，而是使用上次成功部署变量和默认配置补全。
- 保存后创建重新部署任务。
- 保存成功后跳转回应用服务列表页：`/applications/[appId]`。

### 重置并部署

用户点击「重置并部署」后弹出确认：

```text
是否重置当前变量为原始变量？
```

确认后：

1. 使用默认配置文件中的变量重新部署。
2. 不继承上次成功部署中的用户覆盖值。
3. 跳转回应用服务列表页：`/applications/[appId]`。

---

## 技术原则

### 不新增变量持久化表

应用变量不单独存储。变量来源只有两类：

```text
默认配置文件
  定义变量默认值、是否允许覆盖、后续 UI 元信息

Task.parameters.extraVarsJson
  记录每次部署任务实际传给 ansible-playbook 的变量
```

上次成功部署变量通过查询 `Task` 获得。

### 只通过 `--extra-vars` 传可变更变量

runner 当前已经通过 `--extra-vars` 执行 ansible playbook：

```text
ansible-playbook -i inventories/<inventory> playbooks/sites/<site>/deploy.yaml --extra-vars <json>
```

runner 已校验 `extraVarsJson` 必须是 JSON object，且所有 value 都是字符串。因此 runner 暂不需要为本需求改造，主要改动在 admin 和 services 创建任务前的变量解析。

### 安全边界

- 关键系统变量不允许用户覆盖。
- `overridable: false` 的变量不允许从页面提交覆盖。
- secrets 不允许通过 `--extra-vars` 传入。
- 服务层必须校验变量白名单，不能只依赖前端禁用。

---

## 配置文件升级

### 新配置结构

将 `applications[].playbook.extraVars` 从简单字符串 map 扩展为配置对象：

```json
{
  "extraVars": {
    "deploy": {
      "default": "uat",
      "overridable": false
    },
    "cronjob_schedule": {
      "default": "*/10 * * * *",
      "overridable": true
    }
  }
}
```

后续支持更多展示和输入元信息：

```json
{
  "extraVars": {
    "cronjob_schedule": {
      "default": "*/10 * * * *",
      "overridable": true,
      "label": "CronJob schedule",
      "input": {
        "type": "cron"
      }
    }
  }
}
```

### 建议类型

```ts
export type ApplicationExtraVarInputConfig = {
  type: string;
  [key: string]: unknown;
};

export type ApplicationExtraVarConfig = {
  default: string;
  overridable: boolean;
  label?: string;
  input?: ApplicationExtraVarInputConfig;
};

export type ApplicationPlaybookConfig = {
  image: string;
  tag: string;
  extraVars?: Record<string, ApplicationExtraVarConfig>;
};
```

### schema 计划

在 `packages/services/cyclops/application/config.ts` 中扩展 zod schema：

```ts
const extraVarInputSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

const extraVarSchema = z.object({
  default: z.string().min(1),
  overridable: z.boolean().default(false),
  label: z.string().min(1).optional(),
  input: extraVarInputSchema.optional(),
});
```

如果需要兼容旧配置，可以临时支持：

```ts
z.union([
  z.string().transform((value) => ({
    default: value,
    overridable: false,
  })),
  extraVarSchema,
])
```

若配置会一次性升级，则可以不兼容旧格式，避免长期保留双 schema。

---

## 变量解析规则

### 最终变量优先级

部署和重新部署时，最终传给 ansible 的变量按以下顺序合成：

```text
默认配置变量
  < 上次成功部署变量
  < 本次提交的可覆盖变量
```

即：

```ts
finalVars = {
  ...defaultVars,
  ...lastSuccessfulDeployVars,
  ...submittedOverridableVars,
};
```

但每一层都要过滤：

| 来源 | 过滤规则 |
| --- | --- |
| 默认配置变量 | 只读取当前配置中存在的变量 |
| 上次成功部署变量 | 只继承当前配置仍存在的 key |
| 本次提交变量 | 只允许 `overridable: true` 的 key |
| 最终变量 | 所有值必须是非空字符串 |

### 未填写变量

用户未填写某个可覆盖变量时，不传空字符串。该变量按以下顺序补全：

```text
上次成功部署变量
  -> 默认配置变量
```

如果补全后仍为空，返回校验错误。

### 重置变量

重置并部署不继承上次成功部署变量，直接使用默认配置变量：

```ts
finalVars = defaultVars;
```

重置部署成功后，由于新的成功 Task 已经记录默认变量，后续页面的当前变量也会自然回到默认值。

---

## 服务层设计

### 新增模块

建议新增：

```text
packages/services/cyclops/application/variables.ts
```

职责：

- 读取应用变量配置。
- 查询上次成功部署变量。
- 合成当前变量。
- 校验用户提交的覆盖变量。
- 为部署、重新部署、重置部署生成 `extraVarsJson`。

### 建议导出类型

```ts
export type ApplicationVariableField = {
  key: string;
  label: string;
  defaultValue: string;
  currentValue: string;
  overridable: boolean;
  input?: ApplicationExtraVarInputConfig;
};

export type ApplicationVariablesDetail = {
  id: string;
  site: string;
  applicationName: string;
  variables: ApplicationVariableField[];
};

export type ApplicationVariableOverrides = Record<string, string | undefined>;
```

### 建议导出函数

```ts
export async function getApplicationVariablesDetail(
  appId: string
): Promise<ApplicationVariablesDetail | null>;

export async function resolveApplicationDeployExtraVars(input: {
  appId: string;
  overrides?: ApplicationVariableOverrides;
  mode?: "inherit" | "reset";
}): Promise<Record<string, string>>;
```

`mode` 语义：

| mode | 行为 |
| --- | --- |
| `inherit` | 默认配置 + 上次成功部署变量 + 本次覆盖变量 |
| `reset` | 仅默认配置变量 |

### 查询上次成功部署任务

在 `deploy.ts` 或 `variables.ts` 中新增查询：

```ts
async function findLatestSuccessfulApplicationDeployTask(appId: string) {
  return db.task.findFirst({
    orderBy: { createdAt: "desc" },
    select: { parameters: true },
    where: {
      parameters: { path: ["applicationId"], equals: appId },
      status: TaskStatus.SUCCEEDED,
      type: TaskType.ANSIBLE_PLAYBOOK_APPLY,
    },
  });
}
```

从 `parameters.extraVarsJson` 解析变量时使用 zod 校验：

```ts
const taskExtraVarsSchema = z.record(z.string(), z.string());
```

不要直接信任历史 JSON。

### 部署任务改造

当前 `deploy.ts` 直接使用：

```ts
extraVarsJson: JSON.stringify(application.playbook.extraVars ?? {})
```

需要改为：

```ts
const extraVars = await resolveApplicationDeployExtraVars({
  appId,
  overrides: input.overrides,
  mode: input.mode ?? "inherit",
});

extraVarsJson: JSON.stringify(extraVars)
```

建议扩展输入：

```ts
export type DeployApplicationInput = {
  appId: string;
  overrides?: ApplicationVariableOverrides;
};

export type ResetDeployApplicationInput = {
  appId: string;
};
```

也可以保持一个入口，用 `mode` 区分：

```ts
export type DeployApplicationInput = {
  appId: string;
  overrides?: ApplicationVariableOverrides;
  variableMode?: "inherit" | "reset";
};
```

---

## Admin 页面计划

### 路由

新增应用设置页：

```text
apps/admin/app/(authenticated)/applications/[appId]/settings/page.tsx
```

默认展示变量 tab。后续 web-hook 可扩展为 query tab 或子路由。

推荐 URL：

```text
/applications/[appId]/settings
```

### 入口改造

应用详情页标题旁设置按钮跳转：

```text
/applications/[appId]/settings
```

涉及文件：

```text
apps/admin/app/(authenticated)/applications/[appId]/components/application-service-list.tsx
apps/admin/app/(authenticated)/applications/[appId]/components/application-empty-state.tsx
```

空状态中的「配置应用」按钮也跳转同一设置页。

### 页面布局

参考 Figma：

```text
FCP_V3 的应用设置                                      返回

[变量] [web-hook]

错误提示，保存失败时出现

更新文件                         当前变量  refresh
┌──────────────────────────┐     ┌──────────────────────────┐
│ 可编辑变量表单             │     │ 当前最终变量展示           │
└──────────────────────────┘     └──────────────────────────┘

[保存并部署] [重置并部署]
```

视觉使用现有 design tokens：

| Figma token | 项目 token |
| --- | --- |
| `#ffffff` | `bg-background` / `bg-card` |
| `#f5f5f5` | `bg-muted` / `bg-secondary` |
| `#e5e5e5` | `border-border` |
| `#0a0a0a` | `text-foreground` |
| `#737373` | `text-muted-foreground` |
| `#171717` | `bg-primary` |
| `#fafafa` | `text-primary-foreground` |
| `#e7000b` | `text-destructive` / `border-destructive` |

### 表单展示

第一版可先用结构化表单而不是 YAML 编辑器：

- 左侧「更新文件」只展示 `overridable: true` 的变量。
- 右侧「当前变量」展示合成后的全部变量。
- `label` 存在时使用 `label`，否则使用变量 key。
- `input.type` 暂时只做透传，第一版可全部渲染为普通文本输入。
- 后续 `input.type = "cron"` 时升级 cron 编辑控件。

### 错误提示

保存失败时展示 destructive alert：

```text
更新应用参数出错!
<后端返回的错误消息>
```

Figma 示例：

```text
无法合成读取文件参数，必须从文件的根结点开始定义。
```

在新的结构化变量方案中，常见错误可替换为：

```text
变量 cronjob_schedule 不允许为空
变量 deploy 不允许覆盖
变量 unknown_key 不在当前应用配置中
```

### Server Actions

新增：

```text
apps/admin/app/(authenticated)/applications/[appId]/settings/action.ts
```

建议 actions：

```ts
export const saveApplicationVariablesAndDeployAction = createAction(
  async (input: {
    appId: string;
    overrides: Record<string, string | undefined>;
  }) => {
    const task = await redeployApplication({
      appId: input.appId,
      overrides: input.overrides,
    });
    revalidatePath(`/applications/${input.appId}`);
    revalidatePath(`/applications/${input.appId}/settings`);
    return task;
  }
);

export const resetApplicationVariablesAndDeployAction = createAction(
  async (input: { appId: string }) => {
    const task = await redeployApplication({
      appId: input.appId,
      variableMode: "reset",
    });
    revalidatePath(`/applications/${input.appId}`);
    revalidatePath(`/applications/${input.appId}/settings`);
    return task;
  }
);
```

保存成功和重置成功后页面都跳转：

```ts
router.push(`/applications/${appId}`);
```

---

## 部署、重新部署、卸载变量策略

### 部署 / 重新部署

| 来源 | 是否使用 |
| --- | --- |
| 默认配置变量 | 使用 |
| 上次成功部署变量 | 使用 |
| 本次页面提交变量 | 使用，仅限可覆盖变量 |

### 重置并部署

| 来源 | 是否使用 |
| --- | --- |
| 默认配置变量 | 使用 |
| 上次成功部署变量 | 不使用 |
| 本次页面提交变量 | 不使用 |

### 卸载应用

卸载功能当前 UI 有按钮但尚未实现。后续实现卸载任务时，变量策略应为：

```text
默认配置变量 + 上次成功部署变量
```

不接收页面提交变量。

---

## 历史镜像引用数量计划

### 当前问题

历史镜像弹窗已展示 `tag.refCount`：

```text
apps/admin/features/container/history-image-dialog.tsx
```

但 Harbor tag service 当前写死：

```ts
refCount: 0
```

### 目标

查看历史镜像详情页时，展示真实的「被 ansible playbook 应用引用数量」。

### 推荐口径

推荐统计成功部署任务中引用该镜像 tag 的应用数量，即 distinct applicationId 数：

```text
Task.type = ANSIBLE_PLAYBOOK_APPLY
Task.status = SUCCEEDED
Task.parameters.image = 当前 repo image
Task.parameters.tag = 当前 tag
distinct Task.parameters.applicationId
```

选择 distinct applicationId 而不是 Task 数，避免同一个应用多次部署同一 tag 导致引用数量虚高。

### 建议实现

在 cyclops application service 新增统计函数：

```ts
export async function getPlaybookImageTagRefCounts(input: {
  image: string;
  tags: string[];
}): Promise<Record<string, number>>;
```

在 admin 的 `listTagsAction` 中组合 Harbor tags 和引用数量：

```ts
const tags = await listTags(projectName, repoShortName, query);
const image = `${harborHost}/${projectName}/${repoShortName}`;
const refCounts = await getPlaybookImageTagRefCounts({
  image,
  tags: tags.map((tag) => tag.name),
});

return tags.map((tag) => ({
  ...tag,
  refCount: refCounts[tag.name] ?? 0,
}));
```

这样 `packages/services/container` 不需要理解 ansible task 语义，模块边界更清晰。

---

## 文件改动清单

### Services

```text
packages/services/cyclops/application/config.ts
packages/services/cyclops/application/types.ts
packages/services/cyclops/application/deploy.ts
packages/services/cyclops/application/index.ts
packages/services/cyclops/application/variables.ts         新增
```

可能需要更新：

```text
packages/services/cyclops/application/README.md
docs/engineering/application/deploy.md
```

### Admin

```text
apps/admin/features/application/index.ts
apps/admin/app/(authenticated)/applications/[appId]/settings/page.tsx       新增
apps/admin/app/(authenticated)/applications/[appId]/settings/action.ts      新增
apps/admin/app/(authenticated)/applications/[appId]/components/application-service-list.tsx
apps/admin/app/(authenticated)/applications/[appId]/components/application-empty-state.tsx
apps/admin/features/container/action.ts
```

### Runner

第一版预计不需要修改：

```text
apps/runner/src/ansible-playbook-apply.ts
```

runner 已经通过 `--extra-vars` 传参，并校验所有 extra vars value 都是字符串。

---

## 分阶段实施

### Phase 1：变量模型与部署参数解析

目标：

- 扩展配置 schema。
- 新增变量 resolver。
- 部署和重新部署使用 resolver 生成 `extraVarsJson`。
- 查询上次成功部署变量并补全默认值。

验收：

- 配置中 `overridable: false` 的变量无法被覆盖。
- 未提交变量会从上次成功部署或默认配置补齐。
- 重置模式只使用默认变量。
- 创建的 Task 中 `parameters.extraVarsJson` 是最终变量快照。

### Phase 2：应用设置变量页

目标：

- 新增 `/applications/[appId]/settings` 页面。
- 应用详情页设置入口跳转到变量页。
- 保存并部署创建重新部署任务。
- 保存并部署成功后跳回应用服务列表页。
- 重置并部署弹确认，成功后跳回应用服务列表页。

验收：

- 当前变量展示合成后的变量。
- 更新文件只允许编辑可覆盖变量。
- 保存失败时展示 destructive alert。
- 保存成功后创建 `ANSIBLE_PLAYBOOK_APPLY` task。
- 保存成功后跳转 `/applications/[appId]`。
- 重置成功后跳转 `/applications/[appId]`。

### Phase 3：历史镜像引用数量

目标：

- 历史镜像弹窗展示真实 `refCount`。
- 统计成功 ansible 部署任务中引用该 image tag 的 distinct applicationId 数。

验收：

- 对未被应用引用的 tag 显示 `0`。
- 对被一个或多个应用成功部署引用的 tag 显示对应应用数。
- 同一个应用多次成功部署同一 tag 只计 `1`。

### Phase 4：后续输入控件扩展

目标：

- 支持 `extraVars[].label`。
- 支持 `extraVars[].input.type`。
- 对 `cron` 类型提供专用输入体验。

验收：

- 未声明 input 的变量仍使用普通文本输入。
- 声明 `input.type = "cron"` 的变量可使用 cron 输入控件。
- 所有输入最终仍输出非空字符串。

