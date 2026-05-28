import { checkMessageStreams as checkMessageStreamsService } from "@repo/services/tools";
import "server-only";

export function checkMessageStreams() {
  return checkMessageStreamsService();
}
