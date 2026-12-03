/**
 * Exact (map-matched) road distance via the public OSRM demo server
 * (router.project-osrm.org). On-demand only — never called from the
 * 10s-polled /dashboard/overview endpoint, to avoid hammering a free
 * public service. See distance.ts for the always-on straight-line estimate.
 */
import type { TrackPoint } from "./domain/types.js";

const OSRM_MATCH_URL = "https://router.project-osrm.org/match/v1/driving/";
const MAX_POINTS_PER_REQUEST = 100;
const MIN_POINTS_PER_CHUNK = 2;

function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function matchChunk(points: readonly TrackPoint[]): Promise<number> {
  if (points.length < MIN_POINTS_PER_CHUNK) return 0;
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
  const timestamps = points.map((p) => Math.round(new Date(p.t).getTime() / 1000)).join(";");
  const url = `${OSRM_MATCH_URL}${coords}?overview=false&annotations=distance&timestamps=${timestamps}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return 0;
  const body = (await res.json()) as { code: string; matchings?: Array<{ distance: number }> };
  if (body.code !== "Ok" || !body.matchings) return 0;
  return body.matchings.reduce((sum, m) => sum + (m.distance ?? 0), 0);
}

/**
 * Exact road-distance in km for one DC's points (any date range), via OSRM map-matching.
 * Points are chunked (OSRM demo server limits coordinates per request) and summed.
 * Returns null if OSRM could not be reached at all (network/5xx) so callers can
 * fall back to the straight-line estimate instead of showing a wrong zero.
 */
export async function exactKmForPoints(points: readonly TrackPoint[]): Promise<number | null> {
  const sorted = [...points].sort((a, b) => a.t.localeCompare(b.t));
  if (sorted.length < MIN_POINTS_PER_CHUNK) return 0;
  const chunks = chunk(sorted, MAX_POINTS_PER_REQUEST);
  let totalMeters = 0;
  let anyOk = false;
  for (const c of chunks) {
    try {
      totalMeters += await matchChunk(c);
      anyOk = true;
    } catch {
      // one chunk failing (timeout, no-match) shouldn't void the whole result
    }
  }
  if (!anyOk) return null;
  return Math.round(totalMeters / 100) / 10; // 0.1 km resolution, same as the provisional estimate
}
