// Formatação, classificação de status e utilidades compartilhadas pela UI.

export const STATUS = {
  running: { key: 'running', label: 'Running', color: 'var(--yellow)', icon: 'running' },
  queued: { key: 'queued', label: 'Queued', color: 'var(--gray)', icon: 'clock' },
  success: { key: 'success', label: 'Success', color: 'var(--green)', icon: 'check' },
  failure: { key: 'failure', label: 'Failed', color: 'var(--red)', icon: 'x' },
  cancelled: { key: 'cancelled', label: 'Cancelled', color: 'var(--gray)', icon: 'stop' },
  attention: { key: 'attention', label: 'Action required', color: 'var(--yellow)', icon: 'alert' },
  skipped: { key: 'skipped', label: 'Skipped', color: 'var(--text-dim)', icon: 'skip' },
};

export const STATUS_ORDER = ['running', 'queued', 'failure', 'attention', 'success', 'cancelled', 'skipped'];

export function statusOf(run) {
  if (run.status === 'in_progress') return STATUS.running;
  if (run.status === 'queued' || run.status === 'pending' || run.status === 'requested') return STATUS.queued;
  if (run.status === 'waiting' || run.conclusion === 'action_required') return STATUS.attention;
  switch (run.conclusion) {
    case 'success': return STATUS.success;
    case 'failure':
    case 'timed_out':
    case 'startup_failure': return STATUS.failure;
    case 'cancelled': return STATUS.cancelled;
    case 'skipped':
    case 'neutral':
    case 'stale': return STATUS.skipped;
    default: return run.status === 'completed' ? STATUS.skipped : STATUS.queued;
  }
}

export function isFailure(run) {
  return statusOf(run).key === 'failure';
}

export function isActive(run) {
  const k = statusOf(run).key;
  return k === 'running' || k === 'queued';
}

export function relativeTime(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.round((Date.now() - then) / 1000);
  if (diff < 5) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  const min = Math.round(diff / 60);
  if (min < 60) return `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(then).toLocaleDateString('en-US', { day: '2-digit', month: 'short' });
}

export function duration(run) {
  const start = new Date(run.startedAt || run.createdAt).getTime();
  const end = isActive(run) ? Date.now() : new Date(run.updatedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return '';
  const s = Math.max(0, Math.round((end - start) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m}m ${rest}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
}
