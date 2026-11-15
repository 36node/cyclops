#!/usr/bin/env node
/** biome-ignore-all lint/nursery/useMaxParams: vibe coding generated */
/** biome-ignore-all lint/style/noNestedTernary: vibe coding generated */
/** biome-ignore-all lint/performance/useTopLevelRegex: vibe coding generated */
/** biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: vibe coding generated */

import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import process from "node:process";

type GuildConfig = {
  projectId?: string;
  apiUrl?: string;
};

type GuildCredentials = {
  apiKey?: string;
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

type GuildRunOptions = {
  projectId: string;
  apiUrl?: string;
};

type GuildApiQuery = Record<string, boolean | number | string | undefined>;

type GuildSnapshot = {
  milestones: GuildMilestone[];
  tickets: GuildTicket[];
};

type PullOptions = {
  milestoneNo?: number;
};

const repoRoot = process.cwd();
const guildDir = path.join(repoRoot, ".guild");
const configPath = path.join(guildDir, "config.json");
const credentialsPath = path.join(
  homedir(),
  ".config",
  "guild",
  "credentials.json"
);
const ticketsPath = path.join(guildDir, "tickets.json");
const milestonesDir = path.join(guildDir, "milestones");
const unmilestonedDir = path.join(guildDir, "unmilestoned");
const listPageSize = 100;
const guildRequestTimeoutMs = 30_000;
const defaultGuildApiUrl = "https://api.adventurer-next.36node.com";
const trailingSlashPattern = /\/$/;
const storyStatusShards = ["OPEN", "CLOSED"] as const;

async function main() {
  const pullOptions = parsePullOptions(process.argv.slice(2));
  const config = await readConfig();
  const projectId = process.env.GUILD_PROJECT_ID || config.projectId;

  if (!projectId || projectId === "TODO_PROJECT_ID") {
    throw new Error(
      "Missing Guild project ID. Set .guild/config.json projectId or GUILD_PROJECT_ID."
    );
  }

  const apiUrl = process.env.GUILD_API_URL || config.apiUrl;
  const runOptions = { projectId, apiUrl };

  logProgress(`Starting sync for ${describePullTarget(pullOptions)}`);
  const { milestones, tickets } = await fetchGuildSnapshot(
    runOptions,
    pullOptions
  );

  if (pullOptions.milestoneNo === undefined) {
    logProgress("Resetting generated Guild tree");
    await resetGeneratedTree();
    logProgress("Writing .guild/tickets.json");
    await writeJson(ticketsPath, {
      syncedAt: new Date().toISOString(),
      projectId,
      milestones,
      tickets,
    });
  } else {
    logProgress("Resetting scoped generated Guild tree");
    await resetScopedTree(pullOptions.milestoneNo, milestones);
  }

  logProgress(`Writing markdown tree for ${tickets.length} ticket(s)`);
  await writeTicketTree(tickets);

  console.log(
    `Synced ${tickets.length} Guild tickets into ${describePullTarget(pullOptions)}`
  );
}

function parsePullOptions(args: string[]): PullOptions {
  const options: PullOptions = {};

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === "--") {
      continue;
    }

    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }

    if (arg === "--milestone-no" || arg === "--milestone" || arg === "-m") {
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error(`${arg} requires a milestone number.`);
      }
      options.milestoneNo = parseMilestoneNo(value);
      index += 1;
      continue;
    }

    if (arg.startsWith("--milestone-no=")) {
      options.milestoneNo = parseMilestoneNo(
        arg.slice("--milestone-no=".length)
      );
      continue;
    }

    if (arg.startsWith("--milestone=")) {
      options.milestoneNo = parseMilestoneNo(arg.slice("--milestone=".length));
      continue;
    }

    if (/^-?\d+$/.test(arg)) {
      options.milestoneNo = parseMilestoneNo(arg);
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function parseMilestoneNo(value: string) {
  const milestoneNo = Number(value);

  if (!Number.isInteger(milestoneNo)) {
    throw new Error(`Invalid milestone number: ${value}`);
  }

  if (milestoneNo < -1) {
    throw new Error("Milestone number must be -1 or greater.");
  }

  return milestoneNo;
}

function printUsage() {
  console.log(`Usage:
  pnpm guild:pull
  pnpm guild:pull -- --milestone-no <no>
  pnpm guild:pull -- <no>

Options:
  --milestone-no, --milestone, -m  Only sync tickets under one milestone.
  -1                              Sync unmilestoned tickets.
`);
}

function describePullTarget(options: PullOptions) {
  if (options.milestoneNo === undefined) {
    return ".guild/";
  }

  if (options.milestoneNo === -1) {
    return ".guild/unmilestoned/";
  }

  return `.guild/milestones/#${options.milestoneNo}/`;
}

async function readConfig(): Promise<GuildConfig> {
  if (!existsSync(configPath)) {
    return {};
  }

  const content = await readFile(configPath, "utf8");
  return JSON.parse(content) as GuildConfig;
}

async function fetchGuildSnapshot(
  runOptions: GuildRunOptions,
  pullOptions: PullOptions = {}
): Promise<GuildSnapshot> {
  const milestones = await fetchMilestones(runOptions);
  const ticketSummaries = await fetchAllTicketSummaries(runOptions);
  const allTickets = enrichTickets(ticketSummaries, milestones);
  const allTicketsByNo = new Map<number, GuildTicket>();
  const childrenByParent = buildChildrenByParent(allTickets);
  const ticketsByNo = new Map<number, GuildTicket>();

  for (const ticket of allTickets) {
    addTicket(allTicketsByNo, ticket);
  }

  if (pullOptions.milestoneNo !== -1) {
    const milestonesToSync =
      pullOptions.milestoneNo === undefined
        ? milestones
        : milestones.filter(
            (milestone) => getMilestoneNo(milestone) === pullOptions.milestoneNo
          );

    if (
      pullOptions.milestoneNo !== undefined &&
      milestonesToSync.length === 0
    ) {
      throw new Error(`Milestone #${pullOptions.milestoneNo} was not found.`);
    }

    for (const milestone of milestonesToSync) {
      collectMilestoneTickets(
        milestone,
        allTickets,
        childrenByParent,
        ticketsByNo
      );
    }
  }

  if (pullOptions.milestoneNo === undefined || pullOptions.milestoneNo === -1) {
    collectUnmilestonedTickets(
      allTickets,
      allTicketsByNo,
      childrenByParent,
      ticketsByNo
    );
  }

  const details = await fetchTicketDetails(
    Array.from(ticketsByNo.values()).sort(compareTickets),
    runOptions
  );

  return {
    milestones: milestones.sort(compareMilestones),
    tickets: enrichTickets(details, milestones).sort(compareTickets),
  };
}

async function fetchMilestones(
  runOptions: GuildRunOptions
): Promise<GuildMilestone[]> {
  const milestonesByNo = new Map<number, GuildMilestone>();
  let page = 0;

  while (true) {
    logProgress(`Fetching milestones page ${page}`);
    const payload = await runGuildApiGet(
      "/milestones",
      { page, size: listPageSize },
      runOptions
    );
    const pageItems = normalizeMilestones(payload);
    logProgress(
      `Fetched ${pageItems.length} milestone record(s) from page ${page}`
    );
    const newCount = addUniqueMilestones(milestonesByNo, pageItems);

    if (shouldStopPagination(pageItems.length, newCount, "milestones", page)) {
      break;
    }

    page += 1;
  }

  return Array.from(milestonesByNo.values());
}

async function fetchAllTicketSummaries(runOptions: GuildRunOptions) {
  const ticketsByNo = new Map<number, GuildTicket>();
  const roots = await fetchTickets(
    { hasNoParent: true },
    "root ticket summaries",
    runOptions
  );

  for (const ticket of roots) {
    addTicket(ticketsByNo, ticket);
  }

  logProgress(`Collected ${roots.length} root ticket summary record(s)`);

  const sampleParentNo = roots
    .filter((ticket) => getTicketType(ticket) === "IDEA")
    .map((ticket) => getTicketNo(ticket))
    .find((no) => Number.isFinite(no));

  if (
    sampleParentNo !== undefined &&
    (await isParentNoFilterAvailable(runOptions, sampleParentNo))
  ) {
    await fetchTicketTreeSummaries(roots, ticketsByNo, runOptions);
  } else {
    logProgress(
      "parentNo filter unavailable on API; fetching STORY/SUBTASK via type/status shards"
    );
    await supplementStoryAndSubtaskSummaries(ticketsByNo, runOptions);
  }

  const tickets = Array.from(ticketsByNo.values()).sort(compareTickets);
  logProgress(`Collected ${tickets.length} ticket summary record(s)`);

  return tickets;
}

async function fetchTicketTreeSummaries(
  roots: GuildTicket[],
  ticketsByNo: Map<number, GuildTicket>,
  runOptions: GuildRunOptions
) {
  for (const root of roots) {
    if (getTicketType(root) !== "IDEA") {
      continue;
    }

    const parentNo = getTicketNo(root);

    if (!Number.isFinite(parentNo)) {
      continue;
    }

    const stories = await fetchTickets(
      { parentNo, type: "STORY" },
      `STORY summaries for IDEA #${parentNo}`,
      runOptions
    );

    for (const ticket of stories) {
      addTicket(ticketsByNo, ticket);
    }
  }

  for (const ticket of Array.from(ticketsByNo.values())) {
    const type = getTicketType(ticket);

    if (type !== "STORY" && type !== "BUG") {
      continue;
    }

    const parentNo = getTicketNo(ticket);

    if (!Number.isFinite(parentNo)) {
      continue;
    }

    const subtasks = await fetchTickets(
      { parentNo, type: "SUBTASK" },
      `SUBTASK summaries for ${type} #${parentNo}`,
      runOptions
    );

    for (const subtask of subtasks) {
      addTicket(ticketsByNo, subtask);
    }
  }
}

async function supplementStoryAndSubtaskSummaries(
  ticketsByNo: Map<number, GuildTicket>,
  runOptions: GuildRunOptions
) {
  for (const status of storyStatusShards) {
    const stories = await fetchTickets(
      { type: "STORY", status },
      `${status} STORY summaries`,
      runOptions
    );

    for (const ticket of stories) {
      addTicket(ticketsByNo, ticket);
    }
  }

  const subtasks = await fetchTickets(
    { type: "SUBTASK" },
    "SUBTASK summaries",
    runOptions
  );

  for (const ticket of subtasks) {
    addTicket(ticketsByNo, ticket);
  }
}

async function isParentNoFilterAvailable(
  runOptions: GuildRunOptions,
  parentNo: number
) {
  try {
    await runGuildApiGet("/tickets", { parentNo, type: "STORY" }, runOptions);
    return true;
  } catch (error) {
    logProgress(
      `parentNo filter probe failed for IDEA #${parentNo}: ${getErrorMessage(error)}`
    );
    return false;
  }
}

async function fetchTickets(
  query: GuildApiQuery,
  label: string,
  runOptions: GuildRunOptions
) {
  logProgress(`Fetching ${label}`);
  const payload = await runGuildApiGet("/tickets", query, runOptions);
  const tickets = normalizeTickets(payload);
  logProgress(`Fetched ${tickets.length} ticket record(s) for ${label}`);

  return tickets;
}

function collectMilestoneTickets(
  milestone: GuildMilestone,
  allTickets: GuildTicket[],
  childrenByParent: Map<number, GuildTicket[]>,
  ticketsByNo: Map<number, GuildTicket>
) {
  const milestoneNo = getMilestoneNo(milestone);

  if (!milestoneNo) {
    return;
  }

  logProgress(`Collecting milestone #${milestoneNo}`);
  const roots = allTickets.filter(
    (ticket) =>
      !getParentNo(ticket) &&
      ["IDEA", "BUG"].includes(getTicketType(ticket)) &&
      ticketMatchesMilestone(ticket, milestone)
  );
  logProgress(
    `Found ${roots.length} root ticket(s) for milestone #${milestoneNo}`
  );

  for (const root of roots) {
    collectTicketTree(root, ticketsByNo, childrenByParent);
  }
}

function collectUnmilestonedTickets(
  allTickets: GuildTicket[],
  allTicketsByNo: Map<number, GuildTicket>,
  childrenByParent: Map<number, GuildTicket[]>,
  ticketsByNo: Map<number, GuildTicket>
) {
  logProgress("Collecting unmilestoned tickets");
  const roots = allTickets.filter(
    (ticket) =>
      !getParentNo(ticket) &&
      ["IDEA", "BUG"].includes(getTicketType(ticket)) &&
      !getTicketMilestoneId(ticket)
  );
  logProgress(`Found ${roots.length} unmilestoned root ticket(s)`);

  for (const root of roots) {
    collectTicketTree(root, ticketsByNo, childrenByParent);
  }

  const orphanCandidates = allTickets.filter((ticket) =>
    ["STORY", "SUBTASK"].includes(getTicketType(ticket))
  );

  for (const orphan of orphanCandidates) {
    const no = getTicketNo(orphan);
    const parentNo = getParentNo(orphan);

    if (
      !Number.isFinite(no) ||
      ticketsByNo.has(no) ||
      getTicketMilestoneId(orphan)
    ) {
      continue;
    }

    if (parentNo && allTicketsByNo.has(parentNo)) {
      continue;
    }

    addTicket(ticketsByNo, orphan);
    collectTicketTree(orphan, ticketsByNo, childrenByParent);
  }
}

function collectTicketTree(
  ticket: GuildTicket,
  ticketsByNo: Map<number, GuildTicket>,
  childrenByParent: Map<number, GuildTicket[]>
) {
  const parentNo = getTicketNo(ticket);
  const parentType = getTicketType(ticket);
  addTicket(ticketsByNo, ticket);

  const childTypes =
    parentType === "IDEA"
      ? ["STORY"]
      : parentType === "STORY" || parentType === "BUG"
        ? ["SUBTASK"]
        : [];

  if (!Number.isFinite(parentNo) || childTypes.length === 0) {
    return;
  }

  for (const child of childrenByParent.get(parentNo) || []) {
    if (!childTypes.includes(getTicketType(child))) {
      continue;
    }

    collectTicketTree(child, ticketsByNo, childrenByParent);
  }
}

function addUniqueMilestones(
  milestonesByNo: Map<number, GuildMilestone>,
  pageItems: GuildMilestone[]
) {
  let newCount = 0;

  for (const milestone of pageItems) {
    const no = getMilestoneNo(milestone);

    if (!Number.isFinite(no) || milestonesByNo.has(no)) {
      continue;
    }

    milestonesByNo.set(no, milestone);
    newCount += 1;
  }

  return newCount;
}

function shouldStopPagination(
  pageSize: number,
  newCount: number,
  label: string,
  page: number
) {
  if (pageSize === 0) {
    return true;
  }

  if (newCount === 0) {
    logProgress(
      `Stopping ${label} pagination: API returned ${pageSize} duplicate record(s) on page ${page}`
    );
    return true;
  }

  if (pageSize < listPageSize) {
    return true;
  }

  return false;
}

async function fetchTicketDetails(
  summaries: GuildTicket[],
  runOptions: GuildRunOptions
) {
  const details: GuildTicket[] = [];

  logProgress(`Fetching details for ${summaries.length} ticket candidate(s)`);
  for (const [index, summary] of summaries.entries()) {
    const no = getTicketNo(summary);
    const progressPrefix = `[${index + 1}/${summaries.length}]`;

    if (!Number.isFinite(no)) {
      logProgress(`${progressPrefix} Keeping ticket without no from summary`);
      details.push(summary);
      continue;
    }

    try {
      logProgress(`${progressPrefix} Fetching ticket #${no}`);
      const detail = normalizeTicket(
        await runGuildApiGet(`/tickets/${no}`, {}, runOptions)
      );
      details.push(detail || summary);
    } catch (error) {
      logProgress(
        `${progressPrefix} Failed to fetch ticket #${no}: ${getErrorMessage(error)}`
      );
      details.push({
        ...summary,
        syncWarning: `Failed to fetch ticket detail: ${getErrorMessage(error)}`,
      });
    }
  }

  return details;
}

function addTicket(ticketsByNo: Map<number, GuildTicket>, ticket: GuildTicket) {
  const no = getTicketNo(ticket);

  if (!Number.isFinite(no)) {
    return;
  }

  ticketsByNo.set(no, {
    ...ticketsByNo.get(no),
    ...ticket,
  });
}

function buildChildrenByParent(tickets: GuildTicket[]) {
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

  return childrenByParent;
}

function ticketMatchesMilestone(
  ticket: GuildTicket,
  milestone: GuildMilestone
) {
  const ticketMilestoneId = getTicketMilestoneId(ticket);
  const milestoneNo = getMilestoneNo(milestone);

  if (ticketMilestoneId && ticketMilestoneId === milestone.id) {
    return true;
  }

  return getMilestoneNo(getMilestone(ticket)) === milestoneNo;
}

function getTicketMilestoneId(ticket: GuildRecord) {
  const milestoneId = getField(ticket, ["milestoneId", "milestone_id"]);
  return typeof milestoneId === "string" ? milestoneId : undefined;
}

async function runGuildApiGet(
  apiPath: string,
  query: GuildApiQuery,
  { projectId, apiUrl }: GuildRunOptions
) {
  const credentials = await readCredentials();
  const resolvedApiUrl =
    apiUrl ||
    credentials.apiUrl ||
    process.env.GUILD_API_URL ||
    defaultGuildApiUrl;

  if (!credentials.apiKey) {
    throw new Error("Not logged in: run guild auth login first.");
  }

  const requestUrl = guildApiUrl(resolvedApiUrl, projectId, apiPath, query);

  try {
    const response = await fetch(requestUrl, {
      headers: {
        "content-type": "application/json",
        "x-api-key": credentials.apiKey,
      },
      signal: AbortSignal.timeout(guildRequestTimeoutMs),
    });
    const text = await response.text();
    const data = text ? parseGuildApiJson(text, requestUrl) : null;

    if (!response.ok) {
      const errorPayload = isRecord(data) ? data : {};
      const code = errorPayload.code || `HTTP_${response.status}`;
      const message = errorPayload.message || response.statusText;

      throw new Error(`${message} (${code}) while GET ${requestUrl}`);
    }

    return data;
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new Error(
        `Guild API request timed out after ${guildRequestTimeoutMs}ms while GET ${requestUrl}`
      );
    }

    throw error;
  }
}

async function readCredentials(): Promise<GuildCredentials> {
  if (!existsSync(credentialsPath)) {
    return {};
  }

  const content = await readFile(credentialsPath, "utf8");
  return JSON.parse(content) as GuildCredentials;
}

function guildApiUrl(
  apiUrl: string,
  projectId: string,
  apiPath: string,
  query: GuildApiQuery
) {
  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      searchParams.set(key, String(value));
    }
  }

  const queryString = searchParams.toString();
  const url = `${apiUrl.replace(
    trailingSlashPattern,
    ""
  )}/projects/${projectId}${apiPath}`;

  return queryString ? `${url}?${queryString}` : url;
}

function parseGuildApiJson(text: string, requestUrl: string) {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`Guild API did not return JSON while GET ${requestUrl}`);
  }
}

function isTimeoutError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}

function enrichTickets(
  tickets: GuildTicket[],
  milestones: GuildMilestone[]
): GuildTicket[] {
  const ticketsById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const ticketsByNo = new Map(
    tickets.map((ticket) => [getTicketNo(ticket), ticket])
  );
  const milestonesById = new Map(
    milestones.map((milestone) => [milestone.id, milestone])
  );

  return tickets.map((ticket) => {
    const parentNo = getParentNo(ticket);
    const parent = ticket.parentId
      ? ticketsById.get(ticket.parentId)
      : parentNo === undefined
        ? undefined
        : ticketsByNo.get(parentNo);
    const milestone = resolveMilestone(
      ticket,
      ticketsById,
      ticketsByNo,
      milestonesById
    );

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
  ticketsByNo: Map<number, GuildTicket>,
  milestonesById: Map<string | undefined, GuildMilestone>,
  seen = new Set<string>()
): GuildMilestone | undefined {
  if (ticket.milestone) {
    return ticket.milestone;
  }

  if (ticket.milestoneId) {
    return milestonesById.get(ticket.milestoneId);
  }

  const parentId = ticket.parentId;
  const parentNo = getParentNo(ticket);
  const seenKey = parentId || (parentNo ? `no:${parentNo}` : undefined);

  if (!seenKey || seen.has(seenKey)) {
    return;
  }

  seen.add(seenKey);
  const parent = parentId
    ? ticketsById.get(parentId)
    : parentNo === undefined
      ? undefined
      : ticketsByNo.get(parentNo);

  if (!parent) {
    return;
  }

  return resolveMilestone(
    parent,
    ticketsById,
    ticketsByNo,
    milestonesById,
    seen
  );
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

async function resetScopedTree(
  milestoneNo: number,
  milestones: GuildMilestone[]
) {
  if (milestoneNo === -1) {
    if (existsSync(unmilestonedDir)) {
      rmSync(unmilestonedDir, { force: true, recursive: true });
    }
    await mkdir(unmilestonedDir, { recursive: true });
    return;
  }

  const milestone = milestones.find(
    (item) => getMilestoneNo(item) === milestoneNo
  );

  if (!milestone) {
    throw new Error(`Milestone #${milestoneNo} was not found.`);
  }

  const milestoneDir = path.join(milestonesDir, milestoneDirName(milestone));

  if (existsSync(milestoneDir)) {
    rmSync(milestoneDir, { force: true, recursive: true });
  }
  await mkdir(milestonesDir, { recursive: true });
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

  for (const [index, root] of roots.entries()) {
    logProgress(
      `[${index + 1}/${roots.length}] Writing ${getTicketType(root) || "ticket"} #${getTicketNo(root)}`
    );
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
    assigneeId: getField(ticket, ["assigneeId", "assignee_id"]),
    ownerId: getField(ticket, ["ownerId", "owner_id"]),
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

function logProgress(message: string) {
  console.error(`[guild:pull] ${message}`);
}

main().catch((error: unknown) => {
  console.error(getErrorMessage(error));
  process.exit(1);
});
