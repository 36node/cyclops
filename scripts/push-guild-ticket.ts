#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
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

type GuildCommand = {
  cmd: string;
  args: string[];
};

type GuildRunOptions = {
  projectId: string;
  apiUrl?: string;
};

type ParsedTicket = {
  assigneeId?: string;
  body: string;
  level?: number;
  milestoneNo?: number;
  no?: number;
  ownerId?: string;
  parentNo?: number;
  title: string;
  type: string;
};

type CliOptions = {
  apiUrl?: string;
  filePath?: string;
  projectId?: string;
};

const repoRoot = process.cwd();
const configPath = path.join(repoRoot, ".guild", "config.json");
const credentialsPath = path.join(
  homedir(),
  ".config",
  "guild",
  "credentials.json"
);
const defaultGuildApiUrl = "https://api.adventurer-next.36node.com";
const frontmatterPattern = /^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/;
const numberPattern = /^-?\d+(\.\d+)?$/;
const leadingNewlinesPattern = /^\n+/;
const trailingSlashPattern = /\/$/;
const rootTicketTypes = new Set(["IDEA", "BUG"]);
const childTicketTypes = new Set(["STORY", "SUBTASK"]);
const supportedTicketTypes = new Set([...rootTicketTypes, ...childTicketTypes]);

async function main() {
  const cliOptions = parseArgs(process.argv.slice(2));

  if (!cliOptions.filePath) {
    printUsage();
    process.exit(1);
  }

  const config = await readConfig();
  const projectId =
    cliOptions.projectId || process.env.GUILD_PROJECT_ID || config.projectId;

  if (!projectId || projectId === "TODO_PROJECT_ID") {
    throw new Error(
      "Missing Guild project ID. Set .guild/config.json projectId, GUILD_PROJECT_ID, or --project-id."
    );
  }

  const apiUrl =
    cliOptions.apiUrl || process.env.GUILD_API_URL || config.apiUrl;
  const ticket = await readTicketFile(cliOptions.filePath);
  validateTicket(ticket);

  const result = ticket.no
    ? await updateTicket(ticket, { projectId, apiUrl })
    : await createTicket(ticket, { projectId, apiUrl });

  if (rootTicketTypes.has(ticket.type) && ticket.milestoneNo) {
    setMilestone(result.no, ticket.milestoneNo, { projectId, apiUrl });
  }

  if (ticket.level !== undefined) {
    setLevel(result.no, ticket.level, { projectId, apiUrl });
  }

  console.log(
    `${ticket.no ? "Updated" : "Created"} #${result.no} ${result.title}`
  );
}

function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {};
  let index = 0;

  while (index < args.length) {
    const arg = args[index];

    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    }

    if (arg === "--") {
      index += 1;
      continue;
    }

    if (arg === "--project-id") {
      index += 1;
      options.projectId = takeOptionValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg === "--api-url") {
      index += 1;
      options.apiUrl = takeOptionValue(args, index, arg);
      index += 1;
      continue;
    }

    if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    }

    if (options.filePath) {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }

    options.filePath = arg;
    index += 1;
  }

  return options;
}

function takeOptionValue(args: string[], index: number, option: string) {
  const value = args[index];

  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${option}`);
  }

  return value;
}

function printUsage() {
  console.log(`Usage:
  pnpm guild:push-ticket <ticket.md> [--project-id <id>] [--api-url <url>]

Behavior:
  - If frontmatter has no: update that remote ticket.
  - If frontmatter omits no, or no is "draft": create a new ticket.
  - STORY and SUBTASK creation require parentNo.
  - IDEA and BUG creation can use milestoneNo.
  - If frontmatter has level: set it after create/update.`);
}

async function readConfig(): Promise<GuildConfig> {
  if (!existsSync(configPath)) {
    return {};
  }

  const content = await readFile(configPath, "utf8");
  return JSON.parse(content) as GuildConfig;
}

async function readTicketFile(filePath: string): Promise<ParsedTicket> {
  const absolutePath = path.resolve(repoRoot, filePath);
  const raw = await readFile(absolutePath, "utf8");
  const { body, metadata } = parseMarkdown(raw, absolutePath);
  const title = getRequiredString(metadata, "title", absolutePath);
  const type = getRequiredString(metadata, "type", absolutePath).toUpperCase();

  return {
    assigneeId: getOptionalString(metadata, "assigneeId"),
    body: stripGeneratedTitle(body, title),
    level: getOptionalNumber(metadata, "level"),
    milestoneNo: getOptionalNumber(metadata, "milestoneNo"),
    no: getOptionalNumber(metadata, "no"),
    ownerId: getOptionalString(metadata, "ownerId"),
    parentNo: getOptionalNumber(metadata, "parentNo"),
    title,
    type,
  };
}

function parseMarkdown(raw: string, filePath: string) {
  const match = raw.match(frontmatterPattern);

  if (!match) {
    throw new Error(`Missing frontmatter in ${filePath}`);
  }

  return {
    body: match[2],
    metadata: parseFrontmatter(match[1]),
  };
}

function parseFrontmatter(frontmatter: string): Record<string, unknown> {
  const metadata: Record<string, unknown> = {};

  for (const line of frontmatter.split("\n")) {
    if (!line.trim()) {
      continue;
    }

    const separatorIndex = line.indexOf(":");

    if (separatorIndex === -1) {
      throw new Error(`Invalid frontmatter line: ${line}`);
    }

    const key = line.slice(0, separatorIndex).trim();
    const rawValue = line.slice(separatorIndex + 1).trim();
    metadata[key] = parseFrontmatterValue(rawValue);
  }

  return metadata;
}

function parseFrontmatterValue(value: string): unknown {
  if (!value) {
    return "";
  }

  if (value === "true" || value === "false") {
    return value === "true";
  }

  if (numberPattern.test(value)) {
    return Number(value);
  }

  if (value.startsWith('"') || value.startsWith("'")) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }

  return value;
}

function getRequiredString(
  metadata: Record<string, unknown>,
  key: string,
  filePath: string
) {
  const value = metadata[key];

  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing required frontmatter field ${key} in ${filePath}`);
  }

  return value;
}

function getOptionalNumber(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];

  if (value === undefined || value === null || value === "") {
    return;
  }

  if (
    key === "no" &&
    typeof value === "string" &&
    value.toLowerCase() === "draft"
  ) {
    return;
  }

  const numberValue = Number(value);

  if (!Number.isFinite(numberValue)) {
    throw new Error(`Frontmatter field ${key} must be a number`);
  }

  return numberValue;
}

function getOptionalString(metadata: Record<string, unknown>, key: string) {
  const value = metadata[key];

  if (value === undefined || value === null || value === "") {
    return;
  }

  if (typeof value !== "string") {
    throw new Error(`Frontmatter field ${key} must be a string`);
  }

  return value;
}

function stripGeneratedTitle(body: string, title: string) {
  let content = body.trimStart();
  const titleLine = `# ${title}`;

  while (content.startsWith(titleLine)) {
    const rest = content.slice(titleLine.length);

    if (rest && !rest.startsWith("\n")) {
      break;
    }

    content = rest.replace(leadingNewlinesPattern, "");
  }

  return content.trim();
}

function validateTicket(ticket: ParsedTicket) {
  if (!supportedTicketTypes.has(ticket.type)) {
    throw new Error(
      `Unsupported ticket type ${ticket.type}. Expected IDEA, BUG, STORY, or SUBTASK.`
    );
  }

  if (ticket.no) {
    return;
  }

  if (childTicketTypes.has(ticket.type) && !ticket.parentNo) {
    throw new Error(`${ticket.type} creation requires parentNo`);
  }

  if (rootTicketTypes.has(ticket.type) && ticket.parentNo) {
    throw new Error(
      `${ticket.type} must be a root ticket and cannot have parentNo`
    );
  }
}

async function createTicket(ticket: ParsedTicket, options: GuildRunOptions) {
  return parseGuildTicket(
    await runGuildApi("POST", "/tickets", buildTicketPayload(ticket), options)
  );
}

async function updateTicket(ticket: ParsedTicket, options: GuildRunOptions) {
  return parseGuildTicket(
    await runGuildApi(
      "PATCH",
      `/tickets/${ticket.no}`,
      buildTicketPayload(ticket),
      options
    )
  );
}

function buildTicketPayload(ticket: ParsedTicket) {
  return removeUndefinedFields({
    type: ticket.no ? undefined : ticket.type,
    title: ticket.title,
    content: ticket.body,
    parentNo: ticket.no ? undefined : ticket.parentNo,
    milestoneNo:
      ticket.no || !rootTicketTypes.has(ticket.type)
        ? undefined
        : ticket.milestoneNo,
    assigneeId: ticket.assigneeId,
    ownerId: ticket.ownerId,
  });
}

function removeUndefinedFields<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entryValue]) => entryValue !== undefined)
  );
}

function setMilestone(
  ticketNo: number,
  milestoneNo: number,
  options: GuildRunOptions
) {
  runGuild(
    [
      "ticket",
      "set-milestone",
      "--no",
      String(ticketNo),
      "--milestone-no",
      String(milestoneNo),
    ],
    options
  );
}

function setLevel(ticketNo: number, level: number, options: GuildRunOptions) {
  runGuild(
    ["ticket", "set-level", "--no", String(ticketNo), "--level", String(level)],
    options
  );
}

async function runGuildApi(
  method: "POST" | "PATCH",
  apiPath: string,
  payload: Record<string, unknown>,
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

  const response = await fetch(
    `${resolvedApiUrl.replace(
      trailingSlashPattern,
      ""
    )}/projects/${projectId}${apiPath}`,
    {
      method,
      headers: {
        "content-type": "application/json",
        "x-api-key": credentials.apiKey,
      },
      body: JSON.stringify(payload),
    }
  );
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const errorPayload = isRecord(data) ? data : {};
    const code = errorPayload.code || `HTTP_${response.status}`;
    const message = errorPayload.message || response.statusText;

    throw new Error(`${message} (${code})`);
  }

  return data;
}

async function readCredentials(): Promise<GuildCredentials> {
  if (!existsSync(credentialsPath)) {
    return {};
  }

  const content = await readFile(credentialsPath, "utf8");
  return JSON.parse(content) as GuildCredentials;
}

function runGuild(args: string[], { projectId, apiUrl }: GuildRunOptions) {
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

function parseGuildTicket(payload: unknown) {
  const data =
    isRecord(payload) && "data" in payload && isRecord(payload.data)
      ? payload.data
      : payload;

  if (typeof data !== "object" || data === null) {
    throw new Error(
      `Guild API returned unexpected output: ${JSON.stringify(payload)}`
    );
  }

  const ticket = data as { no?: unknown; title?: unknown };
  const no = Number(ticket.no);

  if (!Number.isFinite(no) || typeof ticket.title !== "string") {
    throw new Error(
      `Guild ticket output is missing no or title: ${JSON.stringify(payload)}`
    );
  }

  return { no, title: ticket.title };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
