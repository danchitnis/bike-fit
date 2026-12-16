# Bike Fit camera tests

The tracker often found a rider even when its knee angle was wrong. On tilted fisheye images, 73 of 80 poses were detected. Only 9 of the 72 comparable knee measurements were within 5° of the original annotation. Use a level side view and keep the leg near the centre.

## Results

Each row uses the same 80 photographs. Detection means MediaPipe returned landmarks. Compared counts frames passing the app's single-frame filter with all three reference points visible on the selected side. The last three columns use only those comparisons. The 5° threshold describes the distribution and has no clinical significance.

| View | Detected | Compared | Within 5° | Median absolute error | 90th percentile |
|---|---:|---:|---:|---:|---:|
| Original | 78 | 78 | 16 | 9.2° | 18.5° |
| Roll 12° | 78 | 77 | 15 | 9.0° | 18.0° |
| Yaw 25° | 76 | 75 | 13 | 13.2° | 22.5° |
| Pitch 20° | 76 | 75 | 24 | 7.1° | 14.3° |
| Fisheye | 79 | 77 | 24 | 8.8° | 20.2° |
| Fisheye with auto-frame | 78 | 74 | 21 | 9.5° | 18.6° |
| Fisheye with matching correction | 79 | 77 | 16 | 9.1° | 18.0° |
| Fisheye with partial correction | 77 | 76 | 20 | 9.1° | 19.2° |
| Roll −10°, yaw −22° and fisheye | 73 | 72 | 9 | 13.4° | 22.3° |
| Same tilt with matching lens correction | 79 | 79 | 11 | 12.7° | 21.0° |
| Original with auto-frame | 76 | 76 | 13 | 9.0° | 18.5° |
| Original with more aggressive cropping | 74 | 70 | 12 | 9.6° | 19.5° |
| Wide framing | 61 | 50 | 15 | 9.5° | 17.5° |
| Wide with auto-frame | 53 | 37 | 7 | 8.6° | 19.8° |
| Wide fisheye | 52 | 44 | 14 | 9.2° | 17.2° |
| Wide fisheye with auto-frame | 46 | 35 | 12 | 7.4° | 20.6° |

### Comparing the same legs

A smaller median can result from losing difficult frames. For each pair below we matched frame and side, then took the median of the per-frame change in absolute error. Negative values indicate improvement.

| Change | Matched | Improved | Median change |
|---|---:|---:|---:|
| Original to combined tilt and fisheye | 71 | 15 | +3.12° |
| Correct fisheye | 76 | 37 | +0.16° |
| Correct fisheye while tilted | 72 | 38 | −0.08° |
| Auto-frame wide | 37 | 15 | +1.01° |
| Auto-frame wide fisheye | 35 | 16 | +0.02° |

The matching lens correction helped detection in the combined scenario. It made little difference to angle accuracy on matched frames. Auto-framing reduced coverage in wide views. Automatic framing was removed from the app. The benchmark retains the experiment for reproducibility. Manual lens correction remains optional.

## Method and limitations

- We sampled every sixth frame from 0 through 474 of the [Cycling Pose Estimation Dataset by Matthew Vella and Kristian Guillaumier](https://zenodo.org/records/20800829), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). These are repeated observations across 20 clips. We resized to at most 800 pixels on the longest side and simulated camera changes.
- Chromium ran the app's local MediaPipe Full model in IMAGE mode independently for each still. The visibility threshold was 0.65 for hip, knee and ankle, with wrist, shoulder and leg in frame and projected hip separation below 48% of thigh length. Live temporal tracking, rolling alignment checks and averaging are separate.
- Knee flexion is 180° minus the hip–knee–ankle angle. Each transformed image was judged against the original 2D label for that leg. Error includes projection changes, model errors and annotation uncertainty. A distorted view may accidentally cancel an existing bias. These tests cannot establish anatomical accuracy, saddle movement in millimetres or the accuracy of a 30-second ride.
- Roll rotates the image. Pitch and yaw use planar perspective transforms, which cannot reproduce depth, new occlusions or a real camera moving around a rider. Fisheye uses a centred equidistant projection with radius in half-diagonals and strength 1.2. The partial correction uses 0.65. The matching correction knows the generating parameters. Real lenses and device processing can differ.
- Wide views place a smaller off-centre photograph on a grey 960 × 540 canvas. Auto-framing estimates a padded rectangle from a single pose here. The crop is applied below 55% of image area, or 90% in the aggressive comparison. The model needs an initial detection before it can crop.

## Reproduce locally

Follow the dataset setup in [README](README.md). Run `npm run build` and `npm run test:optics` after installing Playwright Chromium. No running server is required. The test intercepts browser requests locally. It writes per-frame data and paired comparisons to `.validation/optics.json` and a standalone visual report to `.validation/optics.html`. The report includes six illustrative frames, including detection failures. No dataset images are included in the static app.

## Would a constant correction help?

Run `node tests/bias.mjs` after the full optics benchmark. Signed error is estimated flexion minus annotated flexion. The model underestimated flexion in 70 of 78 original comparisons. Overall median bias was −8.92°. Individual clip medians ranged from −16.85° to +5.51°.

For each of the 20 clips, we estimated a single offset from the median signed error on the other 19 original clips. We subtracted that estimate from predictions on the held-out clip, including its transformed versions. The table reports median absolute errors and the number of frames where correction increased error.

| View | Raw | With offset | Worse | 90th percentile with offset |
|---|---:|---:|---:|---:|
| Original | 9.20° | 3.84° | 17/78 | 11.98° |
| Original with labelled flexion below 50° | 8.65° | 5.29° | 6/18 | 20.08° |
| Yaw 25° | 13.18° | 5.31° | 11/75 | 13.91° |
| Pitch 20° | 7.12° | 5.57° | 31/75 | 15.84° |
| Fisheye | 8.80° | 5.78° | 20/77 | 13.67° |
| Combined tilt and fisheye | 13.38° | 5.59° | 9/72 | 13.36° |

The low-flexion subset is closer to the part of the stroke used for saddle advice. It is small and does not measure minimum flexion over complete turns. A shared annotation convention may also account for part of the bias. This exploratory analysis holds out clips within one dataset. Independent riders, real camera setups and reference measurements across complete pedal strokes are needed before applying any offset in the app. Live angles remain unadjusted.
