import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { NextResponse } from "next/server";

import { env } from "@/env";

const ALLOWED_EXTENSIONS = new Set([".tar", ".gz", ".tgz"]);

const SIZE_RE = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/i;
const SIZE_UNITS: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
};

function parseSize(s: string): number | null {
  const m = SIZE_RE.exec(s);
  if (!m) {
    return null;
  }
  const unit = (m[2] ?? "b").toLowerCase();
  return Number.parseFloat(m[1]) * (SIZE_UNITS[unit] ?? 1);
}

export async function POST(request: Request) {
  const rawName = request.headers.get("x-filename") ?? "";
  const ext = rawName.includes(".")
    ? rawName.substring(rawName.lastIndexOf("."))
    : "";

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return NextResponse.json(
      { error: `不支持的文件类型: ${ext}` },
      { status: 400 }
    );
  }

  const limitStr = env.UPLOAD_SIZE_LIMIT;
  if (limitStr) {
    const maxBytes = parseSize(limitStr);
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (maxBytes !== null && contentLength > maxBytes) {
      return NextResponse.json(
        { error: `文件超过大小限制 (${limitStr})` },
        { status: 413 }
      );
    }
  }

  if (!request.body) {
    return NextResponse.json({ error: "请求体为空" }, { status: 400 });
  }

  await mkdir(env.SHARE_PATH, { recursive: true });

  const fileName = `${randomUUID()}${ext}`;
  const filePath = join(env.SHARE_PATH, fileName);

  await pipeline(
    Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]),
    createWriteStream(filePath)
  );

  return NextResponse.json({ fileName });
}
