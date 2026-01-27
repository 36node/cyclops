# CI Workflow

## 设计目标

- **快速**：充分利用 Turbo 缓存，尽可能并发
- **智能**：根据代码变化自动判断哪些需要测试和构建
- **精准发版**：只有真正构建（缓存未命中）的应用才发版镜像

## 核心流程

```
Checkout + pnpm install
        ↓
Format check + Lint
        ↓
turbo test (自动判断哪些需要测试)
        ↓
turbo build --summarize (并行构建 admin 和 www)
        ↓
解析 .turbo/runs/*.json 检查缓存状态
        ↓
├─ admin#build = MISS → 构建并推送 admin 镜像
├─ admin#build = HIT  → 跳过
├─ www#build = MISS   → 构建并推送 www 镜像
└─ www#build = HIT    → 跳过
        ↓
PR 评论通知
```

## 关键设计决策

### 1. Test 和 Build 放在同一个 Job

避免重复拉取代码和安装依赖，节省时间。

### 2. 使用 Turbo 自动判断构建范围

不使用 paths-filter，直接依赖 Turbo 的依赖图分析和缓存机制：
- Turbo 会根据文件内容哈希判断是否需要重新构建
- 缓存命中时秒级完成
- 逻辑简单，维护成本低

### 3. 使用 `--summarize` 判断是否需要发版镜像

通过解析 `.turbo/runs/*.json` 中的 `cache.status`：
- `HIT` = 缓存命中，代码没变，跳过镜像发版
- `MISS` = 实际执行了构建，需要发版镜像

这样避免了"代码没变但仍然发版新镜像"的问题。

### 4. 并行构建 admin 和 www

`turbo build` 会自动并行构建互不依赖的应用，比串行快一倍。

## Turbo 远程缓存配置

使用 self-hosted runner 预设的环境变量连接 turborepo-remote-cache 服务：

```yaml
# 以下环境变量在 self-hosted runner 中已预设
# 参考: cluster/playbooks/sites/arc/deploy-haivivi.yaml
TURBO_API: http://turborepo-remote-cache:3000
TURBO_TOKEN: <从 vault 读取>
TURBO_TEAM: haivivi
```

turborepo-remote-cache 服务部署在同一 namespace (arc-runners) 下，使用本地存储。

## 需要配置的 Secrets

| Secret | 说明 |
|--------|------|
| `HARBOR_DOMAIN` | Harbor 域名 |
| `HARBOR_USERNAME` | Harbor 用户名 |
| `HARBOR_PASSWORD` | Harbor 密码 |
| `HARBOR_PROJECT` | Harbor 项目名 |

> 注意：Turbo 缓存相关配置（TURBO_API、TURBO_TOKEN、TURBO_TEAM）已在 runner pod 中预设，无需在 GitHub Secrets 中配置。

## 镜像产物

- `$HARBOR_DOMAIN/$HARBOR_PROJECT/admin:sha-xxx`
- `$HARBOR_DOMAIN/$HARBOR_PROJECT/www:sha-xxx`
