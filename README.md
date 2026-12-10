# Shunt

A 3D low-poly shunting puzzle for Android phones. Every session generates a new island: a main loop through hills, tunnels and over bridges, a yard with switch ladders and sidings, and a set of coloured wagons. Couple them behind the loco in the order shown in **Build**.

## Install on your phone
Every push to `main` builds an APK in GitHub Actions and attaches it to a release. Open the latest release on your phone, download `shunt-0.1.N.apk`, and open it (allow installs from your browser when Android asks). New builds install over the old one.

## Controls
- **Lever (right)**: up = forward, down = reverse, centre = stop.
- **Switch button (bottom left)**: flips the next switch ahead. You can also tap the switch signs in the world. Yellow arrows show the set route.
- **Couple** by rolling gently into wagons. **Uncouple** by stopping and tapping a ✂ chip.
- Drag to look around, pinch to zoom, map button for the yard view.

## Develop
```
npm install
npm run dev        # play in a browser (add ?seed=123 for a fixed layout)
npm run android    # build + sync into android/, then open in Android Studio
```
Stack: three.js + Vite, wrapped with Capacitor. Models are Kenney GLB files in `public/models/`, loaded and baked to vertex colours by `src/assets.js`; wagons are repainted per cargo colour in `src/vehicles/models.js`. The old procedural models stay in code as a fallback if a model fails to load.

## Credits
3D models by [Kenney](https://kenney.nl), released under CC0:
- [Train Kit](https://kenney.nl/assets/train-kit): locomotive and wagons
- [Nature Kit](https://kenney.nl/assets/nature-kit): trees, bushes, rocks, flowers
- [City Kit (Suburban)](https://kenney.nl/assets/city-kit-suburban): village houses

Each kit's licence is in its folder under `public/models/`.

The APK is signed with `android/app/sideload.keystore`, a key only meant for sideloading. Don't use it for a store release.
