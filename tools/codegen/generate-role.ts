import "dotenv/config";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AppType, Client, Domain } from "@larksuiteoapi/node-sdk";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ============================================================
// 飞书配置
// ============================================================

/** 飞书 Wiki 角色权限表地址 */
const FEISHU_WIKI_URL =
  "https://adventurer.feishu.cn/wiki/MncCwmUNJiecW3k0PA6chq7Mnwg";

/** 从环境变量读取飞书应用凭证 */
const FEISHU_APP_ID = process.env.FEISHU_APP_ID;
const FEISHU_APP_SECRET = process.env.FEISHU_APP_SECRET;

/** 提取 wiki node_token 的正则 */
const WIKI_TOKEN_RE = /\/wiki\/([A-Za-z0-9]+)/;

// ============================================================
// 飞书 API 读取
// ============================================================

/**
 * 从飞书 Wiki URL 中提取 node_token
 * URL 格式：https://xxx.feishu.cn/wiki/{node_token}?xxx
 */
function extractNodeToken(wikiUrl: string): string {
  const match = wikiUrl.match(WIKI_TOKEN_RE);
  if (!match) {
    throw new Error(`无法从 URL 中提取 node_token: ${wikiUrl}`);
  }
  return match[1];
}

/** 飞书 Sheets v2 读取范围 API 的响应结构 */
type SheetValuesResponse = {
  data: {
    valueRange: {
      range: string;
      values: (string | number | null | undefined)[][];
    };
  };
};

/**
 * 从飞书 Wiki 读取电子表格数据
 *
 * 流程:
 * 1. 通过 Wiki API 将 node_token 转换为 obj_token（spreadsheetToken）
 * 2. 通过 Sheets API 获取工作表列表
 * 3. 通过 Sheets API 读取第一个工作表的全部数据
 */
async function readFeishuSheet(
  client: Client,
  wikiUrl: string
): Promise<string[][]> {
  const nodeToken = extractNodeToken(wikiUrl);
  console.log("📌 Wiki node_token:", nodeToken);

  // 步骤 1: 获取知识库节点信息，得到真实的 obj_token 和 obj_type
  console.log("🔍 正在获取 Wiki 节点信息...");
  const nodeRes = await client.wiki.v2.space.getNode({
    params: { token: nodeToken },
  });

  if (!nodeRes.data?.node) {
    throw new Error("获取 Wiki 节点信息失败，请检查 URL 和应用权限");
  }

  const { obj_token, obj_type } = nodeRes.data.node;
  console.log(`📄 文档类型: ${obj_type}, obj_token: ${obj_token}`);

  if (obj_type !== "sheet") {
    throw new Error(
      `Wiki 节点类型为 "${obj_type}"，期望 "sheet"（电子表格）。` +
        "请确保 Wiki 页面关联的是电子表格文档。"
    );
  }

  if (!obj_token) {
    throw new Error("obj_token 为空");
  }

  const spreadsheetToken = obj_token;

  // 步骤 2: 获取工作表列表
  console.log("📋 正在获取工作表列表...");
  const sheetRes = await client.sheets.v3.spreadsheetSheet.query({
    path: { spreadsheet_token: spreadsheetToken },
  });

  const sheets = sheetRes.data?.sheets;
  if (!sheets || sheets.length === 0) {
    throw new Error("未找到任何工作表");
  }

  const firstSheet = sheets[0];
  if (!firstSheet?.sheet_id) {
    throw new Error("工作表缺少 sheet_id");
  }

  const sheetId = firstSheet.sheet_id;
  console.log(`📊 使用工作表: ${firstSheet.title} (${sheetId})`);

  // 步骤 3: 读取工作表全部数据
  console.log("📖 正在读取表格数据...");
  const dataRes: SheetValuesResponse = await client.request({
    method: "GET",
    url: `/open-apis/sheets/v2/spreadsheets/${spreadsheetToken}/values/${sheetId}`,
    params: {
      valueRenderOption: "ToString",
    },
  });

  const values = dataRes?.data?.valueRange?.values;
  if (!values || values.length === 0) {
    throw new Error("表格数据为空");
  }

  console.log(`✅ 读取到 ${values.length} 行数据`);

  // 将所有值统一转成字符串
  return values.map((row) =>
    (row || []).map((cell) => {
      if (cell === null || cell === undefined) {
        return "";
      }
      return String(cell).trim();
    })
  );
}

// ============================================================
// 数据解析（与 Excel 版相同的表格结构约定）
// ============================================================

type ParsedRoles = {
  roleValues: string[];
  roleLabels: string[];
  roleToPermissions: Record<string, string[]>;
};

/**
 * 从表头行解析角色列信息
 */
function parseRoleColumns(labelRow: string[]) {
  const roleLabels: string[] = [];
  const roleColumns: number[] = [];

  // 从 E 列（index 4）开始读取角色信息
  for (let col = 4; col < labelRow.length; col++) {
    const label = labelRow[col];
    if (label) {
      roleLabels.push(label);
      roleColumns.push(col);
    }
  }

  return { roleLabels, roleColumns };
}

/**
 * 从数据行构建角色到权限的映射
 */
function buildPermissionsMap(
  rows: string[][],
  roleColumns: number[],
  roleValues: string[]
): Record<string, string[]> {
  const roleToPermissions: Record<string, string[]> = {};
  for (const role of roleValues) {
    roleToPermissions[role] = [];
  }

  // 从第4行（index 3）开始遍历，读取权限
  for (let rowIndex = 3; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex] ?? [];

    // D列（index 3）是权限标识
    const permission = row[3];
    if (!permission) {
      continue;
    }

    // 检查每个角色列是否有 ✅
    for (const [index, col] of roleColumns.entries()) {
      const value = row[col] ?? "";
      if (value === "✅") {
        roleToPermissions[roleValues[index]].push(permission);
      }
    }
  }

  return roleToPermissions;
}

/**
 * 从二维数组解析角色权限数据
 *
 * 表格格式约定：
 * - 第1行（index 0）：表头标题行（"角色" 等合并单元格）
 * - 第2行（index 1）E列开始：角色的 label（中文名）
 * - 第3行（index 2）E列开始：角色的 value（英文常量）
 * - 第4行（index 3）开始 D列：权限标识
 * - ✅ 表示该角色拥有该权限
 */
function parseRolePermissions(rows: string[][]): ParsedRoles {
  const labelRow = rows[1] ?? [];
  const valueRow = rows[2] ?? [];

  const { roleLabels, roleColumns } = parseRoleColumns(labelRow);

  // 读取角色 value
  const roleValues: string[] = [];
  for (const col of roleColumns) {
    roleValues.push(valueRow[col] ?? "");
  }

  console.log("✅ 发现角色:", roleValues);
  console.log("✅ 角色标签:", roleLabels);

  // 构建角色到权限的映射
  const roleToPermissions = buildPermissionsMap(rows, roleColumns, roleValues);

  console.log("✅ 权限映射构建完成");

  return {
    roleValues,
    roleLabels,
    roleToPermissions,
  };
}

// ============================================================
// 代码生成
// ============================================================

/**
 * 生成 TypeScript 代码
 */
function generateTypeScriptCode(input: ParsedRoles): string {
  const { roleValues, roleLabels, roleToPermissions } = input;

  const roleConstEntries = roleValues
    .map((role) => `  ${role}: "${role}",`)
    .join("\n");

  const rolesArray = roleValues
    .map(
      (value, index) =>
        `  { value: '${value}', label: '${roleLabels[index]}' },`
    )
    .join("\n");

  const permissionsMap = roleValues
    .map((role) => {
      const permissions = roleToPermissions[role];
      if (permissions.length === 0) {
        return `  [Role.${role}]: [],`;
      }

      const formattedPermissions = permissions
        .map((p) => `    '${p}',`)
        .join("\n");
      return `  [Role.${role}]: [\n${formattedPermissions}\n  ],`;
    })
    .join("\n");

  // 收集所有权限并生成 P 对象
  const allPermissions = new Set<string>();
  for (const permissions of Object.values(roleToPermissions)) {
    for (const p of permissions) {
      allPermissions.add(p);
    }
  }

  const pObject = generatePermissionObject(Array.from(allPermissions));

  return `// 此文件由 tools/codegen/generate-role.ts 自动生成
// 请勿手动修改，修改请编辑飞书角色权限表后重新生成
// 数据源: ${FEISHU_WIKI_URL}

export type RoleType = {
  value: string;
  label: string;
};

export const Role = {
${roleConstEntries}
} as const;

export type Role = (typeof Role)[keyof typeof Role];

export const Roles: RoleType[] = [
${rolesArray}
];

export const RoleToPermissions: Record<string, string[]> = {
${permissionsMap}
};

export const P = ${pObject};
`;
}

/**
 * 从权限列表生成嵌套的权限对象
 * 例如：'overview:view' => { overview: { view: 'overview:view' } }
 */
function generatePermissionObject(permissions: string[]): string {
  const tree: Record<string, unknown> = {};

  for (const permission of permissions) {
    const parts = permission.split(":");
    let current: Record<string, unknown> = tree;

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (i === parts.length - 1) {
        // 叶子节点，直接赋值字符串
        current[part] = permission;
      } else {
        // 中间节点，创建对象
        if (!current[part]) {
          current[part] = {};
        }
        current = current[part] as Record<string, unknown>;
      }
    }
  }

  return JSON.stringify(tree, null, 2);
}

// ============================================================
// 主流程
// ============================================================

async function generateRoleFile() {
  // 校验环境变量
  if (!FEISHU_APP_ID) {
    console.error("❌ 请设置环境变量 FEISHU_APP_ID 和 FEISHU_APP_SECRET");
    console.error("");
    console.error("使用方式:");
    console.error(
      "  FEISHU_APP_ID=xxx FEISHU_APP_SECRET=xxx npx tsx tools/codegen/generate-role.ts"
    );
    console.error("");
    console.error("或将它们写入 .env.local 文件后使用 dotenv 加载");
    process.exit(1);
  }
  if (!FEISHU_APP_SECRET) {
    console.error("❌ 请设置环境变量 FEISHU_APP_ID 和 FEISHU_APP_SECRET");
    console.error("");
    console.error("使用方式:");
    console.error(
      "  FEISHU_APP_ID=xxx FEISHU_APP_SECRET=xxx npx tsx tools/codegen/generate-role.ts"
    );
    console.error("");
    console.error("或将它们写入 .env.local 文件后使用 dotenv 加载");
    process.exit(1);
  }

  const outputPath = path.join(
    __dirname,
    "..",
    "..",
    "services",
    "auth",
    "role.ts"
  );

  // 创建飞书客户端
  const client = new Client({
    appId: FEISHU_APP_ID,
    appSecret: FEISHU_APP_SECRET,
    appType: AppType.SelfBuild,
    domain: Domain.Feishu,
  });

  // 从飞书读取表格数据
  const rows = await readFeishuSheet(client, FEISHU_WIKI_URL);

  // 解析角色权限数据
  const parsed = parseRolePermissions(rows);

  // 生成 TypeScript 代码
  const code = generateTypeScriptCode(parsed);

  // 写入文件
  fs.writeFileSync(outputPath, code, "utf-8");
  console.log("✅ 文件已生成:", outputPath);
}

// 执行脚本
generateRoleFile()
  .then(() => {
    console.log("🎉 角色权限文件生成成功！");
    process.exit(0);
  })
  .catch((error) => {
    console.error("❌ 生成失败:", error);
    process.exit(1);
  });
