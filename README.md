# Bike Fit

Try a simulated ride or use your camera to check saddle height, saddle fore-aft, stem height, reach and crank length. All processing runs in your browser. Bike Fit never records or uploads video or audio.

## Run locally

Requires Node.js and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL Astro prints. For a phone, run `npm run build` and serve `dist/` over trusted HTTPS so the browser can access the camera.

## Check your fit

1. Open **Live fit** and select your handlebars, riding goal and available adjustments.
2. Place the camera level at saddle height, directly side-on. Keep your near shoulder, elbow, wrist, hip, knee and ankle visible.
3. Start the camera before mounting. Bike Fit skips the first 5 seconds of pedalling and averages at least 30 seconds of steady riding.
4. Dismount when the screen turns green. Analysis opens automatically. Try one adjustment at a time.
5. Choose **Save ride on device** before leaving. Reopen it in **History** to replay your tracked joints.

**Enhanced analysis** is optional. Enable it before capture for a second, local pass on recent turns. The browser loads the bundled 24.77 MiB RTMPose model only when enhancement starts after a qualifying capture. Cloudflare static asset headers allow browsers to reuse the versioned model for a year. Live results open immediately. Temporary rider images stay in RAM and are discarded as they are processed or on cancellation. Saved rides contain measurements and joint replay only. [Model setup and benchmarks](training/README.md#integrated-live-fit-benchmark).

Open **Camera settings** in Live fit to select a webcam and see its active resolution and frame rate. Zoom, focus and exposure controls appear when the browser exposes them. On a Mac with Continuity Camera, use the macOS Video menu for framing and turn off Centre Stage before calibration.

For barrel distortion, print the [A4 checkerboard](public/checkerboard-a4.pdf) at 100% and verify the 50 mm line. Open **Check lens → Scan checkerboard**. Hold the sheet flat in landscape and follow the three targets. Review the preview, then choose **Use view & ride**. Repeat for each camera session.

Camera angle and lens distortion can bias measurements. Treat suggestions as trials. See **Research** in the app and the [camera tests](OPTICS.md).

## Tests

Playwright requires Python 3.

```sh
npm run check && npm run lint && npm test
npx playwright install chromium firefox webkit
npm run build && npm run test:e2e
```

For optional camera benchmarks, download [the cycling dataset](https://zenodo.org/records/20800829). Place `annotations.xml` in `.validation/` and extract the images to `.validation/default/`.

## Licences

[MIT](LICENSE) · [MediaPipe](public/Apache-2.0.txt) · [Inter](public/Inter-OFL.txt)
