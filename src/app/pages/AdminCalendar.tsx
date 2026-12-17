import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar as CalendarIcon,
  Flame,
  Zap,
  Clock,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  Package,
  User as UserIcon,
  Filter,
} from 'lucide-react';
import {
  getDeliveryCalendar,
  getPriorityQueue,
  getProductionSchedule,
  getProductionQueue,
  bulkScheduleOrders,
  getOverdueOrders,
} from '../api';
import { formatPeso } from '../utils/format';
import { ScheduleOrderModal } from '../components/production/ScheduleOrderModal';
import { OrderDesignPreview } from '../components/production/OrderDesignPreview';

/**
 * AdminCalendar — production priority view.
 *
 * Two panels:
 *   1. Month calendar with color-coded cells (highest urgency that day)
 *   2. Priority queue list (flat, urgency desc → due date asc)
 *
 * The calendar gives the production team a quick "what's hot this week" view;
 * the queue tells them precisely what to work on next, regardless of date.
 */

const TIER_META: Record<
  string,
  { label: string; color: string; bg: string; ring: string; icon: any; weight: number }
> = {
  priority: { label: 'Priority', color: '#dc2626', bg: 'bg-rose-50', ring: 'ring-rose-200', icon: Flame, weight: 4 },
  rush: { label: 'Rush', color: '#ea580c', bg: 'bg-orange-50', ring: 'ring-orange-200', icon: Zap, weight: 3 },
  express: { label: 'Express', color: '#ca8a04', bg: 'bg-yellow-50', ring: 'ring-yellow-200', icon: Clock, weight: 2 },
  standard: { label: 'Standard', color: '#16a34a', bg: 'bg-emerald-50', ring: 'ring-emerald-200', icon: Package, weight: 1 },
};

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}
function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function AdminCalendar() {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [calendar, setCalendar] = useState<any>(null);
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // ─── Production data layered on top of the delivery calendar ──────────
  // schedule.orders has productionDate + productionDueDate spans we paint
  // across each day cell. pendingOrders are orders waiting to be scheduled
  // — the admin selects them and clicks any cell to drop them onto that day.
  const [schedule, setSchedule] = useState<any>(null);
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleModalOrder, setScheduleModalOrder] = useState<any | null>(null);
  const [bulkScheduling, setBulkScheduling] = useState(false);
  // Overdue orders — fetched once, independent of the visible month, because
  // overdue state is "past delivery date globally", not "in this month".
  const [overdue, setOverdue] = useState<{ count: number; orders: any[] }>({ count: 0, orders: [] });
  const [overdueOpen, setOverdueOpen] = useState(false);
  // Priority-queue filter — lets admin focus on one urgency tier at a time.
  // 'all' is the default; any other value hides the rest.
  const [tierFilter, setTierFilter] = useState<'all' | 'priority' | 'rush' | 'express' | 'standard'>('all');
  // Validation error banner — surfaced when past-date scheduling is
  // attempted (Use Case alternative-flow requirement).
  const [validationError, setValidationError] = useState<string | null>(null);

  const from = month;
  const to = endOfMonth(month);

  // We need a wider window than just the visible month for production-span
  // queries — orders started in the previous month but finishing this month
  // (or vice versa) need to be included.
  const scheduleFrom = useMemo(() => {
    const d = new Date(from);
    d.setDate(d.getDate() - 14);
    return d;
  }, [from]);
  const scheduleTo = useMemo(() => {
    const d = new Date(to);
    d.setDate(d.getDate() + 14);
    return d;
  }, [to]);

  const reload = () => {
    setLoading(true);
    // allSettled, not all: if the backend hasn't been redeployed yet and the
    // new /orders/delivery/overdue endpoint returns 404, the page should
    // still render with the other four panels instead of going blank.
    Promise.allSettled([
      getDeliveryCalendar(from, to),
      getPriorityQueue(),
      getProductionSchedule({ from: ymd(scheduleFrom), to: ymd(scheduleTo) }),
      getProductionQueue(),
      getOverdueOrders(),
    ])
      .then((results) => {
        const [cal, q, sched, pq, od] = results.map((r) =>
          r.status === 'fulfilled' ? r.value : null,
        ) as any;
        setCalendar(cal);
        setQueue(Array.isArray(q) ? q : []);
        setSchedule(sched);
        setOverdue(od && typeof od === 'object' ? od : { count: 0, orders: [] });
        // Production queue returns both pending and approved-unscheduled.
        // The "pending strip" should show orders that need a date assigned.
        const list = Array.isArray(pq) ? pq : pq?.queue || pq?.orders || [];
        setPendingOrders(
          list.filter(
            (o: any) =>
              !o.productionDate &&
              (o.status === 'pending' || o.status === 'approved'),
          ),
        );
      })
      .catch((err) => console.error('Calendar load error', err))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.allSettled([
      getDeliveryCalendar(from, to),
      getPriorityQueue(),
      getProductionSchedule({ from: ymd(scheduleFrom), to: ymd(scheduleTo) }),
      getProductionQueue(),
      getOverdueOrders(),
    ])
      .then((results) => {
        if (cancelled) return;
        const [cal, q, sched, pq, od] = results.map((r) =>
          r.status === 'fulfilled' ? r.value : null,
        ) as any;
        setCalendar(cal);
        setQueue(Array.isArray(q) ? q : []);
        setSchedule(sched);
        setOverdue(od && typeof od === 'object' ? od : { count: 0, orders: [] });
        const list = Array.isArray(pq) ? pq : pq?.queue || pq?.orders || [];
        setPendingOrders(
          list.filter(
            (o: any) =>
              !o.productionDate &&
              (o.status === 'pending' || o.status === 'approved'),
          ),
        );
      })
      .catch((err) => console.error('Calendar load error', err))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  /**
   * For a given day, return every scheduled order whose [productionDate,
   * productionDueDate] window overlaps that day, annotated with span
   * metadata (day number, total span length, start/end flags) so the cell
   * can render Start/Due/Day N/M badges.
   */
  const ordersOnDay = (date: Date) => {
    const dayMs = new Date(ymd(date) + 'T00:00:00Z').getTime();
    const all = schedule?.orders || [];
    return all
      .filter((o: any) => {
        if (!o.productionDate) return false;
        const s = new Date(o.productionDate);
        s.setUTCHours(0, 0, 0, 0);
        const dRaw = o.productionDueDate
          ? new Date(o.productionDueDate)
          : new Date(s.getTime() + (Math.max(1, Number(o.estimatedDurationDays) || 1) - 1) * 86400000);
        dRaw.setUTCHours(0, 0, 0, 0);
        return dayMs >= s.getTime() && dayMs <= dRaw.getTime();
      })
      .map((o: any) => {
        const s = new Date(o.productionDate);
        s.setUTCHours(0, 0, 0, 0);
        const dRaw = o.productionDueDate
          ? new Date(o.productionDueDate)
          : new Date(s.getTime() + (Math.max(1, Number(o.estimatedDurationDays) || 1) - 1) * 86400000);
        dRaw.setUTCHours(0, 0, 0, 0);
        const totalDays = Math.round((dRaw.getTime() - s.getTime()) / 86400000) + 1;
        const dayNum = Math.round((dayMs - s.getTime()) / 86400000) + 1;
        return {
          ...o,
          _dayNum: dayNum,
          _totalDays: totalDays,
          _isStart: dayMs === s.getTime(),
          _isEnd: dayMs === dRaw.getTime(),
        };
      });
  };

  /**
   * Drop selected pending orders onto the clicked day. Confirms before
   * scheduling and reloads everything when done.
   */
  const handleDropToDay = async (date: Date) => {
    if (selectedIds.size === 0) return;
    const targetDate = ymd(date);
    // ─── Validation (Use Case alternative flow: "Invalid date is entered.
    // System displays validation errors.") ──────────────────────────────
    // Past dates are rejected — can't run production in the past.
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const chosen = new Date(targetDate + 'T00:00:00');
    if (chosen.getTime() < today.getTime()) {
      setValidationError(
        `Can't schedule production to ${targetDate} — the date is already in the past.`,
      );
      // Clear after 5s so the banner doesn't linger.
      window.setTimeout(() => setValidationError(null), 5000);
      return;
    }
    // Sunday is a non-working day for most Philippine print shops. Warn
    // (but don't block — the admin may know their shop is open).
    if (chosen.getDay() === 0) {
      if (
        !window.confirm(
          `${targetDate} is a Sunday — are you sure production runs that day? Click OK to schedule anyway.`,
        )
      ) {
        return;
      }
    } else if (
      !window.confirm(
        `Schedule ${selectedIds.size} order${selectedIds.size === 1 ? '' : 's'} to ${targetDate}?`,
      )
    ) {
      return;
    }
    setBulkScheduling(true);
    setValidationError(null);
    try {
      await bulkScheduleOrders({
        orderIds: Array.from(selectedIds),
        productionDate: targetDate,
      });
      setSelectedIds(new Set());
      reload();
    } catch (err: any) {
      setValidationError('Schedule failed: ' + (err?.message || 'unknown error'));
      window.setTimeout(() => setValidationError(null), 5000);
    } finally {
      setBulkScheduling(false);
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const daysByKey = useMemo(() => {
    const map = new Map<string, any>();
    if (calendar?.days) {
      for (const d of calendar.days) map.set(d.date, d);
    }
    return map;
  }, [calendar]);

  // Calendar grid: 6 weeks × 7 days. Pad with previous/next month days.
  const grid = useMemo(() => {
    const first = startOfMonth(month);
    const last = endOfMonth(month);
    const leading = first.getDay(); // 0=Sun
    const cells: Array<{ date: Date; inMonth: boolean; data?: any }> = [];
    for (let i = leading - 1; i >= 0; i--) {
      const d = new Date(first);
      d.setDate(first.getDate() - (i + 1));
      cells.push({ date: d, inMonth: false });
    }
    for (let day = 1; day <= last.getDate(); day++) {
      const d = new Date(month.getFullYear(), month.getMonth(), day);
      cells.push({ date: d, inMonth: true, data: daysByKey.get(ymd(d)) });
    }
    while (cells.length % 7 !== 0) {
      const last2 = cells[cells.length - 1].date;
      const d = new Date(last2);
      d.setDate(last2.getDate() + 1);
      cells.push({ date: d, inMonth: false });
    }
    return cells;
  }, [month, daysByKey]);

  const monthLabel = month.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  const tierCounts = useMemo(() => {
    const c = { priority: 0, rush: 0, express: 0, standard: 0, total: 0 };
    for (const day of calendar?.days || []) {
      if (!day.counts) continue;
      c.priority += day.counts.priority || 0;
      c.rush += day.counts.rush || 0;
      c.express += day.counts.express || 0;
      c.standard += day.counts.standard || 0;
      c.total += day.counts.total || 0;
    }
    return c;
  }, [calendar]);

  const selectedDayOrders = selectedDay
    ? daysByKey.get(selectedDay)?.orders || []
    : [];

  // Priority queue after the tier filter. 'all' keeps everything so admins
  // see the full workload; the chips below collapse the list to a single
  // tier for focused triage (e.g. "just show me the priority ones").
  const filteredQueue = useMemo(
    () =>
      tierFilter === 'all'
        ? queue
        : queue.filter((o: any) => (o.urgencyTier || 'standard') === tierFilter),
    [queue, tierFilter],
  );

  // "Jump to today" collapses two clicks of the back/forward chevrons into
  // one button — handy when the admin has wandered a few months out and
  // needs to come back to the current pipeline.
  const jumpToToday = () => {
    const today = new Date();
    setMonth(startOfMonth(today));
    setSelectedDay(ymd(today));
    setTimeout(() => {
      document.getElementById('calendar-day-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  // Today's ymd — used repeatedly for past-day styling.
  const todayYmd = ymd(new Date());

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Hero */}
        <div className="mb-6">
          <h1 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight">
            Production Calendar
          </h1>
          <p className="text-slate-500 mt-1">
            Orders grouped by requested delivery date, sorted by urgency.
          </p>
        </div>

        {/* ─── Overdue banner ─────────────────────────────────────────────
            The single highest-priority signal for the production team. If
            there's any active order whose requested delivery date is already
            in the past, the admin needs to see that FIRST — before browsing
            the month. Click to expand the full list. */}
        {overdue.count > 0 && (
          <div className="mb-4 rounded-2xl border-2 border-rose-300 bg-gradient-to-r from-rose-50 to-red-50 shadow-sm overflow-hidden">
            <button
              onClick={() => setOverdueOpen((v) => !v)}
              className="w-full flex items-center justify-between px-5 py-3 text-left hover:bg-rose-100/50 transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-md animate-pulse">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-black text-rose-900 text-sm">
                    {overdue.count} order{overdue.count === 1 ? '' : 's'} past due delivery date
                  </p>
                  <p className="text-xs text-rose-700 font-semibold mt-0.5">
                    These are at risk of SLA breach — triage them first.
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold text-rose-800 bg-white px-3 py-1.5 rounded-full border border-rose-200">
                {overdueOpen ? 'Hide' : 'Show list'}
              </span>
            </button>
            {overdueOpen && (
              <div className="border-t border-rose-200 bg-white/60 divide-y divide-rose-100 max-h-72 overflow-y-auto">
                {overdue.orders.slice(0, 20).map((o: any) => {
                  // Defensive: backend tier label may be legacy, missing, or
                  // a free-form string from an older record. Fall back to
                  // the standard tier so one bad row cannot crash the page.
                  const meta =
                    TIER_META[o.urgencyTier as keyof typeof TIER_META] ||
                    TIER_META.standard;
                  return (
                    <Link
                      key={o.id || o._id}
                      to={`/admin/orders?id=${o.id || o._id}`}
                      className="flex items-center gap-3 px-5 py-2.5 hover:bg-rose-100/60 transition"
                    >
                      <span
                        className="inline-flex items-center justify-center min-w-[42px] h-6 px-2 rounded-full text-[10px] font-black text-white"
                        style={{ backgroundColor: '#dc2626' }}
                      >
                        {o.daysLate}d LATE
                      </span>
                      <span
                        className="text-[10px] uppercase tracking-wider font-black"
                        style={{ color: meta.color }}
                      >
                        {meta.label}
                      </span>
                      <span className="text-xs font-bold text-slate-900">
                        #{String(o.id || o._id).slice(-6)}
                      </span>
                      <span className="text-xs text-slate-700 truncate flex-1">
                        {o.customerName || o.customer?.name || 'Customer'}
                      </span>
                      <span className="text-xs text-slate-500">
                        due {o.requestedDeliveryDate ? new Date(o.requestedDeliveryDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}
                      </span>
                    </Link>
                  );
                })}
                {overdue.orders.length > 20 && (
                  <p className="px-5 py-2 text-[11px] text-rose-700 font-semibold italic">
                    + {overdue.orders.length - 20} more — open each to triage.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline validation error — triggered by past-date scheduling
            attempts (Use Case alternative flow). Auto-dismisses after 5s. */}
        {validationError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 shadow-sm">
            <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0" />
            <p className="text-sm font-bold text-amber-900">{validationError}</p>
            <button
              onClick={() => setValidationError(null)}
              className="ml-auto text-[11px] font-bold text-amber-700 hover:text-amber-900"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI tiles — tiers + overdue */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          {(['priority', 'rush', 'express', 'standard'] as const).map((tier) => {
            const meta = TIER_META[tier];
            const Icon = meta.icon;
            return (
              <div
                key={tier}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm"
              >
                <div className="flex items-center gap-2 mb-1">
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: `${meta.color}20`, color: meta.color }}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500">
                    {meta.label}
                  </p>
                </div>
                <p className="text-2xl font-black text-slate-900">
                  {(tierCounts as any)[tier]}
                </p>
                <p className="text-[10px] text-slate-500 font-semibold">
                  this month
                </p>
              </div>
            );
          })}
          {/* Overdue tile — matches the banner above but offers a single
              glance count that persists even when the banner is hidden. */}
          <button
            onClick={() => setOverdueOpen((v) => !v)}
            disabled={overdue.count === 0}
            className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition ${
              overdue.count > 0
                ? 'border-rose-300 hover:border-rose-400 hover:shadow-md cursor-pointer'
                : 'border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 mb-1">
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center"
                style={{
                  backgroundColor: overdue.count > 0 ? '#dc262620' : '#64748b20',
                  color: overdue.count > 0 ? '#dc2626' : '#64748b',
                }}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
              </div>
              <p className="text-[10px] uppercase tracking-wider font-bold text-slate-500">
                Overdue
              </p>
            </div>
            <p className={`text-2xl font-black ${overdue.count > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {overdue.count}
            </p>
            <p className="text-[10px] text-slate-500 font-semibold">
              past delivery date
            </p>
          </button>
        </div>

        {/* ─── Pending-orders strip ─────────────────────────────────────
            Lists every order that's waiting for a production date. Admin
            ticks the orders they want to schedule, then clicks any day
            cell below to drop them onto that date in one batch. */}
        {pendingOrders.length > 0 && (
          <div className="mb-4 bg-white rounded-2xl border border-amber-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-gradient-to-r from-amber-50 to-orange-50 border-b border-amber-100 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-700" />
                <p className="text-sm font-black text-slate-900">
                  Orders waiting to be scheduled · {pendingOrders.length}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {selectedIds.size > 0 ? (
                  <>
                    <span className="text-[11px] font-bold text-blue-700 bg-blue-100 px-2 py-1 rounded-full">
                      {selectedIds.size} selected · click any day to schedule
                    </span>
                    <button
                      onClick={() => setSelectedIds(new Set())}
                      className="text-[11px] font-bold text-slate-600 hover:text-slate-900 px-2 py-1"
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <span className="text-[11px] text-slate-500 font-semibold">
                    Tick orders below to bulk-schedule
                  </span>
                )}
              </div>
            </div>
            <div className="p-3 flex flex-wrap gap-2 max-h-32 overflow-y-auto">
              {pendingOrders.map((o: any) => {
                const isSelected = selectedIds.has(o._id);
                const tier = o.urgencyTier || 'standard';
                const meta = TIER_META[tier];
                return (
                  <button
                    key={o._id}
                    onClick={() => toggleSelected(o._id)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border-2 text-[11px] font-bold transition ${
                      isSelected
                        ? 'bg-blue-600 border-blue-600 text-white shadow-md scale-105'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-blue-400'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="font-mono text-[10px]">#{String(o._id).slice(-6)}</span>
                    <span className="truncate max-w-[140px]">
                      {o.customer?.name || o.customerName || 'Customer'}
                    </span>
                    {o.status === 'pending' && (
                      <span className={`text-[8px] font-black px-1 py-0.5 rounded ${
                        isSelected ? 'bg-white/25' : 'bg-amber-100 text-amber-800'
                      }`}>
                        PENDING
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Calendar */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <button
                onClick={() => {
                  const d = new Date(month);
                  d.setMonth(d.getMonth() - 1);
                  setMonth(startOfMonth(d));
                  setSelectedDay(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-slate-500" />
                <h2 className="font-black text-slate-900 text-base">{monthLabel}</h2>
                {/* Jump-to-today — only visible when the admin is already
                    off the current month (saves a chip of real estate). */}
                {(month.getMonth() !== new Date().getMonth() ||
                  month.getFullYear() !== new Date().getFullYear()) && (
                  <button
                    onClick={jumpToToday}
                    className="ml-1 text-[11px] font-black text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-full px-2.5 py-1"
                    title="Jump to this month and select today"
                  >
                    Today
                  </button>
                )}
              </div>
              <button
                onClick={() => {
                  const d = new Date(month);
                  d.setMonth(d.getMonth() + 1);
                  setMonth(startOfMonth(d));
                  setSelectedDay(null);
                }}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Color legend — small chips so the cell tints aren't a mystery */}
            <div className="flex flex-wrap gap-2 px-4 py-2 border-b border-slate-100 bg-slate-50/50">
              {(['priority', 'rush', 'express', 'standard'] as const).map((tier) => {
                const meta = TIER_META[tier];
                return (
                  <div key={tier} className="inline-flex items-center gap-1.5">
                    <div
                      className="w-3 h-3 rounded-sm"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                      {meta.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Day-of-week row */}
            <div className="grid grid-cols-7 text-center text-[10px] uppercase tracking-wider font-bold text-slate-500 border-b border-slate-100">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-2">
                  {d}
                </div>
              ))}
            </div>

            {/* Grid */}
            <div className="grid grid-cols-7">
              {grid.map((cell, i) => {
                const tier = cell.data?.highestTier;
                const meta = tier ? TIER_META[tier] : null;
                const count = cell.data?.counts?.total || 0;
                const cellYmd = ymd(cell.date);
                const isToday = cellYmd === todayYmd;
                const isSelected = selectedDay === cellYmd;
                // Past days get a subtle grey wash so the admin sees at a
                // glance that scheduling isn't possible (and the past-date
                // validation would reject a drop there).
                const isPast = cell.inMonth && cellYmd < todayYmd;
                // Sunday — most PH print shops don't operate Sundays. Not
                // blocked, just visually marked (the drop handler also
                // asks for confirmation before scheduling a Sunday).
                const isSunday = cell.date.getDay() === 0;

                // Production-span data: orders whose [productionDate ..
                // productionDueDate] range covers this day. Used to paint
                // the cell with a blue gradient + ribbon and show Start /
                // Due / "Day N/M" badges.
                const productionOrders = cell.inMonth ? ordersOnDay(cell.date) : [];
                const hasProduction = productionOrders.length > 0;

                // Drop-target mode — when the admin has pending orders
                // selected upstairs, every working day becomes a clickable
                // target that schedules the batch onto that date.
                const dropMode = selectedIds.size > 0 && cell.inMonth;

                const cellBg = meta ? `${meta.color}22` : '';
                const cellRing = meta ? `${meta.color}55` : '';
                return (
                  <button
                    key={i}
                    onClick={() => {
                      if (!cell.inMonth) return;
                      if (dropMode) {
                        handleDropToDay(cell.date);
                      } else {
                        setSelectedDay(ymd(cell.date));
                        // Smooth-scroll the details panel into view so
                        // admin doesn't have to hunt for it below the fold.
                        setTimeout(() => {
                          document.getElementById('calendar-day-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 50);
                      }
                    }}
                    disabled={!cell.inMonth || bulkScheduling}
                    style={
                      meta && cell.inMonth
                        ? { backgroundColor: cellBg, borderColor: cellRing }
                        : undefined
                    }
                    className={`relative aspect-square p-1.5 border-r border-b border-slate-100 text-left transition-all overflow-hidden ${
                      cell.inMonth
                        ? meta
                          ? 'cursor-pointer hover:brightness-95'
                          : hasProduction
                            ? 'bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/40 cursor-pointer hover:brightness-95'
                            : isSunday
                              ? 'bg-slate-100/60 hover:bg-slate-200/60 cursor-pointer'
                              : 'hover:bg-slate-50 cursor-pointer'
                        : 'bg-slate-50/50 text-slate-300'
                    } ${isPast && !meta ? 'opacity-55 saturate-50' : ''} ${isToday ? 'ring-2 ring-blue-600 ring-inset' : ''} ${
                      isSelected && !isToday ? 'ring-2 ring-blue-500 ring-inset z-10' : ''
                    } ${
                      dropMode && !isPast ? 'ring-2 ring-blue-400 ring-offset-1 ring-offset-white hover:ring-blue-600 z-10' : ''
                    }`}
                    title={
                      dropMode
                        ? `Schedule ${selectedIds.size} order${selectedIds.size === 1 ? '' : 's'} to ${ymd(cell.date)}`
                        : hasProduction
                          ? `${productionOrders.length} order${productionOrders.length === 1 ? '' : 's'} in production this day`
                          : undefined
                    }
                  >
                    {/* Production ribbon on cells with active production. */}
                    {hasProduction && !meta && cell.inMonth && (
                      <div className="absolute left-0 top-0 bottom-0 w-1 bg-gradient-to-b from-blue-500 to-indigo-600" />
                    )}
                    {/* Strong left-edge stripe in the tier color — visible
                        even when the cell background tint is subtle. */}
                    {meta && cell.inMonth && (
                      <div
                        className="absolute left-0 top-0 bottom-0 w-1.5"
                        style={{ backgroundColor: meta.color }}
                      />
                    )}
                    <div
                      className={`text-xs font-bold ${
                        isToday ? 'text-blue-600' : cell.inMonth ? 'text-slate-700' : 'text-slate-300'
                      } ${meta ? 'pl-1' : ''}`}
                    >
                      {cell.date.getDate()}
                    </div>
                    {/* Single, clean count badge — number of orders due
                        this day. Tier breakdown lives in the side panel
                        when the day is clicked. No more mini stripe dots,
                        no Start/Due/Day N/M micro-badges — the calendar
                        is a glance-level view, details live in the panel. */}
                    {count > 0 && (
                      <div
                        className="mt-1 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-black text-white shadow-sm"
                        style={{ backgroundColor: meta?.color || '#3b82f6' }}
                      >
                        {count}
                      </div>
                    )}
                    {/* Subtle dot — production active on this day, no
                        count visible because the order is already in
                        progress (not due this day). */}
                    {hasProduction && !count && cell.inMonth && (
                      <div className="mt-1 inline-block w-1.5 h-1.5 rounded-full bg-blue-400" title="Production day" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Priority queue */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-rose-600" />
                <h2 className="font-black text-slate-900 text-base">Priority queue</h2>
                <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                  {filteredQueue.length}
                  {tierFilter !== 'all' && queue.length !== filteredQueue.length ? ` of ${queue.length}` : ''}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Sorted by urgency, then due date.
              </p>
              {/* Tier filter chips — admin can focus on a single urgency
                  level without scrolling past the lower tiers. */}
              <div className="flex items-center gap-1 mt-2 flex-wrap">
                <Filter className="w-3 h-3 text-slate-400" />
                {(['all', 'priority', 'rush', 'express', 'standard'] as const).map((tier) => {
                  const active = tierFilter === tier;
                  const meta = tier === 'all' ? null : TIER_META[tier];
                  return (
                    <button
                      key={tier}
                      onClick={() => setTierFilter(tier)}
                      className={`text-[10px] font-black px-2 py-1 rounded-full transition border ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-400'
                      }`}
                      style={active && meta ? { backgroundColor: meta.color, borderColor: meta.color } : undefined}
                    >
                      {tier === 'all' ? 'All' : meta?.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="max-h-[600px] overflow-y-auto p-3 space-y-2">
              {loading && queue.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">Loading…</p>
              ) : filteredQueue.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8 italic">
                  {tierFilter === 'all'
                    ? 'Production queue is clear.'
                    : `No ${TIER_META[tierFilter].label.toLowerCase()} orders in the queue.`}
                </p>
              ) : (
                filteredQueue.slice(0, 40).map((o) => {
                  const meta = TIER_META[o.urgencyTier || 'standard'];
                  const Icon = meta.icon;
                  const due = o.requestedDeliveryDate
                    ? new Date(o.requestedDeliveryDate)
                    : null;
                  const isScheduled = !!o.productionDate;
                  return (
                    <div
                      key={o.id || o._id}
                      className="p-2.5 rounded-xl border border-slate-100 hover:border-slate-300 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="flex items-start gap-2">
                        {/* Design preview thumbnail — surfaces customized
                            orders so manager sees what's being made before
                            opening the drawer. */}
                        <OrderDesignPreview order={o} size="sm" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="text-[10px] uppercase tracking-wider font-black"
                              style={{ color: meta.color }}
                            >
                              {meta.label}
                            </span>
                            <span className="text-[10px] text-slate-400">·</span>
                            <span className="text-[10px] font-bold text-slate-500">
                              #{String(o.id || o._id).slice(-6)}
                            </span>
                            {isScheduled && (
                              <span className="text-[8px] font-black bg-blue-100 text-blue-700 px-1 py-0.5 rounded">SCHEDULED</span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                            {o.customerName || o.customer?.name || 'Customer'}
                          </p>
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-[10px] text-slate-500 font-semibold">
                              {due
                                ? due.toLocaleDateString('en-US', {
                                    month: 'short',
                                    day: 'numeric',
                                  })
                                : 'No date'}
                            </span>
                            <span className="text-[10px] font-bold text-slate-700">
                              {formatPeso(o.totalPrice || 0)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1.5">
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                setScheduleModalOrder(o);
                                setScheduleModalOpen(true);
                              }}
                              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] font-black transition ${
                                isScheduled
                                  ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                  : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                              }`}
                            >
                              <CalendarIcon className="w-3 h-3" />
                              {isScheduled ? 'Reschedule' : 'Schedule'}
                            </button>
                            <Link
                              to={`/admin/orders?id=${o.id || o._id}`}
                              className="inline-flex items-center justify-center px-2 py-1 rounded-md text-[10px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                            >
                              Open
                            </Link>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Selected day orders */}
        {selectedDay && (
          <div id="calendar-day-panel" className="mt-6 bg-white rounded-2xl border-2 border-blue-200 shadow-md overflow-hidden scroll-mt-20">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-gradient-to-br from-blue-50 to-indigo-50">
              <h2 className="font-black text-slate-900 text-base">
                Orders due {new Date(selectedDay).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
              </h2>
              <button
                onClick={() => setSelectedDay(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            {selectedDayOrders.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500 italic">
                Nothing scheduled for this day.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {selectedDayOrders.map((o: any) => {
                  const meta = TIER_META[o.urgencyTier || 'standard'];
                  const Icon = meta.icon;
                  return (
                    <Link
                      key={o.id}
                      to={`/admin/orders?id=${o.id}`}
                      className="block px-4 py-3 hover:bg-slate-50 flex items-center gap-3"
                    >
                      {/* Compact design preview — sparkles badge marks
                          customized orders, placeholder for stock items. */}
                      <OrderDesignPreview order={o} size="sm" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-[10px] uppercase tracking-wider font-black"
                            style={{ color: meta.color }}
                          >
                            {meta.label}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            #{String(o.id).slice(-6)}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold uppercase">
                            {o.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5 flex items-center gap-1.5">
                          <UserIcon className="w-3 h-3" />
                          {o.customerName || 'Customer'} · {o.totalQty} item
                          {o.totalQty === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-sm font-black text-slate-900">
                          {formatPeso(o.totalPrice || 0)}
                        </p>
                        {o.rushFeeAmount > 0 && (
                          <p
                            className="text-[10px] font-bold"
                            style={{ color: meta.color }}
                          >
                            +{formatPeso(o.rushFeeAmount)} rush
                          </p>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <ScheduleOrderModal
          isOpen={scheduleModalOpen}
          onClose={() => {
            setScheduleModalOpen(false);
            setScheduleModalOrder(null);
          }}
          order={scheduleModalOrder}
          onSuccess={() => {
            reload();
          }}
        />
      </div>
    </div>
  );
}
