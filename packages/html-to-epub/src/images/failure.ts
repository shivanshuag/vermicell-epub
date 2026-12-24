// What a `fetchImage` throws so that the converter knows what to do next (`PictureFailure`).

import type { PictureFailure } from "../types.ts";

/** A Retry-After header (seconds, or a date) as milliseconds from now. */
export function retryAfterMs(
  value: string | null | undefined,
  now = Date.now(),
): number | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : Date.parse(v) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

/** The error for an answer that is not a picture: its status, and how long it asks to wait. */
export function pictureFailure(res: {
  status: number;
  headers: { get(name: string): string | null };
}): PictureFailure {
  return Object.assign(new Error(`HTTP ${res.status}`), {
    status: res.status,
    retryAfterMs: retryAfterMs(res.headers.get("retry-after")),
  });
}
