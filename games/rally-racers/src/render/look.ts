import type { SeasonId } from '../season'

/** How each season looks. Colors multiply the photographed textures. */
export type Look = {
  sun: number; sunColor: number; sky: number; light: number; exposure: number
  /** The air's color at the horizon, how thick it is per meter, how much mist lies in the low land, and how it glows toward the sun. */
  fog: number; haze: number; mist: number; glow: number
  /** How dark the clouds' shadows are, from 0 to 1. */
  clouds: number
  road: number; track: number; forest: number; field: number; water: number
  /** 0 is dry, 1 is soaked. */
  wet: number
  birch: number; spruce: number; pine: number; grass: number; canopy: number
  bareBirch: boolean; snow: number
  floor: 'forest' | 'leaves' | 'snow'
  dust: number; dustAmount: number
  /** How strong the sun's disc and glare are, and how warm the film is. */
  disc: number; warm: number
}

export const LOOKS: Record<SeasonId, Look> = {
  summer: {
    sun: 3.6, sunColor: 0xfff0d8, sky: 1.25, light: 0.75, exposure: 0.95, fog: 0xb4c4d4, haze: 0.0009, mist: 0.0008, glow: 0.7, clouds: 0.75,
    road: 0xd2c8ba, track: 0xdad0c2, forest: 0xd8dcc0, field: 0x98ac64, water: 0x1d3038, wet: 0,
    birch: 0x8fae4c, spruce: 0xe8f0d8, pine: 0xf4f8e4, grass: 0xb4c884, canopy: 0x2c3a20, bareBirch: false, snow: 0, floor: 'forest', dust: 0xc9b49a, dustAmount: 1.9, disc: 1, warm: 0.02,
  },
  autumn: {
    sun: 3.6, sunColor: 0xffdcb0, sky: 1.15, light: 0.55, exposure: 0.95, fog: 0xb9c6d2, haze: 0.0012, mist: 0.004, glow: 0.9, clouds: 0.5,
    road: 0xd8c8b4, track: 0xc4b4a2, forest: 0xe8dcc8, field: 0xd8c488, water: 0x1a2a33, wet: 0.55,
    birch: 0xe8a820, spruce: 0xdce4cc, pine: 0xecf0dc, grass: 0xe4c47c, canopy: 0x4c4a20, bareBirch: false, snow: 0, floor: 'leaves', dust: 0x8f8274, dustAmount: 0.45, disc: 0.15, warm: 0.04,
  },
  winter: {
    sun: 2.9, sunColor: 0xffd9b0, sky: 1.15, light: 0.7, exposure: 1, fog: 0xb4c2d0, haze: 0.0015, mist: 0.002, glow: 0.8, clouds: 0,
    road: 0xffffff, track: 0xe8f0f8, forest: 0xffffff, field: 0xffffff, water: 0xdfe8f0, wet: 0.25,
    birch: 0xffffff, spruce: 0xc4d0c0, pine: 0xd4dccc, grass: 0xb09a78, canopy: 0x8d9a9c, bareBirch: true, snow: 1, floor: 'snow', dust: 0xf4f8ff, dustAmount: 1, disc: 0.8, warm: 0.02,
  },
  spring: {
    sun: 1.3, sunColor: 0xfff2e4, sky: 1.2, light: 1.1, exposure: 1.2, fog: 0xa9b1bc, haze: 0.0019, mist: 0.004, glow: 0.15, clouds: 0,
    road: 0xc4b4a4, track: 0xa89888, forest: 0xd4c8b0, field: 0xd0bc8c, water: 0x242f38, wet: 0.8,
    birch: 0xffffff, spruce: 0xd8dcc4, pine: 0xe4e8d4, grass: 0xd8bc88, canopy: 0x4a4c34, bareBirch: true, snow: 0, floor: 'leaves', dust: 0x6e5c4c, dustAmount: 0.35, disc: 0, warm: 0,
  },
}
