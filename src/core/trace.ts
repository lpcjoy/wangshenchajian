import type { TraceRecord, Traceable } from "./types.js";

export function createTrace(
  step: string,
  source: string,
  detail?: string,
  refs?: string[],
): TraceRecord {
  return {
    step,
    source,
    detail,
    refs,
    timestamp: new Date().toISOString(),
  };
}

export function appendTrace<T extends Traceable>(
  target: T,
  trace: TraceRecord,
): T {
  return {
    ...target,
    trace: [...(target.trace ?? []), trace],
  };
}
