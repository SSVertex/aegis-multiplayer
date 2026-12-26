// Cosmetic armor skins with optional special abilities.
// Palettes change material colors only. Abilities are separate, balanced moves
// with cooldowns. Default, Mark XLII and Grey stay purely cosmetic.
// Slot order matches hero.js / suits.js:
// [rubber, dark, shell, edge, accent, ceramic, vent, strip, light, brass, gold, alloy]

export const ARMOR_ABILITY_KEY = 'Digit8'
export const ARMOR_ABILITY_KEY_LABEL = '8'

export const ARMOR_SKINS = [
  {
    id: 'default',
    label: 'Suit Default',
    swatch: '#c81d25',
    accent: '#ffbd52',
    palette: null,
    ability: null
  },
  {
    id: 'mk42',
    label: 'Mark XLII',
    swatch: '#d6a44e',
    accent: '#9c141c',
    palette: [0x17110d, 0x3e3129, 0xd4a455, 0xebd09a, 0x9c141c, 0x875f28, 0x100c09, 0x75e2ff, 0xe3faff, 0xb51b24, 0xf2cf7e, 0x8a6d3b],
    ability: null
  },
  {
    id: 'grey',
    label: 'Grey',
    swatch: '#8a9098',
    accent: '#d5dbe2',
    palette: [0x1b1d20, 0x4a4f55, 0x8a9098, 0xc3c9d1, 0x6e747c, 0x3a3e44, 0x141619, 0xbfe8ff, 0xeef5ff, 0x9aa1aa, 0xd5dbe2, 0x70767e],
    ability: null
  },
  {
    id: 'cyberneon',
    label: 'Cyber Neon',
    swatch: '#12e6ff',
    accent: '#ff2bd6',
    palette: [0x070a12, 0x122033, 0x12d7f2, 0xf2f7ff, 0xff2bd6, 0x0a3a52, 0x05070c, 0x54f6ff, 0xd8fbff, 0x1d2a3d, 0xff49da, 0x2c88a8],
    ability: {
      id: 'emp',
      label: 'EMP Pulse',
      kind: 'emp',
      key: ARMOR_ABILITY_KEY,
      cooldown: 14,
      radius: 12,
      damage: 34,
      color: 0x22f0ff,
      description: 'Discharges a 12 m EMP ring. Damages targets and structures outside Safe Zones.'
    }
  },
  {
    id: 'goldobsidian',
    label: 'Gold Obsidian',
    swatch: '#1b1610',
    accent: '#f4c65a',
    palette: [0x090807, 0x1c1712, 0x1a1611, 0xf4c65a, 0xc9922f, 0x0d0b08, 0x050404, 0xffd98a, 0xfff0c0, 0xe0b04a, 0xffd36a, 0x6b5327],
    ability: {
      id: 'shield',
      label: 'Obsidian Shield',
      kind: 'shield',
      key: ARMOR_ABILITY_KEY,
      cooldown: 18,
      duration: 1.8,
      color: 0xffcf6a,
      description: 'Forms a reactive shield burst. Blocks incoming damage for 1.8 s.'
    }
  },
  {
    id: 'arcticcamo',
    label: 'Arctic Camo',
    swatch: '#dfeef7',
    accent: '#6fb7d8',
    palette: [0x1a2228, 0x7d8c96, 0xe8f1f6, 0xb4c5cf, 0x6fb7d8, 0x55656f, 0x0e1418, 0xbff0ff, 0xf2fbff, 0x9aa9b3, 0xd9edf7, 0x76858f],
    ability: {
      id: 'dash',
      label: 'Glacier Dash',
      kind: 'dash',
      key: ARMOR_ABILITY_KEY,
      cooldown: 9,
      impulse: 30,
      color: 0xbfeaff,
      description: 'Surges forward in a short frozen dash.'
    }
  },
  {
    id: 'crimsoncarbon',
    label: 'Crimson Carbon',
    swatch: '#7a0a12',
    accent: '#ff4040',
    palette: [0x080808, 0x1e1416, 0x4a0a0f, 0xd7a2a2, 0xff3030, 0x2a0608, 0x040304, 0xff8a6a, 0xffe0d6, 0x8a2a2a, 0xff5a4a, 0x3a2a2c],
    ability: {
      id: 'arc',
      label: 'Thermal Arc',
      kind: 'arc',
      key: ARMOR_ABILITY_KEY,
      cooldown: 12,
      range: 70,
      damage: 42,
      color: 0xff5a2a,
      description: 'Fires a focused thermal arc up to 70 m. Damages targets and structures outside Safe Zones.'
    }
  },
  {
    id: 'solarflare',
    label: 'Solar Flare',
    swatch: '#ff8a1e',
    accent: '#ffe89a',
    palette: [0x150b04, 0x3a1e08, 0xff8a1e, 0xffe0a0, 0xffd238, 0x7a3208, 0x0c0602, 0xffe98a, 0xfff7d6, 0xe08a22, 0xfff08a, 0x9a6220],
    ability: {
      id: 'nova',
      label: 'Solar Nova',
      kind: 'nova',
      key: ARMOR_ABILITY_KEY,
      cooldown: 17,
      radius: 15,
      damage: 40,
      color: 0xffb02e,
      description: 'Releases a 15 m solar nova. Damages targets and structures outside Safe Zones.'
    }
  },
  {
    id: 'stealthhex',
    label: 'Stealth Hex',
    swatch: '#2a1f3d',
    accent: '#9b5cff',
    palette: [0x07050c, 0x1a1426, 0x2c2044, 0x9b5cff, 0x6a3ad8, 0x120e1c, 0x030206, 0xc49bff, 0xeadcff, 0x4d3a78, 0x9b5cff, 0x32284a],
    ability: {
      id: 'hex',
      label: 'Hex Disrupt',
      kind: 'hex',
      key: ARMOR_ABILITY_KEY,
      cooldown: 15,
      radius: 10,
      damage: 28,
      color: 0xa060ff,
      description: 'Sends a 10 m hex pulse. Damages targets and structures outside Safe Zones.'
    }
  },
  {
    id: 'plasmacobalt',
    label: 'Plasma Cobalt',
    swatch: '#1b4fd8',
    accent: '#8fdcff',
    palette: [0x060b16, 0x122544, 0x1b4fd8, 0xcfe6ff, 0x57b8ff, 0x0b1e3a, 0x03060c, 0x8fdcff, 0xe6f6ff, 0x2a5aa8, 0x8fdcff, 0x33507a],
    ability: {
      id: 'overdrive',
      label: 'Plasma Overdrive',
      kind: 'overdrive',
      key: ARMOR_ABILITY_KEY,
      cooldown: 11,
      impulse: 40,
      color: 0x3d8bff,
      description: 'Launches forward with a plasma overdrive burst.'
    }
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
