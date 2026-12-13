import { type ApiConfig, api, loadApiConfig } from "./api";
import { deploy } from "./deploy";
import { secret } from "./secret";

const USAGE = `cyclops：管理应用部署、应用 Secrets 和集群

  cyclops secret list   --cluster <集群 id> [--namespace <命名空间>] --app <名称>
  cyclops secret set    <变量名> --cluster <集群 id> [--namespace <命名空间>] --app <名称>
  cyclops secret delete <变量名>... --cluster <集群 id> [--namespace <命名空间>] --app <名称>
      用个人令牌管理 Secret，按集群、命名空间和应用名定位（不写 --namespace 是个人命名空间）。
      --app 指定应用，delete 可以用 --all 清除全部；共享 Secrets 和模式模板已取消。
      set 的值不写在参数里：在终端里会提示输入（不回显），也可以用管道传：
        printf '%s' "$VALUE" | cyclops secret set DATABASE_URL --cluster my-cluster --app my-app
      值在本机用目标集群的公钥加密后提交：cyclops 只转发密文，值只保存在目标集群里。

  cyclops deploy --cluster <集群 id> [--namespace <命名空间>] --name <名称>
                [--repository <owner/name>] [--chart oci://…] [--chart-version <v>]
                [--values-file <路径>] [--set key=value ...]
                [--action deploy|create-only|delete]
                [--no-wait] [--no-wait-for-idle]
                [--source-sha <sha>] [--source-ref <ref>] [--source-run-url <url>]
                [--result-file <路径>]
      用个人令牌按「集群 + 命名空间 + 名称」创建或更新应用并部署，不存在就创建。
      values 文件每次都传，和界面上的修改按键合并；--set 每次都覆盖（镜像 tag）。
      --repository 可选，仅记录部署来源；权限取决于个人令牌和命名空间。
      --action delete：卸载并清理应用的数据卷和 Secret，成功后删除记录（不可恢复）
      删除后保留命名空间。

  cyclops clusters
      列出集群和 agent 在线状态

环境变量：CYCLOPS_URL、CYCLOPS_TOKEN`;

async function clusters(config: ApiConfig) {
  const { environments } = await api<{
    environments: { id: string; type: string; online: boolean }[];
  }>(config, "GET", "/api/deploy/environments");
  for (const environment of environments) {
    console.log(
      `${environment.id}\t${environment.type}\t${environment.online ? "online" : "offline"}`
    );
  }
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    console.log(USAGE);
    return;
  }

  const config = loadApiConfig();
  if (command === "deploy") {
    await deploy(config, argv);
  } else if (command === "secret") {
    await secret(config, argv);
  } else if (command === "clusters") {
    await clusters(config);
  } else {
    throw new Error(`未知命令 ${command}\n\n${USAGE}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
