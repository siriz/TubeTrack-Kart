[한국어](README.md) · **English** · [日本語](README.ja.md)

<p align="center"><img src="public/logo.svg" alt="TubeTrack Kart" width="420"></p>

![Karts racing on top of a video of a road at sunset](docs/images/race-en.jpg)

A 3D kart racer that runs on top of real driving videos. Pick a YouTube video or a file of your own: the road in the video becomes the track, and the cars in it become obstacles.

**Play: https://siriz.github.io/TubeTrack-Kart/** (Chrome or Edge on a computer, nothing to install)

| ![Drifting through a bend](docs/images/drift-en.jpg) | ![Real cars are obstacles](docs/images/crash-en.jpg) |
|:---:|:---:|
| Drifting through a bend | Real cars are obstacles |
| ![An ordinary street as a course](docs/images/course-en.jpg) | ![The road and lanes as read by the AI](docs/images/ai-view-en.jpg) |
| An ordinary street as a course | The road and lanes as read by the AI |

## Getting started

### With a YouTube video

1. Paste a link and press **RACE!** You can also pick one of the top courses or search.
2. Choose where to begin, press **Start**, and when the browser asks, **allow** sharing of **this tab**. Leave tab audio on to keep the sound in step with the game.
3. The race starts in a new window. Keep the YouTube tab open, because it plays the video.

![Start page: add a link, allow sharing, race in a new window](docs/images/menu-en.jpg)

**Why share the screen?** The game needs the picture to read the road, and the YouTube player does not hand its picture to other code. So the game reads the picture of that tab instead. It is used only inside your browser and is never saved or sent anywhere.

### With your own video

Just choose the file. There is no screen sharing and no extra window, and the file never leaves your computer.

## Controls

| Key | Action |
|---|---|
| ← → or A D | Steer |
| Space + direction | Drift. The sparks change colour the longer you hold it, and letting go gives a matching burst of speed |
| Shift (↑, W) | Boost. Coins fill the gauge |
| Z (X, Ctrl) | Use item: turbo, magnet, shield, rocket |
| ↓ or S | Brake |
| P, Esc | Pause (Esc again for the menu) |
| V | What the AI sees |
| H, M, F | Hide the key guide, sound, full screen |

Gamepads work too.

## How it works

- A road model (YOLOP) and the motion of points in the picture give the road, lanes, vehicles and camera angle, all inside the browser.
- The game shows the video about 4 seconds later than the analysis sees it. The track is therefore the path the car really drove, not a prediction.
- The 3D is drawn with Three.js, and the models are built by a Blender script.

Details and test results are in [docs/design.md](docs/design.md) (Korean).

## Videos that work well

- Daytime motorways, country roads, mountain roads and city streets, filmed by a fixed camera facing forward. The video does not have to begin on a straight.
- If the road is read wrongly, press V and click the point where the road vanishes in the distance.
- Videos with a lot of camera movement, such as drones, helmets and motorcycles, do not work.

## Run it locally

```bash
npm install
npm run dev
```

To rebuild the 3D models: `blender -b -P tools/blender/build_assets.py`

## Visits

The published page (siriz.github.io) uses Google Analytics to count visits, races started and finished, the place, whether it was a YouTube video or your own file, and the language. Which video it was (title, link, file name), search words and the shared picture are never sent. **Privacy** at the bottom of the start page turns it off; in Europe nothing is recorded unless you turn it on. A copy run on your own computer sends nothing.

## Credits

- Driving footage in the pictures: [UK-Road-DashCam](https://huggingface.co/datasets/aap9002/UK-Road-DashCam) (MIT) and [Stereo-Road-Curvature-Dashcam](https://huggingface.co/datasets/aap9002/Stereo-Road-Curvature-Dashcam) (CC0), both by aap9002. Location data was cropped out and number plates were blurred.
- Third-party model and libraries: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
