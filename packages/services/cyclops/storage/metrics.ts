import { listCephStorageCapacitySeries } from "../../ceph";
import type { NodeMetricsRange } from "./types";

export function listStorageCapacitySeries(range: NodeMetricsRange) {
  return listCephStorageCapacitySeries(range);
}
