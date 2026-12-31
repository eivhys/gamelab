import { type SeasonId, SEASONS } from '../src/season'
import { createWorld, unpack } from '../src/world'

// The project has no types for Node, and only this line needs it.
const { readFileSync } = await import('node:fs' as string)
const raw = await unpack(new Uint8Array(readFileSync(new URL('../assets/world.bin', import.meta.url))).buffer)
export const load = (season: SeasonId) => createWorld(raw.slice(0), SEASONS[season])
