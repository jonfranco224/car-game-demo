# Car Ramp Test

Minimal Three.js + Rapier sandbox for the attached car model.

## Controls

- `W` / `S`: accelerate and reverse
- `A` / `D`: steer
- `R`: reset to the start pad

## Run

```bash
npm run dev
```

## Notes

- The project keeps working offline by symlinking to local copies of `vite`, `three`, and `@dimforge/rapier3d-compat` that already exist elsewhere in `/Users/jon/Desktop/Personal`.
- The car uses a simple rigid-body chassis with ramps and basic follow-camera handling, so it can launch cleanly or tumble depending on angle and speed.
# car-game-demo
