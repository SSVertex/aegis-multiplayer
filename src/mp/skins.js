// Visual-only cosmetic armor skins.
// Strictly changes material palette colors — zero changes to stats, hitboxes, speed, or abilities.
// Slot order matches hero.js / suits.js:
// [rubber, dark, shell, edge, accent, ceramic, vent, strip, light, brass, gold, alloy]

export const ARMOR_SKINS = [
  {
    id: 'default',
    label: 'Suit Default',
    swatch: '#c81d25',
    accent: '#ffbd52',
    palette: null
  },
  {
    id: 'mk4',
    label: 'Mark IV',
    swatch: '#c9121a',
    accent: '#f0b848',
    palette: [0x110c0d, 0x3b2c2a, 0xc9121a, 0x9c8b78, 0xe01f27, 0x7a0c12, 0x090608, 0x76e6ff, 0xd8faff, 0xcfa04e, 0xf7cf6d, 0x9e7a39]
  },
  {
    id: 'mk6',
    label: 'Mark VI',
    swatch: '#9e0d18',
    accent: '#f2c15a',
    palette: [0x0f0b0e, 0x34292c, 0x9e0d18, 0x8f827c, 0xc41a28, 0x5c0710, 0x080507, 0x3ff0ff, 0xe2ffff, 0xc99c47, 0xf7d074, 0x8f6f36]
  },
  {
    id: 'mk7',
    label: 'Mark VII',
    swatch: '#b80f18',
    accent: '#d9b566',
    palette: [0x0d0e12, 0x4b515c, 0xb80f18, 0xb5bcc7, 0xd91c26, 0x6b080e, 0x070709, 0x55d8ff, 0xe6fbff, 0xc7a354, 0xf2d179, 0x8f99a8]
  },
  {
    id: 'mk42',
    label: 'Mark XLII',
    swatch: '#d6a44e',
    accent: '#9c141c',
    palette: [0x17110d, 0x3e3129, 0xd4a455, 0xebd09a, 0x9c141c, 0x875f28, 0x100c09, 0x75e2ff, 0xe3faff, 0xb51b24, 0xf2cf7e, 0x8a6d3b]
  },
  {
    id: 'mk46',
    label: 'Mark XLVI',
    swatch: '#a60a14',
    accent: '#63e3ff',
    palette: [0x08090c, 0x262930, 0xa60a14, 0x6e737c, 0xd41522, 0x59060c, 0x040406, 0x46e0ff, 0xd6f9ff, 0xb58f48, 0xebca6e, 0x565c66]
  },
  {
    id: 'mk50',
    label: 'Mark L',
    swatch: '#d4131d',
    accent: '#ffcf66',
    palette: [0x0d080a, 0x331c20, 0xd4131d, 0xa8917d, 0xf02430, 0x7d0a12, 0x080406, 0x5ee6ff, 0xe8fcff, 0xd9a84a, 0xffd978, 0xa67a30]
  },
  {
    id: 'mk85',
    label: 'Mark LXXXV',
    swatch: '#9c0b14',
    accent: '#ffd166',
    palette: [0x0a0709, 0x2e2322, 0x9c0b14, 0xb39a68, 0xc4141f, 0x5e060d, 0x060405, 0x7ae8ff, 0xf0fcff, 0xc99636, 0xffd76e, 0x9e7528]
  },
  {
    id: 'superior',
    label: 'Superior Iron Man',
    swatch: '#cf1723',
    accent: '#e3e8f0',
    palette: [0x14171c, 0x5b6370, 0xd11524, 0xe6ecf5, 0xf0293a, 0x7a0c17, 0x0d1014, 0x9eeaff, 0xf5fdff, 0xd7dfe8, 0xf2f6fc, 0x98a2b0]
  },
  {
    id: 'ultimate',
    label: 'Ultimate Iron Man',
    swatch: '#bf111b',
    accent: '#2ce0d7',
    palette: [0x0c0d11, 0x2b2f38, 0xbf111b, 0x949ba8, 0xe6202b, 0x630910, 0x07080a, 0x2ce0d7, 0xd9fffd, 0xcfa44e, 0xf2c968, 0x646b78]
  }
]

const SKIN_MAP = new Map(ARMOR_SKINS.map(s => [s.id, s]))

export function getSkinById(id) {
  return SKIN_MAP.get(id) || ARMOR_SKINS[0]
}

export function applySkinToHero(hero, skinId, baseSuitIndex = 0) {
  if (!hero) return
  const skin = getSkinById(skinId)
  if (typeof hero.setSkin === 'function') {
    hero.setSkin(skin.palette, baseSuitIndex)
  }
}
