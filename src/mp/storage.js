// Persistent browser settings for AEGIS Multiplayer & LAN fan mod.
// All preferences are saved locally in the user's browser (localStorage).

const SETTINGS_KEY = 'aegis.mp.settings.v1'
const TAB_ID_KEY = 'aegis.mp.tabClientId.v1'

export const DEFAULT_SETTINGS = {
  username: '',
  mode: 'online', // 'online' | 'lan'
  lanTransport: 'auto', // 'auto' | 'supabase' | 'local' | 'local-tabs'
  lanRoomCode: 'AEGIS-LAN',
  lanServerUrl: 'ws://127.0.0.1:4174/ws',
  showRemoteNames: true,
  showHudBadge: true,
  syncDestruction: true,
  inviteSounds: true,
  customSupabaseUrl: '',
  customSupabaseAnonKey: ''
}

export function getClientId() {
  try {
    let id = sessionStorage.getItem(TAB_ID_KEY)
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'p_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36)
      sessionStorage.setItem(TAB_ID_KEY, id)
    }
    return id
  } catch {
    return 'p_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36)
  }
}

export function normalizeName(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 18)
}

export function nameKey(raw) {
  return normalizeName(raw).toLocaleLowerCase('tr-TR')
}

export function validateUsername(raw) {
  const clean = normalizeName(raw)
  if (clean.length < 2) {
    return { ok: false, error: 'Oyuncu ismi en az 2 karakter olmalıdır.', value: clean }
  }
  if (clean.length > 18) {
    return { ok: false, error: 'Oyuncu ismi en fazla 18 karakter olabilir.', value: clean }
  }
  if (!/^[a-zA-Z0-9ğüşıöçĞÜŞİÖÇ._ -]+$/.test(clean)) {
    return { ok: false, error: 'İsimde sadece harf, rakam, boşluk, nokta, tire veya alt çizgi kullanabilirsiniz.', value: clean }
  }
  return { ok: true, value: clean }
}

export function normalizeRoomCode(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24)
  return cleaned || 'AEGIS-LAN'
}

export function loadMpSettings() {
  const out = { ...DEFAULT_SETTINGS }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return out
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return out
    if (typeof parsed.username === 'string') out.username = normalizeName(parsed.username)
    if (parsed.mode === 'online' || parsed.mode === 'lan') out.mode = parsed.mode
    if (['auto', 'supabase', 'local', 'local-tabs'].includes(parsed.lanTransport)) {
      out.lanTransport = parsed.lanTransport
    }
    if (typeof parsed.lanRoomCode === 'string') out.lanRoomCode = normalizeRoomCode(parsed.lanRoomCode)
    if (typeof parsed.lanServerUrl === 'string' && parsed.lanServerUrl.trim()) {
      out.lanServerUrl = parsed.lanServerUrl.trim().slice(0, 160)
    }
    for (const flag of ['showRemoteNames', 'showHudBadge', 'syncDestruction', 'inviteSounds']) {
      if (typeof parsed[flag] === 'boolean') out[flag] = parsed[flag]
    }
    if (typeof parsed.customSupabaseUrl === 'string') {
      out.customSupabaseUrl = parsed.customSupabaseUrl.trim().slice(0, 200)
    }
    if (typeof parsed.customSupabaseAnonKey === 'string') {
      out.customSupabaseAnonKey = parsed.customSupabaseAnonKey.trim().slice(0, 400)
    }
  } catch {
    // Ignore storage errors (private browsing / quota).
  }
  return out
}

export function saveMpSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS,
      ...settings,
      username: normalizeName(settings.username),
      lanRoomCode: normalizeRoomCode(settings.lanRoomCode)
    }))
    return true
  } catch {
    return false
  }
}

export function resetMpSettings() {
  try {
    localStorage.removeItem(SETTINGS_KEY)
  } catch {}
  return { ...DEFAULT_SETTINGS }
}
