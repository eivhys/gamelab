import { expect, test } from 'vitest'
import { type Input, createCar } from '../src/car'
import type { SeasonId } from '../src/season'
import { FINISH, START } from '../src/world'
import { createDriver } from './driver'
import { load } from './load'

const COAST: Input = { throttle: 0, brake: 0, steer: 0, handbrake: 0 }
const summer = load('summer')
const run = (car: ReturnType<typeof createCar>, input: Input, seconds: number) => { for (let i = 0; i < seconds * 60; i++) car.step(input, 1 / 60) }

test('the car rests on its springs', () => {
  const car = createCar(summer)
  run(car, COAST, 2)
  expect(car.speed()).toBeLessThan(0.05)
  expect(car.pos[1] - summer.at(car.s).y).toBeCloseTo(0.49, 1)
  expect(car.wheels.reduce((a, w) => a + w.load, 0) / 9.81).toBeCloseTo(1210, -2)
  expect(car.hits).toEqual([])
})

test('a careful driver finishes all 25 km without damage', () => {
  const car = createCar(summer, START), drive = createDriver(summer, 0.6)
  car.held = false
  let time = 0
  while (car.s < FINISH && time < 1500) { car.step(drive(car), 1 / 60); time += 1 / 60 }
  expect(car.s).toBeGreaterThanOrEqual(FINISH)
  // Mikkola averaged 127 km/h in 1985, so a careful run is slower than 12 minutes.
  expect(time / 60).toBeGreaterThan(12)
  expect(time / 60).toBeLessThan(19)
  expect(Math.min(...Object.values(car.health))).toBeGreaterThan(0.8)
}, 60_000)

test('stopping takes longest on snow', () => {
  const stop = (id: SeasonId) => {
    const world = load(id), car = createCar(world, 3000), f = car.forward()
    car.held = false
    car.vel = [f[0] * 22, f[1] * 22, f[2] * 22]
    for (const w of car.wheels) w.spin = 22 / 0.315
    const from = [...car.pos]
    for (let i = 0; i < 900 && car.speed() > 1; i++) car.step({ ...COAST, brake: 0.7 }, 1 / 60)
    return Math.hypot(car.pos[0] - from[0], car.pos[2] - from[2])
  }
  const [dry, wet, snow] = (['summer', 'autumn', 'winter'] as const).map(stop)
  expect(dry).toBeGreaterThan(20)
  expect(wet).toBeGreaterThan(dry)
  expect(snow).toBeGreaterThan(wet)
})

/** Drives into the closest thick tree at a given speed. */
function crash(speed: number) {
  const world = load('summer'), tree = world.solids(world.at(6900).x, world.at(6900).z, 30).find((o) => 'h' in o && o.r > 0.12)!
  const car = createCar(world, 6900)
  car.held = false
  const dx = tree.x - car.pos[0], dz = tree.z - car.pos[2], far = Math.hypot(dx, dz)
  car.pos = [tree.x - (dx / far) * 2.6, tree.y + 0.55, tree.z - (dz / far) * 2.6]
  const a = Math.atan2(-dx, -dz)
  car.rot = [0, Math.sin(a / 2), 0, Math.cos(a / 2)]
  car.vel = [(dx / far) * speed, 0, (dz / far) * speed]
  run(car, COAST, 1)
  return car
}

test('a hard crash ends the run, and a bump only hurts', () => {
  const wreck = crash(27), bump = crash(6)
  expect(wreck.dead()).toBe(true)
  expect(wreck.health.cooling).toBe(0)
  expect(bump.dead()).toBe(false)
  expect(bump.health.cooling).toBeLessThan(1)
  expect(bump.health.engine).toBeGreaterThan(0.6)
})

test('a leaking radiator cooks the engine', () => {
  const car = createCar(summer)
  car.health.cooling = 0
  run(car, { ...COAST, throttle: 1 }, 90)
  expect(car.engine.temp).toBeGreaterThan(125)
  expect(car.health.engine).toBeLessThan(1)
})

test('a broken gearbox stops the car from driving', () => {
  const car = createCar(summer, 60)
  car.held = false
  car.health.gearbox = 0
  run(car, { ...COAST, throttle: 1 }, 2)
  expect(car.speed()).toBeLessThan(3)
  expect(car.dead()).toBe(true)
})

test('damage robs power, and nothing turns into NaN', () => {
  const sprint = (hurt: boolean) => {
    const car = createCar(summer, 3400)
    car.held = false
    if (hurt) Object.assign(car.health, { engine: 0.2, turbo: 0, wheelFL: 0, tireRR: 0 })
    run(car, { ...COAST, throttle: 1 }, 3)
    expect(car.pos.every(Number.isFinite)).toBe(true)
    return car.speed()
  }
  expect(sprint(true)).toBeLessThan(sprint(false) * 0.75)
})

test('manual gears do what the driver says, within reason', () => {
  const car = createCar(summer, 3000), go = (o: Partial<Input>, seconds: number) => run(car, { ...COAST, direct: true, ...o }, seconds)
  car.held = false
  go({ gear: 0, throttle: 1 }, 1)
  expect(car.speed()).toBeLessThan(1)
  expect(car.engine.rpm).toBeGreaterThan(6000)
  go({ gear: 1, throttle: 1 }, 2.2)
  const quick = car.speed()
  expect(quick).toBeGreaterThan(6)
  // It never shifts up by itself, so the limiter holds the car back.
  expect(car.gear).toBe(1)
  go({ gear: 2, throttle: 1 }, 1.5)
  expect(car.gear).toBe(2)
  expect(car.speed()).toBeGreaterThan(quick)
  // First gear would wreck the engine at this speed. The car starts over in the middle of the road, as nobody steers.
  car.place(3000)
  car.gear = 2
  const f = car.forward()
  car.vel = [f[0] * 25, f[1] * 25, f[2] * 25]
  go({ gear: 1 }, 0.2)
  expect(car.gear).toBe(2)
  car.place(3000)
  go({ gear: -1, brake: 1 }, 1)
  expect(car.gear).toBe(-1)
  go({ gear: -1, throttle: 0.8 }, 2)
  const g = car.forward()
  expect(car.vel[0] * g[0] + car.vel[2] * g[2]).toBeLessThan(-1)
})

test('the clutch pedal lets the engine rev freely', () => {
  const pull = (clutch: number) => { const car = createCar(summer, 3000); car.held = false; run(car, { ...COAST, throttle: 1, gear: 1, clutch }, 1.5); return car }
  expect(pull(1).speed()).toBeLessThan(1)
  expect(pull(0).speed()).toBeGreaterThan(4)
})
