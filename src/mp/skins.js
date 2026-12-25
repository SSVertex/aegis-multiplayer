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
    id: 'mk42',
    label: 'Mark XLII',
    swatch: '#d6a44e',
    accent: '#9c141c',
    palette: [0x17110d, 0x3e3129, 0xd4a455, 0xebd09a, 0x9c141c, 0x875f28, 0x100c09, 0x75e2ff, 0xe3faff, 0xb51b24, 0xf2cf7e, 0x8a6d3b]
  },
  {
    id: 'grey',
    label: 'Grey',
    swatch: '#8a9098',
    accent: '#d5dbe2',
    palette: [0x1b1d20, 0x4a4f55, 0x8a9098, 0xc3c9d1, 0x6e747c, 0x3a3e44, 0x141619, 0xbfe8ff, 0xeef5ff, 0x9aa1aa, 0xd5dbe2, 0x70767e]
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
