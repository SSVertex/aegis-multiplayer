// Shared 5-minute UTC world reset clock helpers.

export const WORLD_RESET_INTERVAL_SEC = 300

export function formatCountdown(seconds) {
  const s = Math.max(0, Math.ceil(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}
