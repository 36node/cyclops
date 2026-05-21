# 容器镜像推送功能开发文档

## 功能概述

提供一套完整的容器镜像推送流程：用户在管理界面选择 `.tar`/`.tar.gz`/`.tgz` 镜像归档文件上传，填写项目名、镜像名、版本号后提交，后端异步执行 `docker load → docker tag → docker login → docker push` 全流程，前端轮询任务状态并以进度条实时反馈。

---

## 架构总览

```
Admin (Next.js)                   Runner (BullMQ Worker)
─────────────────────────────     ─────────────────────────────────────
用户填表 → Server Action           消费队列消息
  └─ createTask()                   └─ handleContainerImagePush()
       ├─ 写入 Task 记录 (PENDING)         ├─ docker load <file>
       └─ addJob() → BullMQ 队列          ├─ docker tag <src> <target>
                                          ├─ docker login (每次)
前端轮询 GET /api/tasks/:id               ├─ docker push <target>
  └─ 读取 Task.status                     └─ 清理文件 + docker rmi
       PENDING → RUNNING → SUCCEEDED/ERROR
```

共享目录 `SHARE_PATH`（默认 `/var/lib/cyclops/shared`）作为 Admin 写入、Runner 读取镜像文件的中间介质，需在两个容器间挂载同一卷。

---

## 服务层

### `@repo/services/task`

路径：`packages/services/task/`，通过 `packages/services/package.json` 中的 `"./task": "./task/index.ts"` 导出。

| 函数         | 签名                                          | 说明                                                              |
| ------------ | --------------------------------------------- | ----------------------------------------------------------------- |
| `createTask` | `(input: CreateTaskInput) → Task`             | 写入 Task 记录（状态 PENDING），并调用 `addJob` 将消息推入 BullMQ |
| `getTask`    | `(id: string) → Task \| null`                 | 按 ID 查询单条任务                                                |
| `listTasks`  | `(query: ListTaskQuery) → Paged<Task>`        | 分页 + 类型/状态过滤查询                                          |
| `updateTask` | `(id: string, input: UpdateTaskInput) → Task` | 更新 jobId、status、startedAt、finishedAt                         |
| `deleteTask` | `(id: string) → void`                         | 删除任务记录                                                      |

**`CreateTaskInput`**

```ts
type CreateTaskInput = Pick<Task, "jobId" | "type"> & {
  parameters: Record<string, string>;
  status?: TaskStatus;
};
```

---

## 后端 API

### `POST /api/tasks`

`apps/admin/app/api/tasks/route.ts`

创建任务。请求体使用 Zod `discriminatedUnion` 按 `type` 字段校验：

- `type: CONTAINER_IMAGE_PUSH`：`parameters` 须符合 `pushImageSchema`（`projectName`、`imageName`、`tag`、`fileName`）
- `type: ANSIBLE_PLAYBOOK_APPLY`：`parameters` 为 `Record<string, string>`
- `jobId` 可省略，默认 `""`；`status` 可选

校验失败返回 `400 + { error: <treeified zod errors> }`；成功返回 `201 + Task`。

### `GET /api/tasks`

查询任务列表，支持 query 参数：`page`、`size`、`type`、`status`。返回 `{ data: Task[], total: number }`。

### `GET /api/tasks/:id`

`apps/admin/app/api/tasks/[id]/route.ts`

按 ID 获取单条任务，任务不存在时返回 404。

### `POST /api/upload`

`apps/admin/app/api/upload/route.ts`

流式接收文件并写入 `SHARE_PATH`，不缓冲整个请求体到内存。

**请求**

| 要素         | 说明                                     |
| ------------ | ---------------------------------------- |
| Content-Type | 不限（直接发送原始文件体）               |
| `x-filename` | 请求头，原始文件名，用于提取并校验扩展名 |
| Body         | 文件二进制流                             |

**校验**

| 条件                                      | 响应                                |
| ----------------------------------------- | ----------------------------------- |
| 扩展名不在 `.tar`/`.gz`/`.tgz` 中         | `400 { error: "不支持的文件类型" }` |
| `Content-Length` 超过 `UPLOAD_SIZE_LIMIT` | `413 { error: "文件超过大小限制" }` |
| 请求体为空                                | `400 { error: "请求体为空" }`       |

**响应**：`200 + { fileName: string }`，`fileName` 为服务端生成的 `UUID + ext`，供后续创建任务时填入 `parameters.fileName`。

---

## 文件上传

### Route Handler：`POST /api/upload`

`apps/admin/app/api/upload/route.ts`

- 从请求头 `x-filename` 提取扩展名并校验（仅允许 `.tar`、`.gz`、`.tgz`）
- 读取 `env.UPLOAD_SIZE_LIMIT`（默认 `"100mb"`），若 `Content-Length` 超限则提前返回 `413`，无需接收 body
- 通过 `Readable.fromWeb(request.body)` + `pipeline` + `createWriteStream` 将请求体**流式写入** `SHARE_PATH`，全程不将文件内容缓冲到 V8 堆
- 返回 `{ fileName: string }`，文件名格式为 `UUID + ext`（如 `550e8400-...0000.tar`）

**大小解析规则**（`parseSize`）：支持 `"500mb"`、`"1.5gb"`、`"2048kb"` 等格式，与客户端 `FormUploader` 的 `maxSize` 解析逻辑一致。

### `FormUploader` 组件

`apps/admin/components/form-uploader.tsx`

与 `@36node/next-form` 的 `FormControl` 配合使用，通过 `value`/`onChange` 流转文件名。内部使用 `fetch("/api/upload", { body: file, headers: { "x-filename": file.name } })` 发起上传，浏览器以流式方式传输文件。

**Props**

| Prop                | 类型                           | 说明                                                    |
| ------------------- | ------------------------------ | ------------------------------------------------------- |
| `value`             | `string`                       | 服务端返回的 UUID 文件名（表单值）                      |
| `onChange`          | `(value: string) => void`      | 上传成功后更新表单值                                    |
| `accept`            | `string`                       | 文件类型限制，默认 `.tar,.tar.gz,.tgz`                  |
| `disabled`          | `boolean`                      | 禁用选择                                                |
| `maxSize`           | `string`                       | 文件大小上限，格式 `"500mb"`/`"1gb"` 等，默认 `"100mb"` |
| `onUploadingChange` | `(uploading: boolean) => void` | 上传状态变化回调，供父组件感知（如禁用提交按钮）        |

**客户端校验（选文件后立即执行，不发请求）**

- 扩展名不在 `.tar`/`.gz`/`.tgz` 中 → 报错
- 文件大小超过 `maxSize` → 报错（如"文件大小不能超过 500 MB"）

**行为**

- 上传中：按钮显示"上传中..."并禁用，防止重复选择
- 上传成功：显示原始文件名 + 删除按钮（清除表单值）
- 上传失败：按钮下方显示红色错误提示

**`maxSize` 来源**

由 Server Component（`page.tsx`）读取 `process.env.UPLOAD_SIZE_LIMIT` 后经 props 链透传：

```
page.tsx → ContainerRepoTable → DataTableToolbar → PushImageDialog → FormUploader
```

**与父组件联动（`onUploadingChange`）**

父组件（如 `PushImageDialog`）可传入回调，在上传期间禁用提交按钮：

```tsx
const [isUploading, setIsUploading] = useState(false);

<FormUploader maxSize={maxSize} name="fileName" onUploadingChange={setIsUploading} />
<SubmitButton disabled={isUploading}>确 定</SubmitButton>
```

---

## 前端：推送镜像对话框

### Server Actions

`apps/admin/features/container/action.ts`

```ts
// 创建推送任务
export const createPushImageTaskAction = createAction(
  async (data: PushImageInput) => {
    return await createTask({
      jobId: "",
      type: TaskType.CONTAINER_IMAGE_PUSH,
      parameters: data,
    });
  },
);

// 查询任务状态（轮询使用）
export const getPushImageTaskAction = createAction(async (taskId: string) => {
  return await getTask(taskId);
});
```

**`PushImageInput` 字段**：`projectName`、`imageName`、`tag`、`fileName`（即上传后的 UUID 文件名）

### `PushImageDialog` 组件

`apps/admin/features/container/push-image-dialog.tsx`

#### 状态机

| 状态变量      | 说明                                                       |
| ------------- | ---------------------------------------------------------- |
| `taskId`      | 创建任务后服务端返回的 ID，为 `null` 时无活跃任务          |
| `taskStatus`  | 最新轮询到的 `TaskStatus` 字符串                           |
| `progress`    | 进度条值（0–100）                                          |
| `isUploading` | `FormUploader` 上传中标志，由 `onUploadingChange` 回调注入 |

#### 轮询逻辑

1. `taskId` 设置后启动 `setInterval`（每 **1 秒**）：
   - 进度条从 **5%** 开始，每 tick 按指数衰减曲线推进，上限 **95%**：
     - `< 75%`：快速推进（factor = 0.14，约 10 秒到达 75%）
     - `≥ 75%`：极慢爬行（factor = 0.018），为后端留足余量
     - 每次增量 = `max(0.1, (95 - prev) * factor)`，结果保留一位小数
   - 调用 `getPushImageTaskAction(taskId)` 获取最新状态
2. 任务终态处理：
   - **SUCCEEDED**：`setProgress(100)` → `toast.success` → 800ms 后关闭 Dialog 并重置全部状态
   - **ERROR**：`toast.error` → 立即重置全部状态

#### 进度条展示

```tsx
{
  progress > 0 && (
    <div className="space-y-1.5">
      <Progress className="h-2 transition-all duration-700" value={progress} />
      {statusLabel && (
        <p className="text-muted-foreground text-xs">
          {statusLabel} {progress}%
        </p>
      )}
    </div>
  );
}
```

---

## Runner 服务

### Dockerfile

`apps/runner/Dockerfile`

```dockerfile
# 只安装 Docker CLI，daemon 由外部通过挂载 socket 提供
RUN apk add --no-cache docker-cli

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 runner

RUN chown -R runner:nodejs /app

USER runner

ENTRYPOINT ["node", "dist/index.js"]
```

- 不再需要 `entrypoint.sh`，也不需要 `--privileged`
- runner 用户需要在运行时获得 docker socket 所属组的权限（见部署注意事项）

### Worker 入口

`apps/runner/src/index.ts`

```
消息到达 → updateTask(RUNNING) → handleContainerImagePush() → updateTask(SUCCEEDED)
                                              ↓ 异常
                                         updateTask(ERROR) → rethrow
```

### `handleContainerImagePush`

`apps/runner/src/push-image.ts`

执行步骤：

| 步骤              | 命令/操作                                                              | 说明                                                      |
| ----------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| 1. Load           | `docker load -i <filePath>`                                            | 从 SHARE_PATH 加载镜像归档，解析 `Loaded image: <name>`   |
| 2. Tag            | `docker tag <src> <target>`                                            | 目标格式：`<HARBOR_HOST>/<projectName>/<imageName>:<tag>` |
| 3. Login          | `docker login <registry> -u <user> --password-stdin`                   | 每次都执行，避免 token 过期问题                           |
| 4. Push           | `docker push <target>`                                                 | 推送到 Harbor                                             |
| 5. Cleanup local  | `unlink(filePath)` + 删除超过 1 天的旧文件 + `docker rmi`              | 释放本地磁盘与镜像缓存                                    |
| 6. Cleanup Harbor | `listUntaggedDigests` + `deleteArtifact`（`@repo/services/container`） | 删除 Harbor 仓库中无 tag 的旧制品，防止存储膨胀           |

**环境变量**

| 变量              | 默认值                    | 说明              |
| ----------------- | ------------------------- | ----------------- |
| `SHARE_PATH`      | `/var/lib/cyclops/shared` | 镜像文件共享目录  |
| `HARBOR_HOST`     | `""`                      | Harbor 注册表地址 |
| `HARBOR_USERNAME` | `""`                      | Harbor 登录用户名 |
| `HARBOR_PASSWORD` | `""`                      | Harbor 登录密码   |

---

## 部署注意事项

1. **共享卷**：Admin 和 Runner 容器必须挂载同一个卷到各自的 `SHARE_PATH`，确保上传的文件对 Runner 可见。
2. **Docker Socket 挂载**：Runner 需要挂载宿主机的 `/var/run/docker.sock`，并确保 runner 用户具备访问权限。

   **docker实例**

   ```shell
    docker run -d \
      --name test \
      --restart unless-stopped \
      --add-host=host.docker.internal:host-gateway \
      -e DATABASE_URL='postgresql://postgres:123456@host.docker.internal:5432/cyclops-local?schema=public' \
      -e REDIS_URL='redis://host.docker.internal:6379' \
      -e HARBOR_ENDPOINT='xxx' \
      -e HARBOR_HOST='xxx' \
      -e HARBOR_USERNAME='xxx' \
      -e HARBOR_PASSWORD='xxx' \
      -e SHARE_PATH='/var/lib/cyclops/shared'\
      -e TZ='Asia/Shanghai' \
      --group-add $(stat -c '%g' /var/run/docker.sock) \
      -v /var/run/docker.sock:/var/run/docker.sock \
      -v /root/test:/var/lib/cyclops/shared:rw \
      runner:test
   ```

   **docker-compose 示例**

   ```yaml
   runner:
     image: cyclops-runner
     volumes:
       - /var/run/docker.sock:/var/run/docker.sock
       - cyclops_share:/var/lib/cyclops/shared
     group_add:
       - "${DOCKER_GID}" # export DOCKER_GID=$(stat -c '%g' /var/run/docker.sock)
   ```

   **Kubernetes 示例**

   ```yaml
   spec:
     securityContext:
       supplementalGroups: [999] # docker socket 的 gid
     containers:
       - name: runner
         volumeMounts:
           - name: docker-sock
             mountPath: /var/run/docker.sock
     volumes:
       - name: docker-sock
         hostPath:
           path: /var/run/docker.sock
           type: Socket
   ```

3. **Harbor 凭据**：在 Runner 的环境变量中配置 `HARBOR_HOST`、`HARBOR_USERNAME`、`HARBOR_PASSWORD`。
4. **数据库迁移**：首次部署前需执行 `prisma migrate deploy` 以创建 `Task` 和 `TaskLog` 表。
