# Nazar

**Frame-by-frame video for sport.** Free, open source, and your video never leaves your device.

**Open it: https://ashrutarora.github.io/nazar/**

![Two squats lined up at their lowest point, with the knee angle measured on each](docs/nazar.png)

*Nazar* (नज़र) is Hindi for "gaze". It does the core job of paid coaching apps such as Onform: slow a movement down, put it beside a better one, and measure the difference.

## What it does

- **Steps one real frame at a time.** It reads the frame times from the file, so 240 frames a second slow motion and uneven phone video step properly.
- **Lines two videos up.** Find the same moment in each, press *Line them up here*, and they play together. Show them side by side or one on top of the other.
- **Measures** angles, time to the thousandth of a second, and lengths once you mark something of known size.
- **Draws** lines, arrows, circles, notes and freehand. Each drawing belongs to the frame you made it on, unless you choose *Always*.
- **Records a review.** Play, pause, draw and talk, then save the result as a video. Or save a single picture.
- **Repeats** any part, at a tenth of full speed up to full speed.
- **Remembers** your drawings when you open the same file again in the same browser.

You can compare two parts of one video, and flip one left to right to compare a left-hander with a right-hander.

## Limits

- **Angles and lengths are measured on a flat picture.** Film square to the movement. A knee turned towards the camera will read wrong.
- **Lengths** only hold for things as far from the camera as the thing you measured first.
- **Time** is only as fine as the video: one frame at 30 frames a second is 0.033 s. If your camera saved slow motion as an ordinary video, enter the rate it was *filmed at* so the clock shows real time.
- **MP4 and MOV files step exactly.** For others, such as WebM, it guesses 30 frames a second and tells you so.
- It plays what your browser can play. Some iPhone videos (HEVC) may only open in Safari.
- There is no sound during playback, and no automatic body tracking.
- Drawings are saved in one browser. Clearing its data removes them. The video itself is never stored.

**Tested** in Chrome and in Safari's engine on a Mac, with generated videos at 29.97, 60 and 240 frames a second and one with uneven timing. Asking for a frame showed exactly that frame in all 1,388 tries. **Not yet tested** with real phone footage, on a physical phone, in Firefox, or with a real microphone.

## Privacy

There is no server, account or analytics. The browser's content security policy blocks the page from contacting any other site. After the first visit it also works offline.

## Run it or change it

```bash
npm start
```

Then open http://localhost:8080. There is nothing to install or build. `npm test` runs the tests with Node 22 or later.

| File | Job |
| --- | --- |
| `js/mp4.js` | Reads the time of every frame from an MP4 or MOV |
| `js/core.js` | Frames, lining up, angles and lengths |
| `js/app.js` | The screen |
| `tools/make_videos.swift` | Draws the example and the numbered test videos (Mac only) |

## See also

[Kinovea](https://www.kinovea.org) is a much deeper free tool for Windows. If you use Windows and need object tracking or live capture, use that. [kinovea-web](https://github.com/groscoe/kinovea-web) is an independent effort to bring it to the browser.

## Licence

MIT. The typeface is [Saira](https://github.com/Omnibus-Type/Saira), under the SIL Open Font License. Nazar is not connected with the makers of the products named above.
