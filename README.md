# Shunt

A 3D low-poly shunting puzzle for Android phones. Every session generates a new island: a main loop through hills, tunnels and over bridges, a yard with switch ladders and sidings, and a set of coloured wagons. Couple them behind the loco in the order shown in **Build**.

## Install on your phone
Every push to `main` builds an APK in GitHub Actions and attaches it to a release. Open the latest release on your phone, download `shunt-0.1.N.apk`, and open it (allow installs from your browser when Android asks). New builds install over the old one.

## Controls
- **Lever (right)**: up = forward, down = reverse, centre = stop.
- **Switch button (bottom left)**: flips the next switch ahead. You can also tap the switch signs in the world. Yellow arrows show the set route.
- **Couple** by rolling gently into wagons. **Uncouple** by stopping and tapping a ✂ chip.
- Drag to look around, pinch to zoom, map button for the yard view.

## Play together
Two to four phones, all online. One player taps **Play together → Host a game** and picks a mode; the others tap **Join a game** and point the camera at the host's QR code (or type the 5-letter code). The host taps **Start**.

- **Co-op**: one long order. Every player drives a loco; any loco can deliver the finished train. Split up: fetch wagons from the industries, sort cuts onto sidings, hand them over.
- **Race**: everyone gets the same order and the yard holds a copy of each wagon per player. First to pull a correct train out onto the main line wins.

Locos never couple to each other; they stop buffer to buffer. Multiplayer layouts add a bypass line through the yard and two passing loops on the main line so you can get round each other.

How it works: the host's phone runs the game and streams the state to the others over WebRTC data channels ([PeerJS](https://peerjs.com/)). The free public PeerJS server only introduces the phones to each other; the game traffic then goes phone to phone (or via PeerJS's free TURN relay when a network blocks direct connections). No accounts or servers to set up. For testing on a laptop, run your own PeerServer and add `?peerhost=localhost&peerport=9000` to the URL.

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
