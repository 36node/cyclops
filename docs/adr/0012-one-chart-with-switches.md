# ADR-0012：控制端和 agent 合成一个 chart，各自开关

- 状态：已采纳（2026-12-10）
- 修改：[ADR-0007](./0007-release-artifacts.md) 第 3 条（chart 只发 `36node/cyclops-chart`，不再发 `36node/cyclops-agent-chart`）

## 背景

原来有两个 chart：控制端的 `cyclops-chart`（`infra/helm/cyclops`）和 agent 的 `cyclops-agent-chart`（`apps/agent/chart`），分开发版。

用起来有两处不顺：

- 控制端所在的集群通常也要部署应用，就得装两个 chart、维护两份 values，UAT 也因此分成了两个 namespace（控制端一个、agent 一个）。
- 两个 chart 版本号一样（[ADR-0009](./0009-unified-release-version.md)），却要分别找、分别发，只多出一份要对齐的东西。

## 决定

1. **只保留 `infra/helm/cyclops` 一个 chart**，agent 的模板（`agent.yaml`、`agent-alloy.yaml`）和 Alloy 配置（`files/config.alloy`）搬进来，`apps/agent/chart` 删掉。发版只推 `oci://registry-1.docker.io/36node/cyclops-chart`。
2. **两个开关**：
   - `controlPlane.enabled`（默认 `true`）：web、Secret、postgres、redis、emqx、gateway、ingress。
   - `agent.enabled`（默认 `false`）：agent 和可选的 Alloy。原来 agent chart 的 values 整体挪到 `agent:` 下面，字段不变。
   - 开关也认字符串 `"false"`：经 cyclops 按键传进来的值都是字符串。
   - 只装 agent：`controlPlane.enabled=false,agent.enabled=true`。
3. **agent 的资源名**：release 名以 `-agent` 结尾就用 release 名，否则是 `<release>-agent`。
   - 原来单独安装的 agent（release `cyclops-agent`）渲染结果不变，换成新 chart 可以直接 `helm upgrade`。
   - 和控制端在同一个 release 时不会和 `<release>-web` 这些撞名。
4. **装在同一个 release 时 agent 默认连本 release 的控制端**：`agent.mqtt.url` 默认 `mqtt://<release>-emqx:1883`（或 `emqx.externalUrl`），`agent.cyclopsUrl` 默认 `http://<release>-web:<端口>`，不用经过 ingress。
5. **由另一个 cyclops 部署的控制端，agent 只能另装一个 release**：
   - 按名称部署的应用不允许集群级资源（[ADR-0004](./0004-app-is-a-chart-in-a-namespace.md)），而 agent 带一个绑定 `cluster-admin` 的 ClusterRoleBinding。
   - 这时用同一个 chart 在同一个 namespace 再装一个只开 agent 的 release，例如 UAT 的 `cyclops-uat`（控制端，CI 部署）和 `cyclops-uat-agent`（agent，手工安装）。

## 否掉的方案

- **agent chart 作为子 chart（dependency）**：子 chart 拿到的 release 名和父 chart 一样，资源名还是要改；发版还要多一步 `helm dependency build`，好处只是目录不动。既然不再单独发，直接搬进来更简单。
- **继续单独发 `cyclops-agent-chart`**：没有额外成本，但同一份模板两种装法，文档和界面上的安装命令都要写两遍。只装 agent 用一个开关就够了。
- **控制端和 agent 都在同一个 release 时自动登记集群、自动发凭证**：一条命令装全套更省事，但要让 chart 能写控制端的数据库或调接口，凭证也要落在 values 或 Secret 里。先保留两步：装好控制端、登记集群，再打开 agent。

## 后果

- `36node/cyclops-agent-chart` 停在 0.4.0，不再更新。已经装的 agent 升级时把 chart 换成 `cyclops-chart`，values 包一层 `agent:`，再加 `controlPlane.enabled=false`、`agent.enabled=true`。
- 一个 namespace 只能放一个 agent：agent 的加密密钥存在固定名字的 Secret `cyclops-agent-keypair` 里。
- agent 用所在的 namespace 作身份：它部署的 release 和写的命名空间级 Secret 都带 `cyclops.36node.com/agent=<namespace>` 标签，按模式登记的命名空间模板也存在这个 namespace 里。agent 换 namespace 时，要把这些标签和模板一起迁过去，否则新 agent 认不出原来的应用。
