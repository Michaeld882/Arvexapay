# Arc Street Racing

A 3D arcade racing game that lives at `/racing` in this app. It is separate from the wallet screens: it never connects a wallet, never sends a transaction, and keeps everything on the device.

## Playing
Open `/racing`. Play starts a countdown, then you race from a highway up a mountain pass to a city highway finish against a clock. Checkpoints add time. Win by crossing the line; lose when the clock reaches zero.

Controls: left and right buttons (or arrows / A and D), Brake (S, Down arrow or Space), Nitro (W, Up arrow or Shift), Escape or P to pause. Braking while steering at speed drifts, and drifting fills the nitro. Green canisters on the road refill it. Landscape is best; portrait works.

Garage: three cars (two are bought with coins), eight paint colours, and four upgrades (speed, handling, acceleration, nitro) of five levels each. Coins come from racing. Settings: sound, vibration, graphics quality, steering sensitivity, and reset.

## How it is built (src/game)
- `config.ts` every tuning number. `track.ts` the fixed route. `traffic.ts` the cars and pickups. `sim.ts` the race rules with no graphics, stepped at a fixed rate. `controller.ts` the screens and the race. `save.ts` the saved data. `audio.ts` synthesized sound.
- `three/` the 3D view (road, scenery, car models, billboards, effects), built from code and canvas drawings: no image or model files. `ui/` the menus, garage, HUD and touch controls.
- The 3D code is a separate chunk that loads only when `/racing` opens, so the rest of the app is unchanged.

## Phones
Pixel ratio and draw distance depend on the graphics setting, scenery is drawn in batches and skipped when far away, and the view quietly lowers its resolution if frames take too long.

## Arc
"Built on Arc" is on the loading screen, main menu, pause screen and About. The Arc mark is on roadside billboards, overhead gantries and the start, checkpoint and finish gates. The mark is drawn for this game and is not an official brand asset.
