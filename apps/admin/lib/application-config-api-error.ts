import {
  ApplicationConfigInvalidError,
  ApplicationDeleteBlockedError,
  ApplicationIdExistsError,
  ApplicationIdImmutableError,
  ApplicationNotFoundError,
} from "@repo/services/cyclops";
import { NextResponse } from "next/server";

export function mapApplicationConfigError(error: unknown): NextResponse {
  if (error instanceof ApplicationConfigInvalidError) {
    return NextResponse.json(
      { code: error.code, error: error.message, details: error.details },
      { status: 400 }
    );
  }

  if (error instanceof ApplicationIdImmutableError) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { status: 400 }
    );
  }

  if (error instanceof ApplicationNotFoundError) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { status: 404 }
    );
  }

  if (
    error instanceof ApplicationIdExistsError ||
    error instanceof ApplicationDeleteBlockedError
  ) {
    return NextResponse.json(
      { code: error.code, error: error.message },
      { status: 409 }
    );
  }

  console.error("Application config runner API failed:", error);
  return NextResponse.json(
    { code: "INTERNAL_SERVER_ERROR", error: "服务器错误" },
    { status: 500 }
  );
}
