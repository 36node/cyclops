# Cyclops Runner

Runner 消费 BullMQ 任务，执行耗时操作。目前只有一种任务：镜像推送（`CONTAINER_IMAGE_PUSH`），用 Docker 把上传的镜像推到 Harbor。

应用部署不经过 runner：由各环境里的 agent 执行，见 [ADR-0002](../../docs/adr/0002-declarative-deploy-with-agents.md)。

## 配置

```env
REDIS_URL=redis://localhost:6379
DATABASE_URL=postgresql://...
HARBOR_HOST=harbor.36node.com
HARBOR_USERNAME=robot$cyclops-test-deployer
HARBOR_PASSWORD=...
CYCLOPS_CONTAINER_REGISTRY_CONFIG_PATH=data/container-registry.config.json
SHARE_PATH=/var/lib/cyclops/shared
```

Runner 用自己的 `data/container-registry.config.json` 在执行 Docker 命令前校验镜像推送任务，文件里只列它被允许推送的项目（比如不包含 `docker-io` 这类代理 / 缓存项目）。

需要能访问 Docker daemon（`DOCKER_HOST` 或挂载 docker.sock / DinD sidecar）。
