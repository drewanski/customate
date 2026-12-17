import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Play,
  Package,
  Image as ImageIcon,
  AlertCircle,
  RefreshCw,
  Download,
  Search,
  ChevronLeft,
  ChevronDown,
  Camera,
  Upload,
  Flag,
  X,
  AlertTriangle,
  ShieldAlert,
  TimerReset,
  MessageSquare,
  Zap,
  Hammer,
} from 'lucide-react';
import { getMyTasks, advanceProductionStage, submitQcPhoto, flagBlocker } from '../api';
import { useAuth } from '../hooks/useAuth';
import { OrderChatPanel } from '../components/chat/OrderChatPanel';
import { DesignAssetDownloads } from '../components/production/DesignAssetDownloads';

/**
 * Staff Task Board — kanban view of tasks assigned to the logged-in
 * production_staff user, with QC photo submission and blocker reporting.
 *
 * Columns:
 *   To Do        ← status='approved'      (work has not started)
 *   In Progress  ← status='in_production' (currently being made)
 *   Done         ← status='ready'         (admin already QC-approved)
 *
 * The "Submit for QC" button is the staff equivalent of "Mark Done":
 *   - opens a photo capture modal (camera + file fallback)
 *   - uploads the finished-product photo
 *   - sets qcStatus='pending'
 *   - card stays in In Progress with an "Awaiting QC" badge
 *   - admin reviews → approves → card auto-moves to Done on next refresh
 *
 * The "Flag Issue" button on every active card surfaces production
 * problems back to the manager fast (out of material, machine broken, etc).
 */

interface BoardData {
  columns: string[];
  board: { todo: any[]; in_progress: any[]; done: any[] };
  counts: { todo: number; in_progress: number; done: number; total: number };
}

const COLUMNS: Array<{
  key: keyof BoardData['board'];
  label: string;
  hint: string;
  Icon: any;
  tint: string;
  accent: string;
  bg: string;
}> = [
  { key: 'todo',        label: 'To Do',       hint: 'Approved & assigned — ready to start',
    Icon: Clock,         tint: 'text-slate-700',   accent: 'border-slate-300',  bg: 'bg-slate-50' },
  { key: 'in_progress', label: 'In Progress', hint: 'You are working on these',
    Icon: Play,          tint: 'text-blue-700',    accent: 'border-blue-300',   bg: 'bg-blue-50/60' },
  { key: 'done',        label: 'Done',        hint: 'QC approved by your manager',
    Icon: CheckCircle2,  tint: 'text-emerald-700', accent: 'border-emerald-300',bg: 'bg-emerald-50/60' },
];

// ─── Urgency helpers ─────────────────────────────────────────────────
//
// All the deadline-presentation logic in one place so the card stays simple.
// Buckets used everywhere:
//   overdue          — due date is in the past
//   due_today        — due date is today
//   due_tomorrow     — due date is tomorrow
//   due_soon         — due date is within 3 days
//   on_schedule      — due date is more than 3 days away
//   no_deadline      — no due date set (rare; treated as on_schedule)

interface UrgencyInfo {
  bucket: 'overdue' | 'due_today' | 'due_tomorrow' | 'due_soon' | 'on_schedule' | 'no_deadline';
  daysUntil: number | null;
  label: string;
  /** Tailwind colour bundle used by the deadline badge + card ring. */
  tint: { bg: string; text: string; ring: string; border: string };
  /** Sort weight (lower = more urgent). Used to sort cards within a column. */
  weight: number;
  /** Loud animated pulse for the truly urgent (overdue + due today + urgent priority). */
  pulse: boolean;
}

function classifyDeadline(task: any): UrgencyInfo {
  const due = task.productionDueDate ? new Date(task.productionDueDate) : null;
  if (!due) {
    return {
      bucket: 'no_deadline',
      daysUntil: null,
      label: 'No deadline',
      tint: { bg: 'bg-slate-50', text: 'text-slate-600', ring: '', border: 'border-slate-200' },
      weight: 9999,
      pulse: false,
    };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  const days = Math.round((dueDay.getTime() - today.getTime()) / 86400000);

  if (days < 0) {
    const n = Math.abs(days);
    return {
      bucket: 'overdue',
      daysUntil: days,
      label: n === 1 ? 'OVERDUE BY 1 DAY' : `OVERDUE BY ${n} DAYS`,
      tint: { bg: 'bg-rose-600', text: 'text-white', ring: 'ring-2 ring-rose-400', border: 'border-rose-500' },
      weight: -1000 + days,
      pulse: true,
    };
  }
  if (days === 0) {
    return {
      bucket: 'due_today',
      daysUntil: 0,
      label: 'DUE TODAY',
      tint: { bg: 'bg-amber-500', text: 'text-white', ring: 'ring-2 ring-amber-300', border: 'border-amber-500' },
      weight: 0,
      pulse: true,
    };
  }
  if (days === 1) {
    return {
      bucket: 'due_tomorrow',
      daysUntil: 1,
      label: 'Due tomorrow',
      tint: { bg: 'bg-orange-100', text: 'text-orange-800', ring: 'ring-1 ring-orange-300', border: 'border-orange-300' },
      weight: 1,
      pulse: false,
    };
  }
  if (days <= 3) {
    return {
      bucket: 'due_soon',
      daysUntil: days,
      label: `Due in ${days} days`,
      tint: { bg: 'bg-yellow-100', text: 'text-yellow-800', ring: '', border: 'border-yellow-300' },
      weight: 5 + days,
      pulse: false,
    };
  }
  return {
    bucket: 'on_schedule',
    daysUntil: days,
    label: dueDay.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    tint: { bg: 'bg-slate-50', text: 'text-slate-700', ring: '', border: 'border-slate-200' },
    weight: 100 + days,
    pulse: false,
  };
}

const PRIORITY_WEIGHTS: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

/** True when this task was just assigned by admin and the staff hasn't
 *  started working on it yet — these get pinned to the top of To Do
 *  with a "Just assigned" badge so they don't get lost behind older
 *  scheduled work. */
function isFreshAssignment(t: any): boolean {
  return t.status === 'approved' && !t.productionLastStartedAt && (t.productionTimeMinutes || 0) === 0;
}

/**
 * Sort tasks within a column. Rule of thumb: anything that's "new from
 * the manager and hasn't been touched" goes ABOVE date-driven sorting,
 * so staff sees fresh assignments first. Then overdue → due-today →
 * priority → age, as before.
 */
function sortTasksForColumn(tasks: any[]): any[] {
  return [...tasks].sort((a, b) => {
    // Pin freshly-assigned approved tasks to the top.
    const fa = isFreshAssignment(a);
    const fb = isFreshAssignment(b);
    if (fa !== fb) return fa ? -1 : 1;
    const ua = classifyDeadline(a);
    const ub = classifyDeadline(b);
    if (ua.weight !== ub.weight) return ua.weight - ub.weight;
    const pa = PRIORITY_WEIGHTS[a.productionPriority || 'medium'] ?? 2;
    const pb = PRIORITY_WEIGHTS[b.productionPriority || 'medium'] ?? 2;
    if (pa !== pb) return pa - pb;
    // Older first when everything else is equal
    return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
  });
}

const BLOCKER_REASONS: Array<{ value: string; label: string }> = [
  { value: 'material_out_of_stock',   label: 'Material out of stock' },
  { value: 'machine_issue',           label: 'Machine issue / broken' },
  { value: 'design_unclear',          label: 'Design file unclear / corrupted' },
  { value: 'customer_change_requested', label: 'Customer requested change' },
  { value: 'damaged_during_production', label: 'Damaged during production' },
  { value: 'other',                   label: 'Other (describe below)' },
];

export function StaffTaskBoard() {
  const { user } = useAuth();
  const [data, setData] = useState<BoardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [taskSearch, setTaskSearch] = useState('');

  // QC photo modal
  const [qcModal, setQcModal] = useState<{ orderId: string; task: any } | null>(null);
  // Blocker modal
  const [blockerModal, setBlockerModal] = useState<{ orderId: string; task: any } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getMyTasks();
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // Auto-refresh every 30s so staff sees QC approvals without manually reloading
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  const visibleTasks = useMemo(() => {
    const term = taskSearch.trim().toLowerCase();
    if (!term || !data) return data?.board;
    const matches = (task: any) => {
      const values = [task._id, task.customer?.name, task.customer?.email, task.productionNotes,
        ...(task.items || []).flatMap((item: any) => [item.name, item.sku, item.customization?.text])];
      return values.some((value) => String(value || '').toLowerCase().includes(term));
    };
    return {
      todo: data.board.todo.filter(matches),
      in_progress: data.board.in_progress.filter(matches),
      done: data.board.done.filter(matches),
    };
  }, [data, taskSearch]);

  const advance = async (orderId: string, direction: 'forward' | 'backward') => {
    setBusyId(orderId);
    try {
      await advanceProductionStage(orderId, { direction });
      await load();
    } catch (err: any) {
      alert(err?.message || 'Failed to update task');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Hero */}
      <div className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-700 text-white">
        <div className="absolute -top-32 -left-24 w-80 h-80 rounded-full bg-blue-400/30 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -right-24 w-80 h-80 rounded-full bg-purple-400/40 blur-3xl pointer-events-none" />
        <div className="relative max-w-7xl mx-auto px-6 lg:px-8 py-8 md:py-10 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[10px] font-bold uppercase tracking-widest mb-3">
              <Package className="w-3 h-3" />
              My Production Tasks
            </div>
            <h1 className="text-3xl md:text-4xl font-black tracking-tight">
              {user?.name ? `Hi ${user.name.split(' ')[0]}` : 'Welcome back'}
            </h1>
            <p className="text-sm md:text-base text-white/85 mt-1 max-w-2xl">
              Here's what you're making today. Tap <strong>Submit for QC</strong> when a job is finished — your manager reviews the photo before shipping.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={load}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-bold text-blue-600 bg-white hover:bg-slate-50 shadow-xl shadow-black/10 transition-all hover:-translate-y-0.5"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
          </div>
        </div>
      </div>

      <ShopFloorBody
        data={data}
        visibleTasks={visibleTasks}
        loading={loading}
        error={error}
        taskSearch={taskSearch}
        setTaskSearch={setTaskSearch}
        busyId={busyId}
        onAdvance={advance}
        onSubmitQc={(t) => setQcModal({ orderId: String(t._id), task: t })}
        onFlagIssue={(t) => setBlockerModal({ orderId: String(t._id), task: t })}
      />

      {/* Local keyframe — a gentler pulse than Tailwind's animate-pulse,
          used on hot cards so the whole card breathes instead of fading. */}
      <style>{`
        @keyframes pulse-soft {
          0%, 100% { box-shadow: 0 4px 12px rgba(225, 29, 72, 0.10); }
          50%      { box-shadow: 0 8px 24px rgba(225, 29, 72, 0.28); }
        }
        .animate-pulse-soft { animation: pulse-soft 2.4s ease-in-out infinite; }
      `}</style>

      {qcModal && (
        <QcPhotoModal
          task={qcModal.task}
          onClose={() => setQcModal(null)}
          onSubmitted={async () => { setQcModal(null); await load(); }}
        />
      )}
      {blockerModal && (
        <FlagIssueModal
          task={blockerModal.task}
          onClose={() => setBlockerModal(null)}
          onFlagged={async () => { setBlockerModal(null); await load(); }}
        />
      )}
    </div>
  );
}

// ─── Shop-Floor Body ────────────────────────────────────────────────────
//
// Replaces the old 3-column kanban. One scroll column, information-dense
// but legible, laid out the way a production worker actually consumes it:
//
//   1. Overdue banner             — the fire, if any
//   2. Compact stats strip        — active / awaiting QC / done today
//   3. FOCUS CARD                 — the single most urgent active task,
//                                   rendered big with a hero Submit-for-QC
//                                   button. This is "what to work on now".
//   4. UP NEXT                    — remaining active tasks as wide rows,
//                                   sorted by urgency. Much more legible
//                                   than the old narrow kanban cells.
//   5. AWAITING QC APPROVAL       — collapsed strip. Submitted, waiting
//                                   for manager. Rejected ones re-appear
//                                   in Up Next with the QC-rejected banner.
//   6. RECENTLY COMPLETED         — collapsed accordion; opt-in.
//
// The "To Do" column is gone — tasks auto-accept into the staff's
// workload, so the Start Work step has nothing to decide. An approved
// task renders in Up Next with a Start Work button inline; one tap moves
// it to in_production without a column change.

interface ShopFloorBodyProps {
  data: BoardData | null;
  visibleTasks: BoardData['board'] | undefined;
  loading: boolean;
  error: string | null;
  taskSearch: string;
  setTaskSearch: (v: string) => void;
  busyId: string | null;
  onAdvance: (orderId: string, direction: 'forward' | 'backward') => void;
  onSubmitQc: (task: any) => void;
  onFlagIssue: (task: any) => void;
}

function ShopFloorBody(props: ShopFloorBodyProps) {
  const { data, visibleTasks, loading, error, taskSearch, setTaskSearch, busyId, onAdvance, onSubmitQc, onFlagIssue } = props;
  const [doneOpen, setDoneOpen] = useState(false);

  // ── Derive buckets ───────────────────────────────────────────────────
  // Active = merge of (approved + in_production) minus anything awaiting
  // QC (those live in their own quieter section — staff can't act on them
  // until the manager reviews).
  const todo = visibleTasks?.todo || [];
  const inProg = visibleTasks?.in_progress || [];
  const done = visibleTasks?.done || [];
  const activeRaw = [...todo, ...inProg].filter((t: any) => t.qcStatus !== 'pending');
  const active = sortTasksForColumn(activeRaw);
  const awaitingQc = inProg.filter((t: any) => t.qcStatus === 'pending');
  const [focused, ...upNext] = active;

  // Done-today vs older history. Used to show the fresh stuff by default
  // and tuck the rest behind the accordion.
  const todayIso = new Date().toISOString().slice(0, 10);
  const doneToday = done.filter((t: any) => {
    const d = t.productionCompletedAt || t.qcApprovedAt || t.updatedAt;
    return d && new Date(d).toISOString().slice(0, 10) === todayIso;
  });
  const doneOlder = done.filter((t: any) => !doneToday.includes(t));

  // Overdue + due-today counts across everything the staff can act on.
  const overdueCount = active.filter((t: any) => classifyDeadline(t).bucket === 'overdue').length;
  const dueTodayCount = active.filter((t: any) => classifyDeadline(t).bucket === 'due_today').length;
  const totalSearch = Object.values(visibleTasks || {}).reduce(
    (sum: number, list: any[]) => sum + list.length,
    0,
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 relative z-10">
      {error && (
        <div className="mb-4 flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ── Compact stats strip ─────────────────────────────────────── */}
      {data && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <StatChip
            icon={Hammer}
            label="Active"
            value={active.length}
            tint="bg-blue-50 text-blue-700 border-blue-200"
            iconTint="text-blue-600"
          />
          <StatChip
            icon={Clock}
            label="Awaiting QC"
            value={awaitingQc.length}
            tint="bg-amber-50 text-amber-700 border-amber-200"
            iconTint="text-amber-600"
          />
          <StatChip
            icon={CheckCircle2}
            label="Done today"
            value={doneToday.length}
            tint="bg-emerald-50 text-emerald-700 border-emerald-200"
            iconTint="text-emerald-600"
          />
          <div className="ml-auto relative flex-1 min-w-[220px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
            <input
              id="task-search"
              value={taskSearch}
              onChange={(event) => setTaskSearch(event.target.value)}
              placeholder="Search order, customer or product…"
              className="w-full rounded-full border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      )}
      {taskSearch.trim() && (
        <p className="mb-3 text-[11px] font-semibold text-slate-500" aria-live="polite">
          {totalSearch} matching task{totalSearch === 1 ? '' : 's'}
        </p>
      )}

      {/* ── Overdue / due-today banner ──────────────────────────────── */}
      {(overdueCount > 0 || dueTodayCount > 0) && (
        <div className="mb-5 rounded-2xl border-2 border-rose-300 bg-gradient-to-r from-rose-50 to-orange-50 p-3.5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="shrink-0 w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-orange-500 flex items-center justify-center text-white shadow-md animate-pulse">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-black text-rose-900 leading-tight">
                {overdueCount > 0
                  ? `${overdueCount} overdue${dueTodayCount > 0 ? ` · ${dueTodayCount} due today` : ''}`
                  : `${dueTodayCount} due today`}
              </p>
              <p className="text-[11px] text-rose-700 font-semibold leading-snug mt-0.5">
                Work on these first — they're already at the top of the list.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── Loading / empty states ──────────────────────────────────── */}
      {loading && active.length === 0 && awaitingQc.length === 0 && (
        <div className="py-20 text-center text-sm text-slate-500 italic">Loading your tasks…</div>
      )}
      {!loading && active.length === 0 && awaitingQc.length === 0 && done.length === 0 && (
        <div className="py-20 text-center">
          <div className="inline-flex w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 items-center justify-center mb-3">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <p className="text-base font-black text-slate-800">All clear — nothing on your bench.</p>
          <p className="text-sm text-slate-500 mt-1">
            New assignments appear here as soon as the manager approves them.
          </p>
        </div>
      )}

      {/* ── FOCUS CARD: the single most urgent active task ──────────── */}
      {focused && (
        <section className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Zap className="w-4 h-4 text-blue-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Work on now
            </h2>
          </div>
          <HeroTaskCard
            task={focused}
            busy={busyId === String(focused._id)}
            onAdvance={(dir) => onAdvance(String(focused._id), dir)}
            onSubmitQc={() => onSubmitQc(focused)}
            onFlagIssue={() => onFlagIssue(focused)}
          />
        </section>
      )}

      {/* ── UP NEXT: remaining active tasks ─────────────────────────── */}
      {upNext.length > 0 && (
        <section className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Hammer className="w-4 h-4 text-slate-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Up next
            </h2>
            <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-full">
              {upNext.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {upNext.map((t: any) => (
              <TaskRow
                key={t._id}
                task={t}
                busy={busyId === String(t._id)}
                onAdvance={(dir) => onAdvance(String(t._id), dir)}
                onSubmitQc={() => onSubmitQc(t)}
                onFlagIssue={() => onFlagIssue(t)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── AWAITING QC: submitted, waiting for manager ─────────────── */}
      {awaitingQc.length > 0 && (
        <section className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-4 h-4 text-amber-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-amber-800">
              Awaiting QC approval
            </h2>
            <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">
              {awaitingQc.length}
            </span>
          </div>
          <div className="space-y-2">
            {awaitingQc.map((t: any) => (
              <TaskRow
                key={t._id}
                task={t}
                busy={busyId === String(t._id)}
                compact
                onAdvance={(dir) => onAdvance(String(t._id), dir)}
                onSubmitQc={() => onSubmitQc(t)}
                onFlagIssue={() => onFlagIssue(t)}
              />
            ))}
          </div>
        </section>
      )}

      {/* ── DONE: collapsed accordion ───────────────────────────────── */}
      {done.length > 0 && (
        <section className="mb-6">
          <button
            onClick={() => setDoneOpen((v) => !v)}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-left hover:border-slate-300 transition"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span className="text-xs font-black uppercase tracking-wider text-slate-700">
              Completed
            </span>
            <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full">
              {doneToday.length > 0 ? `${doneToday.length} today · ` : ''}{done.length} total
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 ml-auto transition-transform ${doneOpen ? 'rotate-180' : ''}`}
            />
          </button>
          {doneOpen && (
            <div className="mt-3 space-y-2">
              {[...doneToday, ...doneOlder].slice(0, 25).map((t: any) => (
                <TaskRow
                  key={t._id}
                  task={t}
                  busy={false}
                  compact
                  isDone
                  onAdvance={() => {}}
                  onSubmitQc={() => {}}
                  onFlagIssue={() => {}}
                />
              ))}
              {done.length > 25 && (
                <p className="text-[11px] text-slate-500 italic text-center py-2">
                  Showing the latest 25 completed orders.
                </p>
              )}
            </div>
          )}
        </section>
      )}

      <p className="mt-6 text-[11px] text-slate-500 text-center">
        Your task list is private — your manager sees everyone's tasks, but you only see yours.
      </p>
    </div>
  );
}

// ─── Stat Chip ─────────────────────────────────────────────────────────
// Tiny glyph+label+count chip used across the stats strip. Replaces the
// old three giant KPI tiles with something that actually pays for its
// pixels.

function StatChip({ icon: Icon, label, value, tint, iconTint }: {
  icon: any;
  label: string;
  value: number | string;
  tint: string;
  iconTint: string;
}) {
  return (
    <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border ${tint} shadow-sm`}>
      <Icon className={`w-3.5 h-3.5 ${iconTint}`} />
      <span className="text-[11px] font-black uppercase tracking-wider">{label}</span>
      <span className="text-sm font-black">{value}</span>
    </div>
  );
}

// ─── Hero Task Card ────────────────────────────────────────────────────
// Full-width "focus" variant. Puts the one thing the worker should do
// next center stage: big preview, big order ref, big deadline, big
// primary action (Submit for QC — or Start work if still approved).

function HeroTaskCard({ task, busy, onAdvance, onSubmitQc, onFlagIssue }: {
  task: any;
  busy: boolean;
  onAdvance: (direction: 'forward' | 'backward') => void;
  onSubmitQc: () => void;
  onFlagIssue: () => void;
}) {
  const refShort = String(task._id || '').slice(-6).toUpperCase();
  const urgency = classifyDeadline(task);
  const items = task.items || [];
  const first = items[0] || {};
  const preview = first.customization?.previewImage;
  const isApproved = task.status === 'approved';
  const isBlocked = task.blockerStatus === 'active';
  const isQcRejected = task.qcStatus === 'rejected';

  let elapsed = task.productionTimeMinutes || 0;
  if (task.productionLastStartedAt) {
    const live = Math.round((Date.now() - new Date(task.productionLastStartedAt).getTime()) / 60000);
    elapsed += Math.max(0, live);
  }
  const elapsedLabel = elapsed > 60 ? `${Math.floor(elapsed / 60)}h ${elapsed % 60}m` : `${elapsed}m`;

  const bannerTint =
    urgency.bucket === 'overdue'
      ? 'from-rose-600 to-red-700'
      : urgency.bucket === 'due_today'
        ? 'from-amber-500 to-orange-600'
        : urgency.bucket === 'due_tomorrow'
          ? 'from-orange-500 to-amber-500'
          : 'from-blue-600 to-indigo-700';

  return (
    <div className="rounded-3xl bg-white border-2 border-slate-200 shadow-xl overflow-hidden">
      {/* Top gradient strip — colour scales with urgency */}
      <div className={`h-1.5 bg-gradient-to-r ${bannerTint}`} />

      <div className="grid md:grid-cols-[220px_1fr] gap-0">
        {/* Left: preview image. 220px fixed column on md+, full-width on mobile */}
        <div className="bg-slate-50 border-b md:border-b-0 md:border-r border-slate-200 flex items-center justify-center p-6">
          {preview ? (
            <a
              href={preview}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-44 h-44 rounded-2xl overflow-hidden bg-white border border-slate-200 hover:border-blue-400 hover:shadow-md transition"
            >
              <img src={preview} alt="Design" className="w-full h-full object-contain" />
            </a>
          ) : (
            <div className="w-44 h-44 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-300">
              <ImageIcon className="w-14 h-14" />
            </div>
          )}
        </div>

        {/* Right: details + primary action */}
        <div className="p-5 md:p-6">
          {/* Order ref + deadline */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Order</span>
              <span className="text-xl font-black font-mono text-slate-900">#{refShort}</span>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider ${urgency.tint.bg} ${urgency.tint.text} ${urgency.pulse ? 'animate-pulse' : ''}`}
            >
              {(urgency.bucket === 'overdue' || urgency.bucket === 'due_today') && (
                <AlertCircle className="w-3 h-3" />
              )}
              {urgency.label}
            </span>
          </div>

          <h3 className="mt-2 text-lg font-black text-slate-900 truncate">
            {first.name || 'Custom order'}
          </h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <TagChip>×{first.quantity || 1}</TagChip>
            {first.customization?.size && <TagChip>{first.customization.size}</TagChip>}
            {(first.customization?.fabricLabel || first.customization?.fabric) && (
              <TagChip>{first.customization.fabricLabel || first.customization.fabric}</TagChip>
            )}
            {first.customization?.placement && <TagChip>{first.customization.placement}</TagChip>}
            {items.length > 1 && <TagChip>+{items.length - 1} more item{items.length - 1 === 1 ? '' : 's'}</TagChip>}
          </div>

          {/* Status strip */}
          {isBlocked && (
            <div className="mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[12px] font-bold text-rose-700 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Blocked — your manager is notified
            </div>
          )}
          {isQcRejected && task.qcRejectionReason && (
            <div className="mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[12px] text-rose-700">
              <div className="flex items-center gap-2 font-bold mb-0.5">
                <AlertTriangle className="w-4 h-4" />
                QC rejected — please fix and re-submit
              </div>
              <p className="text-[11px] text-rose-600 italic">"{task.qcRejectionReason}"</p>
            </div>
          )}

          {/* Notes + elapsed */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!isApproved && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                <TimerReset className="w-3 h-3" />
                {elapsedLabel} elapsed
              </span>
            )}
            {task.productionNotes && (
              <span className="text-[11px] text-slate-600 italic truncate max-w-[480px]">
                📝 {task.productionNotes}
              </span>
            )}
          </div>

          {/* Per-layer downloads — defaults OPEN on the focus card so staff
              sees every file they can save for the task they're working on
              right now. Each layer is downloadable as original source, a
              print-DPI PNG, or JSON specs; a single "Download everything"
              ZIP sits at the top of the panel. */}
          {items.length > 0 && (
            <div className="mt-4 -mx-1">
              <DesignAssetDownloads
                item={first}
                orderRef={refShort}
                itemIndex={0}
                defaultOpen
              />
            </div>
          )}

          {/* Primary + secondary actions */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {isApproved ? (
              <button
                onClick={() => onAdvance('forward')}
                disabled={busy || isBlocked}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-black text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-lg shadow-blue-200 transition"
              >
                <Play className="w-4 h-4" />
                {busy ? 'Starting…' : 'Start work'}
              </button>
            ) : (
              <button
                onClick={onSubmitQc}
                disabled={busy || isBlocked}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-lg shadow-emerald-200 transition"
              >
                <Camera className="w-4 h-4" />
                Submit for QC
              </button>
            )}
            <button
              onClick={onFlagIssue}
              disabled={busy}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 transition"
            >
              <Flag className="w-3.5 h-3.5" /> Flag issue
            </button>
            {preview && (
              <a
                href={preview}
                download={`task-${refShort}.png`}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition"
              >
                <Download className="w-3.5 h-3.5" /> Design file
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Task Row (list variant) ───────────────────────────────────────────
// Wide row-card for the Up Next list. Reuses the existing TaskCard body
// in a horizontal layout so the list stays glanceable instead of a wall
// of small square tiles. `compact` tightens padding for the Awaiting-QC
// strip and for completed items.

function TaskRow({ task, busy, compact, isDone, onAdvance, onSubmitQc, onFlagIssue }: {
  task: any;
  busy: boolean;
  compact?: boolean;
  isDone?: boolean;
  onAdvance: (direction: 'forward' | 'backward') => void;
  onSubmitQc: () => void;
  onFlagIssue: () => void;
}) {
  const refShort = String(task._id || '').slice(-6).toUpperCase();
  const urgency = classifyDeadline(task);
  const items = task.items || [];
  const first = items[0] || {};
  const preview = first.customization?.previewImage;
  const isApproved = task.status === 'approved';
  const isBlocked = task.blockerStatus === 'active';
  const isQcPending = task.qcStatus === 'pending';
  const isQcRejected = task.qcStatus === 'rejected';
  const [chatOpen, setChatOpen] = useState(false);

  const ringCls = isDone
    ? 'border-emerald-200'
    : isBlocked
      ? 'border-rose-300 ring-1 ring-rose-200'
      : urgency.bucket === 'overdue'
        ? 'border-rose-400 ring-1 ring-rose-200'
        : urgency.bucket === 'due_today'
          ? 'border-amber-400 ring-1 ring-amber-200'
          : 'border-slate-200';

  return (
    <div className={`bg-white rounded-xl border ${ringCls} shadow-sm overflow-hidden`}>
      <div className={`flex gap-3 ${compact ? 'p-3' : 'p-4'}`}>
        {/* Preview thumbnail — 72/56 px depending on compact */}
        {preview ? (
          <a
            href={preview}
            target="_blank"
            rel="noopener noreferrer"
            className={`shrink-0 ${compact ? 'w-14 h-14' : 'w-[72px] h-[72px]'} rounded-lg overflow-hidden bg-slate-100 border border-slate-200 hover:border-blue-400 transition`}
          >
            <img src={preview} alt="Design" className="w-full h-full object-contain" />
          </a>
        ) : (
          <div className={`shrink-0 ${compact ? 'w-14 h-14' : 'w-[72px] h-[72px]'} rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400`}>
            <ImageIcon className="w-6 h-6" />
          </div>
        )}

        {/* Middle: identity + specs */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono font-black text-slate-900">#{refShort}</span>
            <span className="text-xs font-bold text-slate-700 truncate max-w-[240px]">
              {first.name || 'Custom order'}
            </span>
            {!isDone && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${urgency.tint.bg} ${urgency.tint.text} ${urgency.pulse ? 'animate-pulse' : ''}`}
              >
                {(urgency.bucket === 'overdue' || urgency.bucket === 'due_today') && (
                  <AlertCircle className="w-2.5 h-2.5" />
                )}
                {urgency.label}
              </span>
            )}
            {isQcPending && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800">
                <Clock className="w-2.5 h-2.5" /> Awaiting QC
              </span>
            )}
            {isQcRejected && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-700">
                <AlertTriangle className="w-2.5 h-2.5" /> QC Rejected
              </span>
            )}
            {isBlocked && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-700">
                <ShieldAlert className="w-2.5 h-2.5" /> Blocked
              </span>
            )}
            {isDone && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800">
                <CheckCircle2 className="w-2.5 h-2.5" /> Approved
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            <TagChip>×{first.quantity || 1}</TagChip>
            {first.customization?.size && <TagChip>{first.customization.size}</TagChip>}
            {(first.customization?.fabricLabel || first.customization?.fabric) && (
              <TagChip>{first.customization.fabricLabel || first.customization.fabric}</TagChip>
            )}
            {first.customization?.placement && <TagChip>{first.customization.placement}</TagChip>}
            {items.length > 1 && <TagChip>+{items.length - 1} more</TagChip>}
          </div>
          {isQcRejected && task.qcRejectionReason && (
            <p className="mt-1.5 text-[11px] text-rose-700 italic truncate" title={task.qcRejectionReason}>
              "{task.qcRejectionReason}"
            </p>
          )}
        </div>

        {/* Right: action buttons */}
        <div className="shrink-0 flex flex-col items-end justify-between gap-2">
          {!isDone && !isQcPending && (
            <div className="flex items-center gap-1.5">
              {isApproved ? (
                <button
                  onClick={() => onAdvance('forward')}
                  disabled={busy || isBlocked}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-black text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-sm shadow-blue-200 transition"
                >
                  <Play className="w-3 h-3" /> Start
                </button>
              ) : (
                <button
                  onClick={onSubmitQc}
                  disabled={busy || isBlocked}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-sm shadow-emerald-200 transition"
                >
                  <Camera className="w-3 h-3" /> Submit QC
                </button>
              )}
              <button
                onClick={onFlagIssue}
                disabled={busy}
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 disabled:opacity-50 transition"
                title="Flag issue"
              >
                <Flag className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setChatOpen(true)}
                className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition"
                title="Message customer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {isQcPending && (
            <span className="text-[11px] font-bold text-amber-700 italic">Waiting for manager</span>
          )}
          {task.productionDueDate && !isDone && (
            <span className="text-[10px] text-slate-500 font-semibold">
              Due {new Date(task.productionDueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </span>
          )}
        </div>
      </div>

      {/* Per-layer downloads — tucked behind a collapsible so the row
          stays scannable; staff expands when they need to grab a file. */}
      {!isDone && items[0] && (
        <div className="-mt-1 -mb-1">
          <DesignAssetDownloads
            item={items[0]}
            orderRef={refShort}
            itemIndex={0}
          />
        </div>
      )}

      {/* Chat modal — same one the card version used */}
      {chatOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4" onClick={() => setChatOpen(false)}>
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                Chat for order #{refShort}
              </h3>
              <button onClick={() => setChatOpen(false)} className="text-slate-400 hover:text-slate-700" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <OrderChatPanel
              orderId={String(task._id)}
              initialOrder={task}
              showHeader
              heightClass="h-80"
              hideViewOrderLink
            />
          </div>
        </div>
      )}
    </div>
  );
}

function TagChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[10px] font-bold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
      {children}
    </span>
  );
}

// ─── Task Card (legacy — kept for internal use elsewhere) ──────────────

interface TaskCardProps {
  task: any;
  column: 'todo' | 'in_progress' | 'done';
  busy: boolean;
  onAdvance: (direction: 'forward' | 'backward') => void;
  onSubmitQc: () => void;
  onFlagIssue: () => void;
}

function TaskCard({ task, column, busy, onAdvance, onSubmitQc, onFlagIssue }: TaskCardProps) {
  const items = task.items || [];
  const refShort = String(task._id || '').slice(-6).toUpperCase();
  const priority = task.productionPriority || 'medium';
  // Per-card chat modal — staff opens it from the card footer to reply to
  // the customer (or read the customer's question + system status updates).
  const [chatOpen, setChatOpen] = useState(false);
  const priorityMeta: any = {
    urgent: { color: '#dc2626', label: 'Urgent' },
    high: { color: '#ea580c', label: 'High' },
    medium: { color: '#ca8a04', label: 'Medium' },
    low: { color: '#16a34a', label: 'Low' },
  };
  const pri = priorityMeta[priority] || priorityMeta.medium;

  // Deadline classification — drives badge, ring, glow, and sort order.
  const urgency = classifyDeadline(task);
  const isHot = urgency.bucket === 'overdue' || urgency.bucket === 'due_today';

  const isBlocked = task.blockerStatus === 'active';
  const isQcPending = task.qcStatus === 'pending';
  const isQcRejected = task.qcStatus === 'rejected';

  // Time elapsed on this task
  let elapsed = task.productionTimeMinutes || 0;
  if (task.productionLastStartedAt) {
    const live = Math.round((Date.now() - new Date(task.productionLastStartedAt).getTime()) / 60000);
    elapsed += Math.max(0, live);
  }
  const elapsedLabel = elapsed > 60
    ? `${Math.floor(elapsed / 60)}h ${elapsed % 60}m`
    : `${elapsed}m`;

  // Card outer ring/border: blocker > overdue > due_today > urgency > default
  const outerCls = isBlocked
    ? 'border-rose-300 ring-2 ring-rose-200'
    : urgency.bucket === 'overdue'
      ? 'border-rose-500 ring-2 ring-rose-300 shadow-md shadow-rose-100'
      : urgency.bucket === 'due_today'
        ? 'border-amber-500 ring-2 ring-amber-300 shadow-md shadow-amber-100'
        : urgency.bucket === 'due_tomorrow'
          ? 'border-orange-300'
          : urgency.bucket === 'due_soon'
            ? 'border-yellow-200'
            : 'border-slate-200';

  return (
    <div className={`relative bg-white rounded-xl border ${outerCls} shadow-sm overflow-hidden transition-shadow ${isHot ? 'animate-pulse-soft' : ''}`}>
      {/* Hot-strip — solid colour bar along the LEFT edge of overdue / due-today
          cards so they pop out of a scrolling list at a glance. */}
      {isHot && (
        <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${
          urgency.bucket === 'overdue' ? 'bg-rose-600' : 'bg-amber-500'
        }`} />
      )}

      {/* Fresh-assignment banner — appears across the top of any approved
          task the staff hasn't started yet. Stands out so newly-assigned
          work doesn't get buried in a scrolling To Do list. */}
      {isFreshAssignment(task) && (
        <div className="px-3 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[10px] font-black uppercase tracking-wider flex items-center justify-between">
          <span>📥 New assignment — click Start Work when ready</span>
        </div>
      )}

      {/* Top strip — priority chip, order ref, prominent deadline pill */}
      <div className="flex items-center justify-between px-3 pt-2.5 pb-1.5 border-b border-slate-100">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider"
            style={{ backgroundColor: `${pri.color}15`, color: pri.color }}
          >
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: pri.color }} />
            {pri.label}
          </span>
          <span className="text-[10px] font-mono font-bold text-slate-500">#{refShort}</span>
        </div>
        {/* Big prominent deadline pill — colour-coded by urgency bucket. */}
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${urgency.tint.bg} ${urgency.tint.text} ${urgency.pulse ? 'animate-pulse' : ''}`}
          title={task.productionDueDate ? new Date(task.productionDueDate).toLocaleString() : 'No deadline set'}
        >
          {isHot && <AlertCircle className="w-2.5 h-2.5" />}
          {urgency.label}
        </span>
      </div>

      {task.customer?.name && (
        <div className="px-3 pt-2 text-xs font-semibold text-slate-800">
          {task.customer.name}
        </div>
      )}

      {/* Status banners */}
      {isBlocked && (
        <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 text-[11px] font-bold text-rose-700 flex items-center gap-1.5">
          <ShieldAlert className="w-3.5 h-3.5" />
          Blocked — your manager is notified
        </div>
      )}
      {isQcPending && (
        <div className="px-3 py-1.5 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-800 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          Awaiting QC approval
        </div>
      )}
      {isQcRejected && task.qcRejectionReason && (
        <div className="px-3 py-1.5 bg-rose-50 border-b border-rose-200 text-[11px] font-bold text-rose-700">
          <div className="flex items-center gap-1.5 mb-0.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            QC Rejected — please fix and re-submit
          </div>
          <p className="text-[10px] text-rose-600 font-medium italic">"{task.qcRejectionReason}"</p>
        </div>
      )}

      {/* Items */}
      <div className="p-3 space-y-2.5">
        {items.map((it: any, idx: number) => {
          const preview = it.customization?.previewImage;
          const customText = it.customization?.text;
          const designConfig = it.customization?.designConfig || {};
          const settings = designConfig.settings || {};
          const productColor = designConfig.baseColor || settings.productColor;
          return (
            <React.Fragment key={idx}>
            <div className="flex gap-2.5">
              {preview ? (
                <a
                  href={preview}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 w-16 h-16 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 hover:border-blue-400 hover:shadow-md transition"
                >
                  <img src={preview} alt="Design" className="w-full h-full object-contain" />
                </a>
              ) : (
                <div className="shrink-0 w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                  <ImageIcon className="w-5 h-5" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">{it.name}</p>
                <p className="text-[10px] font-mono text-slate-500 truncate">{it.sku}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">×{it.quantity}</span>
                  {it.customization?.size && (
                    <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">{it.customization.size}</span>
                  )}
                  {productColor && (
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">
                      <span className="h-2.5 w-2.5 rounded-full border border-slate-300" style={{ backgroundColor: productColor }} />
                      Product color
                    </span>
                  )}
                  {(it.customization?.fabricLabel || it.customization?.fabric || settings.fabric) && (
                    <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">{settings.fabricLabel || it.customization?.fabricLabel || it.customization?.fabric || settings.fabric}{settings.fabricMaterial ? ` · ${settings.fabricMaterial}` : ''}</span>
                  )}
                  {(it.customization?.shirtType || settings.shirtType) && (
                    <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">{settings.shirtTypeLabel || it.customization?.shirtType || settings.shirtType}</span>
                  )}
                  {it.customization?.placement && (
                    <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">{it.customization.placement}</span>
                  )}
                  {settings.printSize && (
                    <span className="text-[9px] font-bold bg-slate-100 text-slate-700 px-1 py-0.5 rounded">Print: {settings.printSize}</span>
                  )}
                </div>
                {customText && <p className="mt-1 text-[10px] text-slate-700">Print text: <span className="font-semibold">"{customText}"</span>{it.customization?.font ? ` · ${it.customization.font}` : ''}</p>}
                {preview && (
                  <a
                    href={preview}
                    download={`task-${refShort}-${idx + 1}.png`}
                    className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition"
                  >
                    <Download className="w-2.5 h-2.5" />
                    Download design
                  </a>
                )}
              </div>
            </div>
            <DesignAssetDownloads item={it} orderRef={refShort} itemIndex={idx} />
            </React.Fragment>
          );
        })}
      </div>

      {/* Production notes */}
      {task.productionNotes && (
        <div className="px-3 pb-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">Notes</p>
          <p className="text-[11px] text-slate-700 leading-snug">{task.productionNotes}</p>
        </div>
      )}

      {/* Elapsed time pill (only when in progress) */}
      {column === 'in_progress' && (
        <div className="px-3 pb-2">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
            <TimerReset className="w-3 h-3" />
            {elapsedLabel} elapsed
          </span>
        </div>
      )}

      {/* Actions */}
      <div className="flex border-t border-slate-100">
        {/* Message customer — always visible so staff can ask clarifying
            questions without leaving the kanban. */}
        <button
          onClick={() => setChatOpen(true)}
          aria-label={`Message customer about order ${refShort}`}
          className="min-h-11 min-w-11 px-3 py-2 text-[11px] font-bold text-blue-700 hover:bg-blue-50 border-r border-slate-100 transition"
          title="Open chat with the customer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
        </button>
        {column !== 'todo' && !isQcPending && (
          <button
            onClick={() => onAdvance('backward')}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50 border-r border-slate-100 transition"
          >
            <ChevronLeft className="w-3 h-3" />
            Back
          </button>
        )}
        {column === 'todo' && (
          <button
            onClick={() => onAdvance('forward')}
            disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-black text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 transition"
          >
            {busy ? 'Starting…' : <><Play className="w-3 h-3" /> Start work</>}
          </button>
        )}
        {column === 'in_progress' && !isQcPending && !isBlocked && (
          <>
            <button
              onClick={onSubmitQc}
              disabled={busy}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 border-r border-slate-100 transition"
            >
              <Camera className="w-3 h-3" /> Submit for QC
            </button>
            <button
              onClick={onFlagIssue}
              disabled={busy}
              className="px-3 py-2 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50 transition"
              title="Flag a blocker"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        {column === 'in_progress' && isQcPending && (
          <div className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold text-amber-700 bg-amber-50">
            <Clock className="w-3 h-3" />
            Waiting for QC approval
          </div>
        )}
        {column === 'in_progress' && isBlocked && (
          <div className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold text-rose-700 bg-rose-50">
            <ShieldAlert className="w-3 h-3" />
            Waiting for manager to unblock
          </div>
        )}
        {column === 'done' && (
          <div className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-[11px] font-bold text-emerald-700 bg-emerald-50">
            <CheckCircle2 className="w-3 h-3" />
            Manager-approved
          </div>
        )}
      </div>

      {/* Order chat modal — opens when staff clicks the message icon.
          Same OrderChatPanel everyone uses so the conversation history is
          the single source of truth across customer/admin/staff. */}
      {chatOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4" onClick={() => setChatOpen(false)}>
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                Chat for order #{refShort}
              </h3>
              <button onClick={() => setChatOpen(false)} className="text-slate-400 hover:text-slate-700" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <OrderChatPanel
              orderId={String(task._id)}
              initialOrder={task}
              showHeader
              heightClass="h-80"
              hideViewOrderLink
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ─── QC Photo Modal ────────────────────────────────────────────────────

function QcPhotoModal({
  task,
  onClose,
  onSubmitted,
}: {
  task: any;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = useState<string>('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file?: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('File too large. Keep under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result || '');
      // Compress slightly to keep under upload limit and to reduce payload
      const img = new Image();
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setPreview(data);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        setPreview(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => setPreview(data);
      img.src = data;
    };
    reader.readAsDataURL(file);
  };

  const submit = async () => {
    if (!preview) {
      setError('Take or upload a photo first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitQcPhoto(String(task._id), preview, note.trim());
      onSubmitted();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-gradient-to-br from-emerald-50 to-blue-50/40">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-emerald-600" />
            <h3 className="font-black text-slate-900">Submit Finished-Product Photo</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-600 leading-snug">
            Take a clear photo of the completed item next to its workorder (or a clean white surface). Your manager reviews this before the order is shipped.
          </p>

          {preview ? (
            <div className="relative rounded-xl overflow-hidden border border-slate-200">
              <img src={preview} alt="Preview" className="w-full max-h-[40vh] object-contain bg-slate-100" />
              <button
                onClick={() => setPreview('')}
                className="absolute top-2 right-2 bg-white/90 backdrop-blur-sm px-2 py-1 rounded-lg text-[10px] font-bold text-slate-700 hover:bg-white border border-slate-200"
              >
                Retake
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => cameraRef.current?.click()}
                className="flex flex-col items-center gap-2 p-6 rounded-xl bg-emerald-50 border-2 border-dashed border-emerald-300 text-emerald-700 hover:bg-emerald-100 transition"
              >
                <Camera className="w-7 h-7" />
                <span className="text-xs font-black">Use camera</span>
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex flex-col items-center gap-2 p-6 rounded-xl bg-blue-50 border-2 border-dashed border-blue-300 text-blue-700 hover:bg-blue-100 transition"
              >
                <Upload className="w-7 h-7" />
                <span className="text-xs font-black">Upload file</span>
              </button>
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
            </div>
          )}

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Optional note for manager
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Anything the manager should know? (e.g. substituted material, slight color shift)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
          </div>

          {error && (
            <div className="flex items-start gap-1.5 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5" />
              {error}
            </div>
          )}
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex gap-2 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!preview || submitting}
            className="px-5 py-2 rounded-lg text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 shadow-md shadow-emerald-200"
          >
            {submitting ? 'Submitting…' : 'Submit for QC review'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Flag Issue Modal ──────────────────────────────────────────────────

function FlagIssueModal({
  task,
  onClose,
  onFlagged,
}: {
  task: any;
  onClose: () => void;
  onFlagged: () => void;
}) {
  const [reason, setReason] = useState(BLOCKER_REASONS[0].value);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!note.trim() && reason === 'other') {
      setError('Please describe the issue.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await flagBlocker(String(task._id), reason, note.trim());
      onFlagged();
    } catch (err: any) {
      setError(err?.message || 'Failed to flag issue');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-gradient-to-br from-rose-50 to-orange-50">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-rose-600" />
            <h3 className="font-black text-slate-900">Flag an Issue</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-xs text-slate-600 leading-snug">
            Flagging a task as blocked pauses it and bumps it to <strong>urgent</strong> on your manager's queue. Use this when you can't continue (out of material, machine down, design unclear).
          </p>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">Reason</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm font-bold bg-white"
            >
              {BLOCKER_REASONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Details {reason === 'other' && <span className="text-rose-600">(required)</span>}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="What exactly is blocking you?"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
          </div>

          {error && (
            <div className="flex items-start gap-1.5 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5" />
              {error}
            </div>
          )}
        </div>
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex gap-2 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={submitting}
            className="px-5 py-2 rounded-lg text-xs font-black text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 shadow-md shadow-rose-200"
          >
            {submitting ? 'Flagging…' : 'Flag as blocked'}
          </button>
        </div>
      </div>
    </div>
  );
}
