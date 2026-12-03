/**
 * ADMIN OVERVIEW (C2 v0.5.0 /dashboard/overview) — the tenant cockpit for
 * CORPORATE_ADMIN and NATIONAL_HEAD: attendance, visits with geofence
 * outcomes, CSP assignment coverage, per-circle and per-DC rollups, banks.
 * One payload, every headline number; 10 s polling like every live surface.
 */
import { ApiError, getOverview, getKmExact, type OverviewResponse } from '../api/client.ts';
import { todayIstDate } from '../lib/format.ts';
import { attendanceChip } from '../lib/chips.ts';

const POLL_MS = 10_000;

export function renderOverviewView(root: HTMLElement): () => void {
  root.innerHTML = `
    <main class="day">
      <p class="source-line">Source: <b>DC Visit App</b> (live GPS check-in from the DC's phone)</p>
      <header class="topbar">
        <h1>Overview</h1>
        <label>Date (IST) <input id="ov-date" type="date" /></label>
      </header>
      <p id="ov-status" class="status" role="status"></p>
      <div id="ov-error" class="error-box" role="alert" hidden>
        <span id="ov-error-msg"></span>
        <button id="ov-retry" type="button">Retry</button>
      </div>
      <div id="ov-stats" class="cards ov-cards"></div>

      <h2 class="section-title">DCs</h2>
      <p>
        <button id="ov-exact-btn" type="button">Calculate exact KM (OSRM)</button>
        <span id="ov-exact-status" class="status"></span>
      </p>
      <table class="visits">
        <thead><tr><th>DC</th><th>Attendance</th><th>CSPs assigned</th><th>Visits today</th><th title="Provisional — GPS straight-line estimate, not for reimbursement">KM today</th><th title="Provisional — GPS straight-line estimate, month to date, not for reimbursement">KM MTD</th><th title="Map-matched real road distance via OSRM — click 'Calculate exact KM' above">Exact KM today</th><th title="Map-matched real road distance via OSRM — click 'Calculate exact KM' above">Exact KM MTD</th></tr></thead>
        <tbody id="ov-dcs"></tbody>
      </table>

      <p id="ov-banks" class="status"></p>
    </main>
  `;

  const dateEl = root.querySelector<HTMLInputElement>('#ov-date')!;
  const statusEl = root.querySelector<HTMLElement>('#ov-status')!;
  const errorBox = root.querySelector<HTMLElement>('#ov-error')!;
  const errorMsg = root.querySelector<HTMLElement>('#ov-error-msg')!;
  const statsEl = root.querySelector<HTMLElement>('#ov-stats')!;
  const dcsEl = root.querySelector<HTMLTableSectionElement>('#ov-dcs')!;
  const banksEl = root.querySelector<HTMLElement>('#ov-banks')!;

  dateEl.value = todayIstDate();

  let timer: ReturnType<typeof setInterval> | null = null;
  let inflight: AbortController | null = null;
  let disposed = false;
  let lastOverview: OverviewResponse | null = null;
  const exactResults = new Map<string, { km_today_exact: number | null; km_mtd_exact: number | null }>();
  const exactBtn = root.querySelector<HTMLButtonElement>('#ov-exact-btn')!;
  const exactStatusEl = root.querySelector<HTMLElement>('#ov-exact-status')!;

  function stat(value: string, label: string, sub: string): HTMLElement {
    const card = document.createElement('article');
    card.className = 'ov-card';
    const name = document.createElement('div');
    name.className = 'ov-k';
    name.textContent = label;
    const points = document.createElement('div');
    points.className = 'ov-v';
    points.textContent = value;
    const breakdown = document.createElement('p');
    breakdown.className = 'ov-s';
    breakdown.textContent = sub;
    card.append(name, points, breakdown);
    return card;
  }

  function fmtExact(v: number | null | undefined): string {
    return v === undefined ? '—' : v === null ? 'n/a' : `${v} km`;
  }

  function render(d: OverviewResponse): void {
    errorBox.hidden = true;
    lastOverview = d;

    statsEl.replaceChildren(
      stat(`${d.attendance.on_duty}/${d.attendance.total_dcs}`, 'DCs on duty', `${d.attendance.ended} ended · ${d.attendance.not_started} not started`),
      stat(String(d.visits.total), 'visits today', `${d.visits.geo_verified} geo-verified · ${d.visits.flagged} flagged · ${d.visits.unplanned} unplanned`),
    );

    dcsEl.replaceChildren(
      ...d.assignments_by_dc.map((r) => {
        const tr = document.createElement('tr');
        const chip = attendanceChip(r.attendance);
        const exact = exactResults.get(r.dc_user_id);
        tr.append(
          td(r.dc_name), tdChip(chip.label, chip.className, chip.title), td(String(r.csp_count)), td(String(r.visits_today)),
          td(r.km_today === undefined ? '—' : `${r.km_today} km`), td(r.km_mtd === undefined ? '—' : `${r.km_mtd} km`),
          td(fmtExact(exact?.km_today_exact)), td(fmtExact(exact?.km_mtd_exact)),
        );
        return tr;
      }),
    );

    banksEl.textContent = `Banks: ${d.banks.map((b) => `${b.name} (${b.code}) — ${b.csp_count} CSPs, ${b.status}`).join(' · ')}`;
  }

  async function calculateExactKm(): Promise<void> {
    if (!dateEl.value) return;
    exactBtn.disabled = true;
    exactStatusEl.textContent = 'Calculating exact KM via OSRM (this can take a while)…';
    try {
      const res = await getKmExact(dateEl.value);
      exactResults.clear();
      for (const r of res.dcs) exactResults.set(r.dc_user_id, { km_today_exact: r.km_today_exact, km_mtd_exact: r.km_mtd_exact });
      exactStatusEl.textContent = '';
      if (lastOverview) render(lastOverview);
    } catch (err) {
      exactStatusEl.textContent = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not calculate exact KM';
    } finally {
      exactBtn.disabled = false;
    }
  }

  async function refresh(showLoading: boolean): Promise<void> {
    if (disposed || !dateEl.value) return;
    inflight?.abort();
    const ac = new AbortController();
    inflight = ac;
    if (showLoading) statusEl.textContent = 'Loading…';
    try {
      const res = await getOverview(dateEl.value, ac.signal);
      if (disposed || ac.signal.aborted) return;
      statusEl.textContent = '';
      render(res);
    } catch (err) {
      if (disposed || ac.signal.aborted) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      statusEl.textContent = '';
      statsEl.replaceChildren();
      dcsEl.replaceChildren();
      banksEl.textContent = '';
      errorBox.hidden = false;
      errorMsg.textContent = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Unexpected error';
    }
  }

  function startPolling(): void {
    if (timer === null) timer = setInterval(() => void refresh(false), POLL_MS);
  }
  function stopPolling(): void {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }
  function onVisibility(): void {
    if (document.hidden) stopPolling();
    else {
      void refresh(false);
      startPolling();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);
  dateEl.addEventListener('change', () => {
    exactResults.clear();
    void refresh(true);
  });
  root.querySelector<HTMLButtonElement>('#ov-retry')!.addEventListener('click', () => void refresh(true));
  exactBtn.addEventListener('click', () => void calculateExactKm());

  void refresh(true);
  if (!document.hidden) startPolling();

  return () => {
    disposed = true;
    stopPolling();
    inflight?.abort();
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

function td(text: string): HTMLTableCellElement {
  const cell = document.createElement('td');
  cell.textContent = text;
  return cell;
}
function tdChip(label: string, className: string, title: string): HTMLTableCellElement {
  const cell = document.createElement('td');
  const span = document.createElement('span');
  span.className = className;
  span.textContent = label;
  if (title) span.title = title;
  cell.appendChild(span);
  return cell;
}
