export type SeasonId = 'summer' | 'autumn' | 'winter' | 'spring'

export type Season = {
  id: SeasonId
  name: string
  month: string
  /** What the road is like, in a few words. */
  road: string
  /** Peak friction on the road, the grass verge, and in the forest. */
  grip: { road: number; verge: number; forest: number }
  /** How far a tire must slide before it grips best. Loose surfaces need more. */
  slip: number
  /** Rolling drag on soft ground, as a share of the wheel's load. */
  soft: number
  /** Height of the plowed snow beside the road, in meters. */
  snow: number
}

export const SEASONS: Record<SeasonId, Season> = {
  summer: { id: 'summer', name: 'Summer', month: 'August', road: 'Dry gravel', grip: { road: 0.86, verge: 0.56, forest: 0.5 }, slip: 1, soft: 0.1, snow: 0 },
  autumn: { id: 'autumn', name: 'Autumn', month: 'October', road: 'Wet gravel and leaves', grip: { road: 0.7, verge: 0.44, forest: 0.4 }, slip: 1.05, soft: 0.13, snow: 0 },
  winter: { id: 'winter', name: 'Winter', month: 'February', road: 'Packed snow, studded tires', grip: { road: 0.55, verge: 0.36, forest: 0.32 }, slip: 1.25, soft: 0.28, snow: 0.55 },
  spring: { id: 'spring', name: 'Spring', month: 'April', road: 'Thawing mud', grip: { road: 0.62, verge: 0.4, forest: 0.36 }, slip: 1.15, soft: 0.17, snow: 0 },
}
