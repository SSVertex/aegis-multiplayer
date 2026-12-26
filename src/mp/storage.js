// Persistent browser settings for AEGIS Online Multiplayer.
// All preferences are saved locally in localStorage.

import { ARMOR_SKINS } from './skins.js'

const SETTINGS_KEY = 'aegis.mp.settings.v2'
const TAB_ID_KEY = 'aegis.mp.tabClientId.v1'
const VALID_SKIN_IDS = new Set(ARMOR_SKINS.map(s => s.id))

export const DEFAULT_SETTINGS = {
  username: '',
  skin: 'default',
  pvp: true,
  showRemoteNames: true,
  showHudBadge: true,
  syncDestruction: true,
  customSupabaseUrl: '',
  customSupabaseAnonKey: ''
}

export function getClientId() {
  try {
    let id = sessionStorage.getItem(TAB_ID_KEY)
    if (!id) {
      id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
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
  return normalizeName(raw).toLowerCase()
}

export function validateUsername(raw) {
  const clean = normalizeName(raw)
  if (clean.length < 2) {
    return { ok: false, error: 'Username must be at least 2 characters.', value: clean }
  }
  if (clean.length > 18) {
    return { ok: false, error: 'Username must be at most 18 characters.', value: clean }
  }
  if (!/^[a-zA-Z0-9._ -]+$/.test(clean)) {
    return { ok: false, error: 'Use only letters, numbers, spaces, dots, hyphens, or underscores.', value: clean }
  }
  return { ok: true, value: clean }
}

export function loadMpSettings() {
  const out = { ...DEFAULT_SETTINGS }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return out
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return out
    if (typeof parsed.username === 'string') out.username = normalizeName(parsed.username)
    if (typeof parsed.skin === 'string' && VALID_SKIN_IDS.has(parsed.skin)) out.skin = parsed.skin
    for (const flag of ['pvp', 'showRemoteNames', 'showHudBadge', 'syncDestruction']) {
      if (typeof parsed[flag] === 'boolean') out[flag] = parsed[flag]
    }
    if (typeof parsed.customSupabaseUrl === 'string') {
      out.customSupabaseUrl = parsed.customSupabaseUrl.trim().slice(0, 200)
    }
    if (typeof parsed.customSupabaseAnonKey === 'string') {
      out.customSupabaseAnonKey = parsed.customSupabaseAnonKey.trim().slice(0, 400)
    }
  } catch {
    // Ignore storage access errors (private mode / quota).
  }
  return out
}

export function saveMpSettings(settings) {
  try {
    const skin = VALID_SKIN_IDS.has(settings?.skin) ? settings.skin : 'default'
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      ...DEFAULT_SETTINGS,
      ...settings,
      username: normalizeName(settings?.username),
      skin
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
