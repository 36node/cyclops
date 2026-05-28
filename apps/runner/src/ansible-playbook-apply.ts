import { constants } from "node:fs";
import { access } from "node:fs/promises";

import z from "zod";

import { dockerLogin, spawnDocker } from "./docker";

const HARBOR_HOST = process.env.HARBOR_HOST ?? "";
const HARBOR_USERNAME = process.env.HARBOR_USERNAME ?? "";
const HARBOR_PASSWORD = process.env.HARBOR_PASSWORD ?? "";
const DEFAULT_RUNNER_KUBECONFIG_SOURCE =
  "/run/secrets/cyclops-kubeconfig/kubeconfig";
const RUNNER_KUBECONFIG_SOURCE =
  process.env.RUNNER_KUBECONFIG_SOURCE ||
  process.env.KUBERNETES_KUBECONFIG_PATH ||
  DEFAULT_RUNNER_KUBECONFIG_SOURCE;
const RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE =
  process.env.RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE ?? "";
const CONTAINER_KUBECONFIG_SOURCE = "/tmp/cyclops-kubeconfig-source";
const CONTAINER_ANSIBLE_VAULT_PASSWORD_SOURCE =
  "/tmp/cyclops-ansible-vault-source";
const WHITESPACE_PATTERN = /\s+/;

const parametersSchema = z
  .object({
    action: z.enum(["deploy", "uninstall"]),
    extraVarsJson: z.string().default("{}"),
    image: z.string().min(1),
    inventory: z.string().min(1),
    playbookPath: z
      .string()
      .regex(
        /^playbooks\/sites\/[a-zA-Z0-9._-]+\/(deploy|uninstall)\.yaml$/,
        "playbookPath 必须匹配 playbooks/sites/<site>/(deploy|uninstall).yaml"
      ),
    site: z.string().min(1),
    tag: z.string().min(1),
  })
  .refine((data) => data.playbookPath.endsWith(`/${data.action}.yaml`), {
    message:
      "action 必须与 playbookPath 的 playbook 名称一致 (deploy ↔ deploy.yaml, uninstall ↔ uninstall.yaml)",
    path: ["playbookPath"],
  });

function parseExtraVars(raw: string): Record<string, string> {
  const parsed = JSON.parse(raw) as unknown;
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.values(parsed).some((value) => typeof value !== "string")
  ) {
    throw new Error("extraVarsJson 必须是 JSON object，且所有值都必须是字符串");
  }

  return parsed as Record<string, string>;
}

function getImageRegistry(image: string): string {
  const firstSegment = image.split("/")[0] ?? "";
  if (
    firstSegment.includes(".") ||
    firstSegment.includes(":") ||
    firstSegment === "localhost"
  ) {
    return firstSegment;
  }
  return "";
}

async function assertReadableFile(path: string, label: string) {
  if (!path) {
    throw new Error(`${label} 未配置`);
  }

  try {
    await access(path, constants.R_OK);
  } catch {
    throw new Error(`${label} 不存在或不可读: ${path}`);
  }
}

async function loginToRegistry(
  image: string,
  logFn: (msg: string) => Promise<void>
) {
  const imageRegistry = getImageRegistry(image);
  const registry = HARBOR_HOST || imageRegistry;

  if (HARBOR_HOST && imageRegistry && HARBOR_HOST !== imageRegistry) {
    await logFn(
      `Warning: HARBOR_HOST=${HARBOR_HOST} does not match image registry ${imageRegistry}`
    );
  }

  if (!(registry && HARBOR_USERNAME && HARBOR_PASSWORD)) {
    await logFn("Skipping docker login: registry credentials are incomplete");
    return;
  }

  await logFn(`Logging in to ${registry}`);
  await dockerLogin(registry, HARBOR_USERNAME, HARBOR_PASSWORD, logFn);
}

function parseContainerId(stdout: string): string {
  const containerId = stdout.trim().split(WHITESPACE_PATTERN)[0];
  if (!containerId) {
    throw new Error("docker create 未返回容器 ID");
  }
  return containerId;
}

export async function handleAnsiblePlaybookApply(
  parameters: Record<string, string>,
  logFn: (msg: string) => Promise<void>
): Promise<void> {
  const input = parametersSchema.parse(parameters);
  const extraVars = parseExtraVars(input.extraVarsJson);
  const imageRef = `${input.image}:${input.tag}`;

  await assertReadableFile(
    RUNNER_KUBECONFIG_SOURCE,
    "RUNNER_KUBECONFIG_SOURCE"
  );

  if (RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE) {
    await assertReadableFile(
      RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE,
      "RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE"
    );
  }

  await loginToRegistry(input.image, logFn);

  await logFn(`Pulling ${imageRef}`);
  await spawnDocker(["pull", imageRef], logFn);

  const dockerCreateArgs = [
    "create",
    "-e",
    `KUBECONFIG_SOURCE=${CONTAINER_KUBECONFIG_SOURCE}`,
  ];

  if (RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE) {
    dockerCreateArgs.push(
      "-e",
      `ANSIBLE_VAULT_PASSWORD_SOURCE=${CONTAINER_ANSIBLE_VAULT_PASSWORD_SOURCE}`
    );
  }

  dockerCreateArgs.push(
    imageRef,
    "-i",
    `inventories/${input.inventory}`,
    input.playbookPath,
    "--extra-vars",
    JSON.stringify(extraVars)
  );

  await logFn(
    `Running ansible playbook ${input.playbookPath} for ${input.site} (action=${input.action})`
  );

  let containerId = "";
  try {
    await logFn("Creating ansible playbook container");
    const createResult = await spawnDocker(dockerCreateArgs, logFn);
    containerId = parseContainerId(createResult.stdout);

    await logFn("Copying kubeconfig into ansible playbook container");
    await spawnDocker(
      [
        "cp",
        RUNNER_KUBECONFIG_SOURCE,
        `${containerId}:${CONTAINER_KUBECONFIG_SOURCE}`,
      ],
      logFn
    );

    if (RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE) {
      await logFn(
        "Copying ansible vault password into ansible playbook container"
      );
      await spawnDocker(
        [
          "cp",
          RUNNER_ANSIBLE_VAULT_PASSWORD_SOURCE,
          `${containerId}:${CONTAINER_ANSIBLE_VAULT_PASSWORD_SOURCE}`,
        ],
        logFn
      );
    }

    await spawnDocker(["start", "-a", containerId], logFn);
  } finally {
    if (containerId) {
      await spawnDocker(["rm", "-f", containerId], logFn).catch(async () => {
        await logFn(
          `Warning: failed to remove playbook container ${containerId}`
        );
      });
    }
  }
}
