/**
 * Exact (map-matched) road distance via the public OSRM demo server
 * (router.project-osrm.org). On-demand only — never called from the
 * 10s-polled /dashboard/overview endpoint, to avoid hammering a free
 * public service. See distance.ts for the always-on straight-line estimate.
 */
import { haversineMeters } from "./geo.js";
import type { TrackPoint } from "./domain/types.js";

const OSRM_MATCH_URL = "https://router.project-osrm.org/match/v1/driving/";
const MAX_POINTS_PER_REQUEST = 100;
const MIN_POINTS_PER_CHUNK = 2;
/** Raw phone pings are dense and jittery; OSRM's matcher fails ("NoMatch") on
 * near-duplicate stationary points, so the trace is thinned first. */
const MIN_GAP_M = 15;
const MIN_GAP_S = 10;

function thinTrace(points: readonly TrackPoint[]): TrackPoint[] {
  const sorted = [...points].sort((a, b) => a.t.localeCompare(b.t));
  const out: TrackPoint[] = [];
  let last: TrackPoint | undefined;
  for (const p of sorted) {
    if (!last) {
      out.push(p);
      last = p;
      continue;
    }
    const dtS = (new Date(p.t).getTime() - new Date(last.t).getTime()) / 1000;
    if (dtS < MIN_GAP_S) continue; // same-second/near-duplicate pings confuse the matcher
    if (haversineMeters(last, p) < MIN_GAP_M && dtS < 120) continue; // stationary jitter
    out.push(p);
    last = p;
  }
  return out;
}

function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

class OsrmChunkError extends Error {}

async function matchChunk(points: readonly TrackPoint[]): Promise<number> {
  if (points.length < MIN_POINTS_PER_CHUNK) return 0;
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(";");
  const timestamps = points.map((p) => Math.round(new Date(p.t).getTime() / 1000)).join(";");
  const url = `${OSRM_MATCH_URL}${coords}?overview=false&annotations=distance&timestamps=${timestamps}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new OsrmChunkError(`HTTP ${res.status}`);
  const body = (await res.json()) as { code: string; message?: string; matchings?: Array<{ distance: number }> };
  if (body.code !== "Ok" || !body.matchings) throw new OsrmChunkError(body.code ?? "unknown");
  return body.matchings.reduce((sum, m) => sum + (m.distance ?? 0), 0);
}

/**
 * Exact road-distance in km for one DC's points (any date range), via OSRM map-matching.
 * Points are thinned (dense GPS jitter defeats the matcher), chunked (OSRM demo
 * server limits coordinates per request), and summed.
 * Returns null if every chunk failed (no usable match, or OSRM unreachable) so
 * callers show "not available" instead of a misleading zero.
 */
export async function exactKmForPoints(points: readonly TrackPoint[]): Promise<number | null> {
  const thinned = thinTrace(points);
  if (thinned.length < MIN_POINTS_PER_CHUNK) return thinned.length === 0 ? null : 0;
  const chunks = chunk(thinned, MAX_POINTS_PER_REQUEST);
  let totalMeters = 0;
  let anyOk = false;
  for (const c of chunks) {
    try {
      totalMeters += await matchChunk(c);
      anyOk = true;
    } catch {
      // one chunk failing (timeout, no-match) shouldn't void the whole result
      // if other chunks succeeded — but if ALL chunks fail, anyOk stays false.
    }
  }
  if (!anyOk) return null;
  return Math.round(totalMeters / 100) / 10; // 0.1 km resolution, same as the provisional estimate
}
