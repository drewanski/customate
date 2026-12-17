import React, { useCallback, useEffect, useState } from 'react';
import { Sparkles, Loader2, UserCheck } from 'lucide-react';
import { getSystemConfig, updateSystemConfig, getProductionTeam } from '../../api';

/**
 * Compact control for the autoAssignEnabled system setting.
 *
 * Two modes:
 *   SINGLE-OPERATOR MODE (one active production_staff) —
 *     A non-interactive chip saying "Routing → <staff name>". The toggle
 *     is hidden because there's no decision to make: orders can only go
 *     to that one person, and the backend's single-operator fallback
 *     routes them even when autoAssignEnabled is false. Pretending the
 *     admin can turn it off is misleading.
 *
 *   MULTI-OPERATOR MODE (two or more active production_staff) —
 *     The original toggle. When ON, approving an order picks the staff
 *     member with the lowest active-task count. When OFF, admin must
 *     pick manually via the Schedule modal.
 */
export function AutoAssignToggle() {
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Team awareness — count active production_staff so we can collapse
  // the toggle into an informational chip in the single-operator case.
  const [staffCount, setStaffCount] = useState<number | null>(null);
  const [soloStaffName, setSoloStaffName] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, team] = await Promise.all([
        getSystemConfig(),
        getProductionTeam().catch(() => []), // non-fatal: toggle still works
      ]);
      setEnabled(!!cfg.autoAssignEnabled);
      if (Array.isArray(team)) {
        const staff = team.filter((m: any) => m.role === 'production_staff');
        setStaffCount(staff.length);
        if (staff.length === 1) setSoloStaffName(staff[0].name || 'Production Staff');
      }
    } catch (err: any) {
      setError(err?.message || 'Could not load config');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async () => {
    const next = !enabled;
    setSaving(true);
    setError(null);
    setEnabled(next); // optimistic
    try {
      await updateSystemConfig({ autoAssignEnabled: next });
    } catch (err: any) {
      setEnabled(!next); // revert
      setError(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  // ── Single-operator mode: no toggle, just a chip. ────────────────────
  if (!loading && staffCount === 1) {
    return (
      <div
        className="inline-flex items-center gap-2 px-3 py-2 rounded-full text-xs font-bold border border-emerald-300 bg-emerald-50 text-emerald-700"
        title={`${soloStaffName} is the only active production staff — all approved orders route to them automatically.`}
      >
        <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
        <span>Routing → {soloStaffName}</span>
        <span className="text-[9px] font-black uppercase tracking-wider bg-emerald-600 text-white px-1.5 py-0.5 rounded-full">
          auto
        </span>
      </div>
    );
  }

  // ── Zero-operator warning — admin needs to seed/create a staff user. ─
  if (!loading && staffCount === 0) {
    return (
      <div
        className="inline-flex items-center gap-2 px-3 py-2 rounded-full text-xs font-bold border border-amber-300 bg-amber-50 text-amber-800"
        title="No production_staff users exist — orders can't be auto-assigned. Create one in Accounts."
      >
        <Sparkles className="w-3.5 h-3.5 text-amber-600" />
        <span>No production staff yet</span>
      </div>
    );
  }

  // ── Multi-operator mode: original toggle. ────────────────────────────
  return (
    <button
      onClick={toggle}
      disabled={loading || saving}
      className={`inline-flex items-center gap-2 px-3 py-2 rounded-full text-xs font-bold border transition ${
        enabled
          ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
          : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
      } disabled:opacity-50`}
      title={`When ON, approved orders are auto-assigned to the staff member with the lowest current load${
        staffCount != null ? ` (${staffCount} active operators)` : ''
      }.`}
    >
      {saving ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : (
        <Sparkles className={`w-3.5 h-3.5 ${enabled ? 'text-emerald-600' : 'text-slate-400'}`} />
      )}
      <span>Auto-assign on approval</span>
      <span
        className={`relative inline-flex items-center w-8 h-4 rounded-full transition-colors ${
          enabled ? 'bg-emerald-500' : 'bg-slate-300'
        }`}
        aria-hidden="true"
      >
        <span
          className={`absolute top-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-all ${
            enabled ? 'left-4' : 'left-0.5'
          }`}
        />
      </span>
      {error && <span className="text-rose-600 text-[10px] ml-1">{error}</span>}
    </button>
  );
}
