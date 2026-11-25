# sample-app-compose

用 `.cyclops/` 声明部署的样例应用（compose），部署目标是 docker 主机上的 compose agent。helm 版本见 `apps/sample-app`。

`envs/<profile>.yaml` 的 `env` 会写成 `.env`，供 `compose.yaml` 做变量替换。
