# Rally Racers

A solo time attack on Ouninpohja, the famous Finnish rally stage: 25.0 km from Kakaristo to Hämepohja, on the 1981-1985 route. You drive a 1984 Audi Sport Quattro in Group B trim. Pick a season, and beat your own best time. Each season keeps its own.

## Drive

| Control | Keyboard | Gamepad |
|---|---|---|
| Steer, gas, and brake | Arrows or WASD | Left stick and triggers |
| Handbrake | Space | A |
| Camera | C | Y |
| Look back | B | Right bumper |
| Get pushed back to the road, for 20 seconds | R | B |
| Pause | Esc | Start |
| Sound | M | |
| Shift up and down, with manual gears | E and Q | Bumpers. Look back moves to X |

Phones get buttons on the screen. The gearbox shifts by itself unless you pick manual gears in the menu. With the automatic one, hold the brake at a standstill to reverse. With manual gears, reverse is below neutral.

Numbers in the pace notes go from 1, a junction, to 6, nearly flat out. The co-driver uses your browser's voice.

Damage lasts the whole run, and nothing gets repaired. A holed radiator overheats the engine, a hurt gearbox shifts slowly and loses gears, bent steering pulls, and wheels come off. The run ends when the engine or gearbox dies.

## Drive on a sim rig

1. In the menu, set **View** to **First person** and **Gears** to **Manual**.
2. Select **Set up a wheel**, and use each control once when it's asked for. Skip what you don't have. Any wheel, pedals, and shifter that your browser sees as a gamepad should work, also as separate USB devices.
3. With three monitors, select **Screens** and enter their size, distance, and angle. The window must cover all three, for example with NVIDIA Surround or AMD Eyefinity.

- Paddles and an H-pattern shifter both work, and the one you moved last counts. An H-pattern lever between gears is neutral.
- The clutch pedal is optional. Without it, the clutch works by itself.
- A gear that would wreck the engine waits until the car is slow enough.
- With a wheel, steering is direct, without the help that keyboards and gamepads get.
- There's no force feedback, because browsers can't send it to wheels.

## What's real, and what isn't

- **Road and land:** real map and laser-scan data, with heights every 2 meters. Every crest is where it is in Finland today, so later roadworks are included. The road surface is smoothed, because the scanner's noise is larger than the real bumps.
- **Forest:** the mix, height, and density follow the national forest inventory. Single trees are placed at random. Pines and spruces are 3D scans, and birches are grown by a script.
- **Buildings:** real positions and outlines, with made-up walls and colors.
- **Car:** real dimensions, engine size, and layout. Audi never published everything, so the torque curve, gear ratios, springs, and tires are estimates. Tune them in `CAR` in `src/car.ts` and `SEASONS` in `src/season.ts`.

## Code

| Path | What it does |
|---|---|
| `src/world.ts` | Loads the land and answers what's at a spot: height, surface, and trees |
| `src/car.ts` | The car: suspension, tires, drivetrain, collisions, and damage, at 300 steps a second |
| `src/notes.ts` | Writes pace notes from the road's shape |
| `src/rig.ts` | Finds and reads the controls of a wheel, and works out what each of three screens shows |
| `src/render/air.ts` | Haze, mist, and cloud shadows. It replaces the fog in every material, so land, sky, and dust fade into the same color |
| `src/render/particles.ts` | Dust, spray, and smoke, which the sun lights and trees shade. Stones and snowflakes |
| `src/render/cabin.ts` | The inside of the car, with working gauges, hands, and gear lever |
| `src/render/plants.ts` | Trees in three levels of detail, and undergrowth. Models up to 24 m, simpler ones up to 58 m, then photos of the models from six sides |
| `src/render/light.ts` | One sun with two shadow maps: a sharp one near the car, and a wide one for the forest |
| `src/render/lens.ts` | The camera: contact shadows, glow, motion blur, soft distance, film colors, and grain |
| `src/render/` | The rest of what you see. The car is built in code |
| `tests/driver.ts` | A scripted driver that proves the whole stage can be finished |

## Rebuild the data

`assets/` is ready to use. You need these steps only to change it. The Python scripts need Python with numpy, scipy, pillow, and pyproj.

1. Put these in one folder:
   - `roads.json` and `land.json`, from the Overpass API
   - `dem.npy`, cropped from the 2 m elevation model
   - `manty.npy`, `kuusi.npy`, `koivu.npy`, and `keskipituus.npy`, cropped from the forest inventory
   - The Poly Haven files that `tools/build-textures.py` lists
2. Run `python tools/build-world.py <folder>`.
3. Download these Poly Haven models as 1k glTF, each in its own folder: `fir_sapling_medium`, `fir_tree_01`, `pine_tree_01`, `grass_medium_01`, `grass_medium_02`, `fern_02`, `shrub_02`, `shrub_04`, `dandelion_01`, and `rock_moss_set_01`. The last six, except the rocks, also need their 1k `Alpha` picture, saved as `<name>_Alpha.png`.
4. Run `python tools/build-trees.py <models> <work>`.
5. Start `npx vite`, and then run `node tools/build-trees.mjs <models> <work> <alpha pictures> http://localhost:5173`.
6. Run `python tools/build-textures.py <folder with textures> <work>`.

The crop is the `BOX` in `build-world.py`. The Paituli file service at nic.funet.fi has the elevation model and the forest inventory without a login.

## Credits

- Roads, water, and buildings: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). The map data inside `assets/world.bin` is under the same license.
- Elevation model 2 m: National Land Survey of Finland, 12/2026, CC BY 4.0.
- Multi-source national forest inventory 2023: Natural Resources Institute Finland, CC BY 4.0.
- Trees, plants, rocks, textures, and skies: Poly Haven, CC0.
- Barlow Condensed: SIL Open Font License. See `src/ui/barlow-condensed-LICENSE.txt`.
- Route history: [The evolution of Ouninpohja](https://itgetsfasternow.wordpress.com/2017/11/26/the-evolution-of-ouninpohja/).

This is a fan project. It has no connection to Audi or Rally Finland.
