import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import { db } from "../db";
import {
  buildToken,
  findApplicationIdByHookToken,
  getOrCreateApplicationHook,
  parseHookToken,
  regenerateApplicationHook,
} from "./token";

const createdApplicationIds = new Set<string>();

function createApplicationId(label: string) {
  return `test-${label}-${randomUUID()}`;
}

async function createApplication(label: string) {
  const applicationId = createApplicationId(label);
  createdApplicationIds.add(applicationId);

  await db.application.create({
    data: {
      id: applicationId,
      name: `Test ${label}`,
      namespace: "default",
      playbook: {
        image: "example/app",
        inventory: "hosts.ini",
        site: applicationId,
        tag: "latest",
      },
      services: [],
    },
  });

  return applicationId;
}

function replaceTokenSecret(token: string, secret: string) {
  const parsed = parseHookToken(token);
  if (!parsed) {
    throw new Error("Expected a parseable token");
  }
  return buildToken(parsed.applicationId, secret);
}

afterEach(async () => {
  const ids = [...createdApplicationIds];
  createdApplicationIds.clear();
  if (ids.length === 0) {
    return;
  }

  await db.applicationHook.deleteMany({
    where: { applicationId: { in: ids } },
  });
  await db.application.deleteMany({ where: { id: { in: ids } } });
});

describe("application hook token persistence", () => {
  it("creates encrypted hook rows and returns stable tokens", async () => {
    const applicationId = await createApplication("stable");

    const first = await getOrCreateApplicationHook(applicationId);
    const second = await getOrCreateApplicationHook(applicationId);
    const parsed = parseHookToken(first.token);
    const row = await db.applicationHook.findUniqueOrThrow({
      where: { applicationId },
    });

    expect(second).toEqual(first);
    expect(parsed).toMatchObject({ applicationId });
    expect("token" in row).toBe(false);
    expect(row.encryptedSecret).not.toContain(first.token);
    expect(row.encryptedSecret).not.toContain(parsed?.secret);
    expect(row.tokenNonce).not.toContain(parsed?.secret);
    expect(row.tokenTag).not.toContain(parsed?.secret);
    expect(await findApplicationIdByHookToken(first.token)).toBe(applicationId);
  });

  it("regenerates hooks and invalidates old tokens", async () => {
    const applicationId = await createApplication("regenerate");

    const oldHook = await getOrCreateApplicationHook(applicationId);
    const oldRow = await db.applicationHook.findUniqueOrThrow({
      where: { applicationId },
    });
    const newHook = await regenerateApplicationHook(applicationId);
    const newRow = await db.applicationHook.findUniqueOrThrow({
      where: { applicationId },
    });

    expect(newHook.token).not.toBe(oldHook.token);
    expect(newRow.tokenNonce).not.toBe(oldRow.tokenNonce);
    expect(await findApplicationIdByHookToken(oldHook.token)).toBeNull();
    expect(await findApplicationIdByHookToken(newHook.token)).toBe(
      applicationId
    );
  });

  it("rejects malformed and tampered tokens", async () => {
    const applicationId = await createApplication("tamper");
    const otherApplicationId = await createApplication("tamper-other");

    const hook = await getOrCreateApplicationHook(applicationId);
    const otherHook = await getOrCreateApplicationHook(otherApplicationId);
    const parsed = parseHookToken(hook.token);
    if (!parsed) {
      throw new Error("Expected a parseable token");
    }

    expect(await findApplicationIdByHookToken("not-a-hook-token")).toBeNull();
    expect(
      await findApplicationIdByHookToken(
        replaceTokenSecret(hook.token, "0".repeat(64))
      )
    ).toBeNull();
    expect(
      await findApplicationIdByHookToken(
        buildToken(otherApplicationId, parsed.secret)
      )
    ).toBeNull();

    const otherParsed = parseHookToken(otherHook.token);
    expect(otherParsed?.applicationId).toBe(otherApplicationId);
  });

  it("rejects encrypted data moved between application rows", async () => {
    const sourceApplicationId = await createApplication("source");
    const targetApplicationId = await createApplication("target");

    const sourceHook = await getOrCreateApplicationHook(sourceApplicationId);
    const targetHook = await getOrCreateApplicationHook(targetApplicationId);
    const sourceRow = await db.applicationHook.findUniqueOrThrow({
      where: { applicationId: sourceApplicationId },
    });

    await db.applicationHook.update({
      data: {
        encryptedSecret: sourceRow.encryptedSecret,
        tokenNonce: sourceRow.tokenNonce,
        tokenTag: sourceRow.tokenTag,
      },
      where: { applicationId: targetApplicationId },
    });

    expect(await findApplicationIdByHookToken(targetHook.token)).toBeNull();
    expect(await findApplicationIdByHookToken(sourceHook.token)).toBe(
      sourceApplicationId
    );
  });
});
