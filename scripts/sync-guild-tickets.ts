#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

type GuildConfig = {
  projectId?: string;
  apiUrl?: string;
};

type GuildRecord = Record<string, unknown>;

type GuildMilestone = GuildRecord & {
  id?: string;
};

type GuildTicket = GuildRecord & {
  id?: string;
  milestone?: GuildMilestone;
  milestoneId?: string;
  parentId?: string;
  parentNo?: number;
  syncWarning?: string;
};

type GuildCommand = {
  cmd: string;
  args: string[];
};

type GuildRunOptions = {
  projectId: string;
  apiUrl?: string;
};

type GuildSnapshot = {
  milestones: GuildMilestone[];
  tickets: GuildTicket[];
};

const repoRoot = process.cwd();
const guildDir = path.join(repoRoot, ".guild");
const configPath = path.join(guildDir, "config.json");
const ticketsPath = path.join(guildDir, "tickets.json");
const milestonesDir = path.join(guildDir, "milestones");
const unmilestonedDir = path.join(guildDir, "unmilestoned");

async function main() {
  const config = await readConfig();
  const projectId = process.env.GUILD_PROJECT_ID || config.projectId;

  if (!projectId || projectId === "TODO_PROJECT_ID") {
    throw new Error(
      "Missing Guild project ID. Set .guild/config.json projectId or GUILD_PROJECT_ID."
    );
  }

  const apiUrl = process.env.GUILD_API_URL || config.apiUrl;
  const runOptions = { projectId, apiUrl };
  let { milestones, tickets } = fetchGuildSnapshot(runOptions);

  if (refreshParentIdeaMilestones(tickets, runOptions) > 0) {
    ({ milestones, tickets } = fetchGuildSnapshot(runOptions));
  }

  await resetGeneratedTree();
  await writeJson(ticketsPath, {
    syncedAt: new Date().toISOString(),
    projectId,
    milestones,
    tickets,
  });
  await writeTicketTree(tickets);

  console.log(`Synced ${tickets.length} Guild tickets into .guild/`);
}

async function readConfig(): Promise<GuildConfig> {
  if (!existsSync(configPath)) {
    return {};
  }

  const content = await readFile(configPath, "utf8");
  return JSON.parse(content) as GuildConfig;
}

function fetchGuildSnapshot({
  projectId,
  apiUrl,
}: GuildRunOptions): GuildSnapshot {
  const summaries = normalizeTickets(
    parseGuildJson(
      runGuild(["ticket", "list", "--json"], { projectId, apiUrl })
    )
  );
  const milestones = fetchMilestones({ projectId, apiUrl });

  const details: GuildTicket[] = [];
  for (const summary of summaries) {
    const no = getTicketNo(summary);

    if (!no) {
      details.push(summary);
      continue;
    }

    try {
      const detail = parseGuildJson(
        runGuild(["ticket", "get", "--no", String(no)], { projectId, apiUrl })
      );
      details.push(normalizeTicket(detail) || summary);
    } catch (error) {
      details.push({
        ...summary,
        syncWarning: `Failed to fetch ticket detail: ${getErrorMessage(error)}`,
      });
    }
  }

  return {
    milestones: milestones.sort(compareMilestones),
    tickets: enrichTickets(details, milestones).sort(compareTickets),
  };
}

function fetchMilestones({
  projectId,
  apiUrl,
}: GuildRunOptions): GuildMilestone[] {
  try {
    return normalizeMilestones(
      parseGuildJson(
        runGuild(["milestone", "list", "--json"], { projectId, apiUrl })
      )
    );
  } catch (error) {
    console.warn(
      `Warning: failed to fetch milestones: ${getErrorMessage(error)}`
    );
    return [];
  }
}

function enrichTickets(
  tickets: GuildTicket[],
  milestones: GuildMilestone[]
): GuildTicket[] {
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const milestonesById = new Map(
    milestones.map((milestone) => [milestone.id, milestone])
  );

  return tickets.map((ticket) => {
    const parent = ticket.parentId
      ? ticketsById.get(ticket.parentId)
      : undefined;
    const milestone = resolveMilestone(ticket, ticketsById, milestonesById);

    return {
      ...ticket,
      milestone,
      parentNo:
        getParentNo(ticket) || (parent ? getTicketNo(parent) : undefined),
    };
  });
}

function resolveMilestone(
  ticket: GuildTicket,
  ticketsById: Map<string | undefined, GuildTicket>,
  milestonesById: Map<string | undefined, GuildMilestone>,
  seen = new Set<string>()
): GuildMilestone | undefined {
  if (ticket.milestone) {
    return ticket.milestone;
  }

  if (ticket.milestoneId) {
    return milestonesById.get(ticket.milestoneId);
  }

  if (!ticket.parentId || seen.has(ticket.parentId)) {
    return;
  }

  seen.add(ticket.parentId);
  const parent = ticketsById.get(ticket.parentId);

  if (!parent) {
    return;
  }

  return resolveMilestone(parent, ticketsById, milestonesById, seen);
}

function refreshParentIdeaMilestones(
  tickets: GuildTicket[],
  runOptions: GuildRunOptions
) {
  const ticketsByNo = new Map(
    tickets.map((ticket) => [getTicketNo(ticket), ticket])
  );
  const refreshedParentNos = new Set<number>();

  for (const ticket of tickets) {
    const parentNo = getParentNo(ticket);

    if (!parentNo || hasDirectMilestone(ticket)) {
      continue;
    }

    const parent = ticketsByNo.get(parentNo);

    if (!parent || getTicketType(parent) !== "IDEA") {
      continue;
    }

    const milestoneNo = getMilestoneNo(getMilestone(parent));

    if (!milestoneNo || refreshedParentNos.has(parentNo)) {
      continue;
    }

    runGuild(
      [
        "ticket",
        "set-milestone",
        "--no",
        String(parentNo),
        "--milestone-no",
        String(milestoneNo),
      ],
      runOptions
    );
    refreshedParentNos.add(parentNo);
  }

  if (refreshedParentNos.size > 0) {
    console.log(
      `Refreshed milestone inheritance for ${refreshedParentNos.size} parent IDEA ticket(s).`
    );
  }

  return refreshedParentNos.size;
}

function runGuild(
  args: string[],
  { projectId, apiUrl }: GuildRunOptions
): string {
  const globalArgs = ["--project-id", projectId];

  if (apiUrl) {
    globalArgs.push("--api-url", apiUrl);
  }

  const attempts = [
    [...globalArgs, ...args],
    [...args, ...globalArgs],
  ];
  const commands = getGuildCommands();
  const errors: string[] = [];

  for (const command of commands) {
    for (const attemptArgs of attempts) {
      const result = spawnSync(command.cmd, [...command.args, ...attemptArgs], {
        encoding: "utf8",
        env: process.env,
      });
      const spawnError = result.error as NodeJS.ErrnoException | undefined;

      if (result.status === 0) {
        return result.stdout;
      }

      errors.push(
        [
          `${command.cmd} ${[...command.args, ...attemptArgs].join(" ")}`,
          result.stderr?.trim(),
          result.stdout?.trim(),
          spawnError?.message,
        ]
          .filter(Boolean)
          .join("\n")
      );

      if (spawnError?.code === "ENOENT") {
        break;
      }
    }
  }

  throw new Error(errors.join("\n\n"));
}

function getGuildCommands(): GuildCommand[] {
  if (process.env.GUILD_BIN) {
    return [{ cmd: process.env.GUILD_BIN, args: [] }];
  }

  return [
    { cmd: "guild", args: [] },
    { cmd: "npx", args: ["-y", "@adventurer-tech/guild-cli"] },
  ];
}

function parseGuildJson(stdout: string): unknown {
  const trimmed = stdout.trim();

  if (!trimmed) {
    throw new Error("Guild CLI returned empty output.");
  }

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const objectStart = trimmed.indexOf("{");
    const objectEnd = trimmed.lastIndexOf("}");
    const arrayStart = trimmed.indexOf("[");
    const arrayEnd = trimmed.lastIndexOf("]");
    const starts = [objectStart, arrayStart].filter((index) => index >= 0);

    if (starts.length === 0) {
      throw new Error(`Guild CLI did not return JSON: ${trimmed}`);
    }

    const start = Math.min(...starts);
    const end = start === arrayStart ? arrayEnd : objectEnd;
    return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
  }
}

function normalizeTickets(payload: unknown): GuildTicket[] {
  const data = unwrapGuildData(payload);

  if (Array.isArray(data)) {
    return data.map((ticket) => normalizeTicket(ticket)).filter(isDefined);
  }

  if (isRecord(data)) {
    for (const key of ["tickets", "items", "records", "list"]) {
      const value = data[key];

      if (Array.isArray(value)) {
        return value.map((ticket) => normalizeTicket(ticket)).filter(isDefined);
      }
    }

    return Object.values(data)
      .filter(isRecord)
      .map((ticket) => normalizeTicket(ticket))
      .filter(isDefined);
  }

  return [];
}

function normalizeMilestones(payload: unknown): GuildMilestone[] {
  const data = unwrapGuildData(payload);

  if (Array.isArray(data)) {
    return data
      .map((milestone) => normalizeMilestone(milestone))
      .filter(isDefined);
  }

  if (isRecord(data)) {
    for (const key of ["milestones", "items", "records", "list"]) {
      const value = data[key];

      if (Array.isArray(value)) {
        return value
          .map((milestone) => normalizeMilestone(milestone))
          .filter(isDefined);
      }
    }

    return Object.values(data)
      .filter(isRecord)
      .map((milestone) => normalizeMilestone(milestone))
      .filter(isDefined);
  }

  return [];
}

function normalizeTicket(payload: unknown): GuildTicket | undefined {
  const ticket = unwrapGuildData(payload);

  if (!isRecord(ticket)) {
    return;
  }

  return ticket as GuildTicket;
}

function normalizeMilestone(payload: unknown): GuildMilestone | undefined {
  const milestone = unwrapGuildData(payload);

  if (!isRecord(milestone)) {
    return;
  }

  return milestone as GuildMilestone;
}

function unwrapGuildData(payload: unknown): unknown {
  if (isRecord(payload) && payload.ok === true && "data" in payload) {
    return payload.data;
  }

  return payload;
}

async function resetGeneratedTree() {
  for (const generatedPath of [ticketsPath, milestonesDir, unmilestonedDir]) {
    if (existsSync(generatedPath)) {
      rmSync(generatedPath, { force: true, recursive: true });
    }
  }

  await mkdir(milestonesDir, { recursive: true });
  await mkdir(unmilestonedDir, { recursive: true });
}

async function writeTicketTree(tickets: GuildTicket[]) {
  const childrenByParent = new Map<number, GuildTicket[]>();

  for (const ticket of tickets) {
    const parentNo = getParentNo(ticket);

    if (!parentNo) {
      continue;
    }

    const children = childrenByParent.get(parentNo) || [];
    children.push(ticket);
    childrenByParent.set(parentNo, children);
  }

  const roots = tickets.filter((ticket) => !getParentNo(ticket));

  for (const root of roots) {
    const type = getTicketType(root);

    if (type === "IDEA") {
      await writeIdea(root, childrenByParent);
      continue;
    }

    if (type === "BUG") {
      await writeBug(root, childrenByParent);
      continue;
    }

    await writeOrphanTicket(root);
  }
}

async function writeIdea(
  idea: GuildTicket,
  childrenByParent: Map<number, GuildTicket[]>
) {
  const dir = path.join(rootBucketDir(idea), "ideas", ticketDirName(idea));
  await writeMarkdown(path.join(dir, "idea.md"), idea);

  const stories = childrenByParent
    .get(getTicketNo(idea))
    ?.filter((ticket) => getTicketType(ticket) === "STORY");

  for (const story of stories || []) {
    await writeStory(story, path.join(dir, "stories"), childrenByParent);
  }
}

async function writeBug(
  bug: GuildTicket,
  childrenByParent: Map<number, GuildTicket[]>
) {
  const dir = path.join(rootBucketDir(bug), "bugs", ticketDirName(bug));
  await writeMarkdown(path.join(dir, "bug.md"), bug);

  const subtasks = childrenByParent
    .get(getTicketNo(bug))
    ?.filter((ticket) => getTicketType(ticket) === "SUBTASK");

  for (const subtask of subtasks || []) {
    await writeMarkdown(
      path.join(dir, "subtasks", `${ticketDirName(subtask)}.md`),
      subtask
    );
  }
}

async function writeStory(
  story: GuildTicket,
  storiesDir: string,
  childrenByParent: Map<number, GuildTicket[]>
) {
  const dir = path.join(storiesDir, ticketDirName(story));
  await writeMarkdown(path.join(dir, "story.md"), story);

  const subtasks = childrenByParent
    .get(getTicketNo(story))
    ?.filter((ticket) => getTicketType(ticket) === "SUBTASK");

  for (const subtask of subtasks || []) {
    await writeMarkdown(
      path.join(dir, "subtasks", `${ticketDirName(subtask)}.md`),
      subtask
    );
  }
}

async function writeOrphanTicket(ticket: GuildTicket) {
  const type = getTicketType(ticket).toLowerCase() || "ticket";
  await writeMarkdown(
    path.join(
      unmilestonedDir,
      "orphans",
      `${ticketDirName(ticket)}-${type}.md`
    ),
    ticket
  );
}

function rootBucketDir(ticket: GuildTicket) {
  const milestone = getMilestone(ticket);

  if (!milestone) {
    return unmilestonedDir;
  }

  return path.join(milestonesDir, milestoneDirName(milestone));
}

async function writeMarkdown(filePath: string, ticket: GuildTicket) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, renderTicketMarkdown(ticket), "utf8");
}

async function writeJson(filePath: string, data: unknown) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(
    `${filePath}.tmp`,
    `${JSON.stringify(data, null, 2)}\n`,
    "utf8"
  );
  await writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  rmSync(`${filePath}.tmp`, { force: true });
  formatGeneratedJson(filePath);
}

function formatGeneratedJson(filePath: string) {
  const result = spawnSync(
    "pnpm",
    ["exec", "biome", "format", "--write", filePath],
    {
      encoding: "utf8",
      env: process.env,
    }
  );

  if (result.status !== 0) {
    console.warn(
      `Warning: failed to format ${path.relative(repoRoot, filePath)}`
    );
  }
}

function renderTicketMarkdown(ticket: GuildTicket) {
  const metadata = {
    no: getTicketNo(ticket),
    type: getTicketType(ticket),
    title: getTicketTitle(ticket),
    status: getField(ticket, ["status", "state"]),
    stage: getField(ticket, ["stage", "lane"]),
    level: getField(ticket, ["level", "priority"]),
    milestone: getMilestoneName(ticket),
    milestoneNo: getMilestoneNo(getMilestone(ticket)),
    parentNo: getParentNo(ticket),
    url: getField(ticket, ["url", "webUrl", "htmlUrl"]),
    createdAt: getField(ticket, ["createdAt", "created_at"]),
    updatedAt: getField(ticket, ["updatedAt", "updated_at"]),
  };
  const body = getTicketBody(ticket);

  return `---\n${toYaml(metadata)}---\n\n# ${getTicketTitle(ticket)}\n\n${body}\n`;
}

function toYaml(value: GuildRecord, indent = "") {
  return Object.entries(value)
    .filter(([, entryValue]) => entryValue !== undefined && entryValue !== null)
    .map(
      ([key, entryValue]) => `${indent}${key}: ${formatYamlValue(entryValue)}`
    )
    .join("\n")
    .concat("\n");
}

function formatYamlValue(value: unknown) {
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return JSON.stringify(String(value));
}

function compareTickets(left: GuildTicket, right: GuildTicket) {
  return (getTicketNo(left) || 0) - (getTicketNo(right) || 0);
}

function compareMilestones(left: GuildMilestone, right: GuildMilestone) {
  return (getMilestoneNo(left) || 0) - (getMilestoneNo(right) || 0);
}

function milestoneDirName(milestone: GuildMilestone) {
  const no = getMilestoneNo(milestone);
  const title = getMilestoneName({ milestone });

  return `${padNo(no)}-${slugify(title || "milestone")}`;
}

function ticketDirName(ticket: GuildTicket) {
  return `${padNo(getTicketNo(ticket))}-${slugify(getTicketTitle(ticket))}`;
}

function getTicketNo(ticket: GuildRecord) {
  return Number(getField(ticket, ["no", "number", "ticketNo", "ticket_no"]));
}

function getTicketType(ticket: GuildRecord) {
  return String(
    getField(ticket, ["type", "ticketType", "ticket_type"]) || ""
  ).toUpperCase();
}

function getTicketTitle(ticket: GuildRecord) {
  return String(
    getField(ticket, ["title", "name", "summary"]) ||
      `ticket-${getTicketNo(ticket)}`
  );
}

function getTicketBody(ticket: GuildRecord) {
  return String(
    getField(ticket, [
      "content",
      "body",
      "description",
      "markdown",
      "detail",
    ]) || ""
  ).trim();
}

function getParentNo(ticket: GuildRecord) {
  const parent = getField(ticket, ["parentNo", "parent_no", "parentTicketNo"]);

  if (parent) {
    return Number(parent);
  }

  const parentTicket = getField(ticket, ["parent", "parentTicket"]);
  return isRecord(parentTicket) ? getTicketNo(parentTicket) : undefined;
}

function getMilestone(ticket: GuildRecord): GuildMilestone | undefined {
  const milestone = getField(ticket, ["milestone"]);
  return isRecord(milestone) ? (milestone as GuildMilestone) : undefined;
}

function hasDirectMilestone(ticket: GuildTicket) {
  return Boolean(ticket.milestoneId);
}

function getMilestoneNo(milestone: GuildMilestone | undefined) {
  if (!milestone) {
    return;
  }

  return Number(
    getField(milestone, ["no", "number", "milestoneNo", "milestone_no"])
  );
}

function getMilestoneName(ticket: GuildRecord) {
  const milestone = getMilestone(ticket);

  if (!milestone) {
    return;
  }

  return String(
    getField(milestone, ["title", "name"]) ||
      `milestone-${getMilestoneNo(milestone)}`
  );
}

function getField(object: GuildRecord | undefined, keys: string[]) {
  for (const key of keys) {
    if (
      object?.[key] !== undefined &&
      object[key] !== null &&
      object[key] !== ""
    ) {
      return object[key];
    }
  }

  return;
}

function padNo(no: number | undefined) {
  const numericNo = Number(no);

  if (!Number.isFinite(numericNo)) {
    return "000";
  }

  return String(numericNo).padStart(3, "0");
}

function slugify(value: unknown) {
  const slug = String(value)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{Mark}+/gu, "")
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return slug || "untitled";
}

function isRecord(value: unknown): value is GuildRecord {
  return typeof value === "object" && value !== null;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

main().catch((error: unknown) => {
  console.error(getErrorMessage(error));
  process.exit(1);
});
