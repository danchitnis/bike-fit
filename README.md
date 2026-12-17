# Bike Fit

Try a simulated ride or use your camera to check saddle height, saddle fore-aft, stem height, reach and crank length. All processing runs in your browser. Bike Fit never records or uploads video or audio.

**Enhanced analysis** uses a pose model fine-tuned specifically for cycling. In [18 simulated rides](MODEL_COMPARISON.md#integrated-live-and-enhanced-analysis), it reduced median knee angle error from 9.3° with live tracking to 3.3°.

## Check your fit

1. Open **Live fit** and select your handlebars, riding goal and available adjustments.
2. Place the camera level at saddle height, directly side-on. Keep your near shoulder, elbow, wrist, hip, knee and ankle visible.
3. Start the camera before mounting. Bike Fit skips the first 5 seconds of pedalling and averages at least 30 seconds of steady riding.
4. Dismount when the screen turns green. Analysis opens automatically. Try one adjustment at a time.
5. Choose **Save ride on device** before leaving. Reopen it in **History** to replay your tracked joints.

For a second pass on recent turns, enable **Enhanced analysis** before riding. Temporary images stay in memory and are cleared as they are processed or when you cancel.

Open **Camera settings** in Live fit to select a webcam and see its active resolution and frame rate. Zoom, focus and exposure controls appear when the browser exposes them. On a Mac with Continuity Camera, use the macOS Video menu for framing and turn off Centre Stage before calibration.

For barrel distortion, print the [A4 checkerboard](public/checkerboard-a4.pdf) at 100% and verify the 50 mm line. Open **Check lens → Scan checkerboard**. Hold the sheet flat in landscape and follow the three targets. Review the preview, then choose **Use view & ride**. Repeat for each camera session.

Camera angle and lens distortion can bias measurements. Treat suggestions as trials. See **Research** in the app.

## Training data

Bike Fit’s Enhanced analysis model was fine-tuned on 480 annotated frames from 20 bike fitting videos. Training included mirrored and lens-distorted versions of the frames.

Matthew Vella and Kristian Guillaumier (2026). [Cycling Pose Estimation Dataset: 480 Annotated Frames from Real-World Bike Fitting Videos](https://doi.org/10.5281/zenodo.20800829). Zenodo. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Research

The studies below inform the measurements and suggested trials. Bike Fit chooses the adjustment increments and uncertainty margins. The papers do not establish those values as universal targets.

<details>
<summary>Bike fitting and pose estimation references</summary>

| Topic | Source |
|---|---|
| Saddle height | [Bini & Priego-Quesada (2022), systematic review of saddle height methods](https://pubmed.ncbi.nlm.nih.gov/34706617/) |
| Knee flexion at maximum extension | [Millour et al. (2019), static and dynamic knee measurements](https://pubmed.ncbi.nlm.nih.gov/32022807/) |
| Position and performance | [Husband et al. (2024), systematic review of cycling position changes](https://pubmed.ncbi.nlm.nih.gov/39285616/) |
| Reach and upper-body posture | [Brand et al. (2020), cycling setup and muscle activation](https://pubmed.ncbi.nlm.nih.gov/31718522/) |
| Markerless tracking uncertainty | [Bini et al. (2023), validity of lower-limb tracking in cycling](https://pubmed.ncbi.nlm.nih.gov/36975046/) |
| Crank length | [Reynolds et al. (2026), crank adjustments and lower-body movement](https://pubmed.ncbi.nlm.nih.gov/40464620/) |
| Hand position and measurement consistency | [Priego-Quesada et al. (2024), consensus on bicycle setup and cycling kinematics](https://pubmed.ncbi.nlm.nih.gov/39304615/) |
| Flexibility and handlebar drop | [Holliday & Swart (2021), factors influencing bicycle configuration](https://pubmed.ncbi.nlm.nih.gov/35782160/) |
| Race posture | [Fintelman et al. (2014), aerodynamics and power in time trials](https://pubmed.ncbi.nlm.nih.gov/24726654/) |
| Live tracking | [Bazarevsky et al. (2020), BlazePose](https://arxiv.org/abs/2006.10204) |
| Enhanced analysis | [Jiang et al. (2023), RTMPose](https://arxiv.org/abs/2303.07399) |
| Joint coordinate estimation | [Li et al. (2021), SimCC](https://arxiv.org/abs/2107.03332) |

</details>

## For developers

<details>
<summary>Testing and benchmarks</summary>

Requires Node.js, npm and Python 3.

```sh
npm ci
npm run check && npm run lint && npm test
npx playwright install chromium firefox webkit
npm run build && npm run test:e2e
```

For optional camera benchmarks, download [the cycling dataset](https://zenodo.org/records/20800829). Place `annotations.xml` in `.validation/` and extract the images to `.validation/default/`.

[Camera tests](OPTICS.md) · [Model benchmarks](training/README.md#integrated-live-fit-benchmark)

</details>

## Acknowledgements

Thank you to the OpenAI Academic Programme for providing the credits used in the development of Bike Fit.

## Licences

[MIT](LICENSE) · [MediaPipe](public/Apache-2.0.txt) · [Inter](public/Inter-OFL.txt) · [Octicons](public/Octicons-MIT.txt)

> **Disclaimer** — Bike Fit is a software experiment. It is not a substitute for a professional bike fitting service.
