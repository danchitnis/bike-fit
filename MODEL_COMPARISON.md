# Cycling pose comparison

## Weight compression

**Packed 11-bit weights gave the closest match to the original predictions under 25 MiB.** The final ONNX file is 25,973,290 bytes, leaving 241,110 bytes of headroom. Enhanced analysis now uses this export. Live tracking continues to use MediaPipe Full.

| Stored weights | MiB | Median knee error | Median extension error | Knee predictions differing by >1° | Median worker time |
|---|---:|---:|---:|---:|---:|
| FP32 | 68.47 | 3.545° | 3.350° | 0 / 479 | 89.4 ms |
| FP16 | 34.28 | 3.575° | 3.350° | 0 / 479 | 90.0 ms |
| INT8 | 17.27 | 3.472° | 3.687° | 35 / 479 | 91.1 ms |
| INT8 with FP16 head | 24.44 | 3.552° | 3.881° | 18 / 479 | 90.3 ms |
| Packed 11-bit | 24.77 | 3.557° | 3.350° | 3 / 479 | 90.0 ms |

All candidates store smaller weights and use floating-point inference. INT8 uses one scale per output channel. Mixed precision keeps the final convolution and matrix weights in FP16 and groups eligible convolution weights in blocks of 32. Packed 11-bit uses a signed high byte and three bit planes per group of 64 weights in large layers. Ordinary ONNX operations reconstruct the weights. Small or unaligned layers use FP16. Biases retain full precision. File savings do not imply lower peak memory or faster inference.

The Chromium worker evaluated 480 public frames across five video-held-out folds with identical MediaPipe guides. Timing covers one image pass after model loading. Errors use visible annotations shared by all five variants. Knee extension uses the minimum knee angle in each of 36 complete, jointly observed revolutions. These are still-frame diagnostics. They use different sampling from the integrated ride benchmark below.

Packed 11-bit preserved detection coverage for every joint. Median absolute error changes stayed below 0.06° for all joints. The knee median changed by +0.013° (paired 95% clip bootstrap interval −0.126° to +0.100°). The maximum extension median was unchanged (interval 0° to +0.371°), while its 95th percentile error moved from 8.83° to 9.15°. Individual knee predictions differed by up to 2.53°, and per-turn extension differed by up to 0.75°. These exploratory estimates reuse 20 clips to select the encoding. They cannot establish identical recommendations on new riders.

The final 11-bit model detected knees in 20 of 20 compatibility images in each browser. The static production build also completed a 45-second virtual ride at 80 rpm in each browser with no model overrides. Saving while processing, reloading history and replaying both versions passed. Each run ended with zero retained image crops.

| Browser | Enhanced ride duration | Time from live result to enhanced result |
|---|---:|---:|
| Chromium | 38.2 s | 69.1 s |
| WebKit | 37.9 s | 60.1 s |
| Firefox | 37.4 s | 71.2 s |

These are single runs on a repeated public clip. They test compatibility and the complete ride workflow. They are excluded from accuracy estimates. No physical phone was tested.

[All joint errors and prediction differences](training/results/precision.csv) · [Reproduction steps](training/README.md#weight-compression-assessment)

## Integrated Live and Enhanced analysis

**Keep MediaPipe live and offer the single-pass cycling model after capture.** Of 20 clean rides in headed Chrome, 19 reached live analysis. Enhanced analysis completed on 18. The remaining live result stayed available. Failed rides are included in the completion counts and excluded from paired accuracy estimates.

| Median absolute error | Paired clips | Live | Enhanced |
|---|---:|---:|---:|
| Knee flexion | 18 | 9.29° | 3.26° |
| Knee at maximum extension | 16 | 13.53° | 5.80° |
| Hip | 18 | 4.34° | 2.61° |
| Shoulder | 18 | 2.76° | 2.29° |
| Elbow | 18 | 4.78° | 3.48° |
| Torso | 18 | 2.01° | 1.36° |
| Ankle | 18 | 12.91° | 5.98° |

Knee error improved 65% and extension error improved 57%. Both exceeded the 20% improvement target. No other joint regressed on this set. The 3° knee accuracy goal remains unmet. Median live throughput was 29.93 unique fps with temporary crops enabled versus 29.84 in the earlier live-only run.

Each ride replayed two annotated revolutions at a controlled cadence. Each refined prediction was paired with its original live frame, timestamp and anatomical side. For each joint we took the median error across repetitions of each labelled phase, then across phases and clips. We required 12 shared phases per clip. Frame errors include usable predictions even when a turn subsequently failed quality checks. Extension compares final averaged minima with the mean of the two annotated turn minima and requires 24 visible phases. This is a video-held-out estimate using fold-specific models. The installed all-data export has separate smoke tests and no independent score.

All 88 integrated benchmark cases ran to completion across four browsers. A separate 45-second virtual ride in headed Chrome checked the installed export. Saving during processing produced one history entry with both versions available after reload. This earlier benchmark used FP32. The [production model](training/README.md#integrated-live-fit-benchmark) uses packed weights.

| Browser | Clean rides with enhanced results | Median post-processing | Median live fps |
|---|---:|---:|---:|
| Headed Chrome | 18 / 20 | 74.7 s | 29.93 |
| Chromium | 4 / 5 | 66.1 s | 29.51 |
| WebKit | 4 / 5 | 54.4 s | 19.98 |
| Firefox | 4 / 5 | 67.0 s | 17.98 |

Each local browser used clips 0–4 at 40, 60, 80, 100 and 120 rpm. The 80 rpm clip did not qualify for live analysis. The same browsers also ran other 80 rpm scenarios. Processing time covers dismount completion to result availability, including model loading. The live report is immediately usable.

**Memory and cleanup.** The peak retained RGB store was 840 × 192 × 256 × 3 = 123,863,040 bytes. This is a crop-buffer measurement, excluding the video decoder, worker runtime, model weights and browser allocations. On the five-minute Chrome ride, live analysis covered 292.8 seconds and refinement covered 40.4 recent seconds. The harness checked zero retained crops after completion, cancellation, restart and a missing model. It also checked switching tabs, saving both analyses without pixels and opening both replays. Browser-managed memory reclamation cannot be verified by the application.

### Lens and camera stress tests

One 80 rpm clip in headed Chrome. Values are median knee errors relative to the **original** annotations. The last column compares enhanced predictions with the joint positions after synthetic distortion, separating tracking from geometric bias.

| Condition | Live | Enhanced | Enhanced vs projected |
|---|---:|---:|---:|
| Moderate wide angle | 5.76° | 2.93° | 1.36° |
| Strong centred fisheye | 4.61° | 6.44° | 2.49° |
| Same fisheye with Check lens at 1.25 | 8.32° | 1.45° | — |
| Off-centre fisheye | 7.81° | 6.34° | 1.77° |
| Horizontal shear 5% | 8.28° | 2.35° | 2.24° |
| Vertical shear 5% | 8.46° | 1.85° | 1.51° |

Training applies ±10° rotation, random projective terms on both axes and a 25% chance of radial distortion. Labels move with the image. This teaches the detector to locate distorted joints, while the underlying angles can still be biased. On independent Chromium playback, the strong fisheye increased error relative to the original from 3.99° live to 6.50° enhanced, even though tracking error relative to the distorted joints dropped from 6.00° to 2.38°. Use the lens preview to check straight lines. The correction setting above is specific to the synthetic warp. No real lens or 3D camera calibration was verified.

[Integrated results by ride](training/results/integrated.csv) · [Reproduction instructions](training/README.md#integrated-live-fit-benchmark)

## Offline refinement

**Use the single-pass refiner for further offline testing.** It reduced paired median knee error by 32% and extension error by 32% relative to the original cycling model. Its 3.42° median knee error remains above 3°. The live recommendation stays unchanged.

The first pass estimates the rider location with MediaPipe. A second pass uses the original pixels in that region, preserving aspect ratio. The new fine-tuning run starts from each corresponding cycling checkpoint and selects on validation joint angles. The comparison measures the combined effect of the input change and training. It does not isolate the effect of the weights.

| Median absolute error | Shared samples | MediaPipe | Prior cycling | Refined | Four views |
|---|---:|---:|---:|---:|---:|
| Knee | 423 | 8.98° | 5.05° | 3.42° | 3.44° |
| Hip | 431 | 3.39° | 4.28° | 2.62° | 2.60° |
| Shoulder | 422 | 3.44° | 3.50° | 2.44° | 2.60° |
| Elbow | 417 | 5.65° | 5.84° | 3.72° | 3.64° |
| Torso | 438 | 2.86° | 2.50° | 1.60° | 1.52° |
| Ankle | 427 | 17.02° | 8.45° | 5.48° | 5.25° |
| Knee at maximum extension | 27 turns | 9.68° | 4.44° | 3.01° | 3.54° |
| Knee at maximum flexion | 27 turns | 6.88° | 4.69° | 3.46° | 3.90° |

The refined model detected 479 of 482 visible knee triplets versus 451 for the prior cycling model. Its knee error improved on 12 of 19 clips with at least eight shared observations. Four views improved 14 of 19 and tracked one more knee, but cost four predictions per frame and increased error at both ends of the pedal stroke. The 95th percentile knee error was 9.98° for the single pass and 15.41° for the prior model.

These are independent Chromium image predictions on held-out clips, matched by source frame and anatomical side. The extrema use all 12 phases of each complete revolution. The same benchmark was used in earlier development, and rider identity overlap is unknown. These still-image metrics do not include temporal tracking. The final model trained on all 480 frames has no independent accuracy score. Existing pose-only replays lack the pixels needed for this second pass.

[Offline diagnostics](training/results/offline.csv) · [Reproduction steps](training/README.md#offline-refinement)

## Earlier real-time comparison of standalone models

Headed Google Chrome, one worker, 20 clean 45-second streams per model. Each row summarizes separate runs on identical scheduled inputs. Time and rate values are medians across clips. Coverage is the mean fraction of uniquely processed riding frames accepted by Live Fit's pose and alignment checks.

| Measure | MediaPipe Full | RTMPose-M | Cycling |
|---|---:|---:|---:|
| Camera delivery, fps | 38.25 | 39.50 | 39.63 |
| Unique inference, fps | 29.84 | 8.63 | 8.63 |
| Scheduled frames missed | 29.85% | 78.46% | 78.44% |
| Frame age, median / p95 in ms | 40 / 50 | 125 / 141 | 125 / 141 |
| Processing through overlay, median ms | 22.7 | 103.5 | 103.5 |
| Model initialization, ms | 101 | 171 | 171 |
| Predictions over 100 ms old | 0 / 26,153 | 7,770 / 7,770 | 7,772 / 7,772 |
| Valid pose coverage | 98.88% | 79.72% | 85.61% |
| Valid to invalid transitions | 0 | 189 | 219 |
| Speed and sample gate | 20 / 20 | 0 / 20 | 0 / 20 |
| Turn count within 5% | 18 / 20 | 1 / 20 | 3 / 20 |
| Final cadence within 3 rpm | 19 / 20 | 4 / 20 | 5 / 20 |
| Automatic completion and replay | 19 / 20 | 4 / 20 | 5 / 20 |

![Speed, frame age, missed slots and available-frame knee error](training/results/comparison.svg)

At 120 rpm a turn takes half a second. At 8.63 fps the detector supplies about four unique frames per turn. Live Fit requires at least eight samples. The speed gate requires 15 fps, eight samples per turn and p95 below 100 ms. The turn count check uses the whole turns expected after five seconds of settling. It is an estimate because detection also requires alignment and full turn boundaries. A failed ride scores zero on completion and cadence checks.

| Completed rides at each cadence | 40 | 60 | 80 | 100 | 120 rpm |
|---|---:|---:|---:|---:|---:|
| MediaPipe | 4 | 4 | 3 | 4 | 4 |
| Pretrained | 2 | 2 | 0 | 0 | 0 |
| Cycling | 3 | 2 | 0 | 0 | 0 |

## Accuracy on held-out videos

Each source frame gets one vote after taking the median across repetitions. The chart above uses all available estimates. The table below pairs the same source frame and side, requires at least 12 shared frames per clip and reports the median of clip medians. Pretrained had 15 comparable clips and Cycling had 17. That changes the matched baseline for each comparison.

| Median absolute error | MediaPipe → pretrained | MediaPipe → cycling |
|---|---:|---:|
| Knee | 7.65° → 12.25° | 8.48° → 5.41° |
| Hip | 4.61° → 9.20° | 3.42° → 4.06° |
| Shoulder | 3.06° → 9.59° | 3.54° → 5.00° |
| Elbow | 4.03° → 8.70° | 4.03° → 5.64° |
| Torso | 1.82° → 1.47° | 1.95° → 2.42° |
| Ankle | 14.92° → 8.03° | 14.92° → 9.09° |

Cycling cut paired knee error by 36%. It improved 13 of 17 comparable clips, or 65% of all 20 if missing comparisons get no credit. Comparing each model's available frames independently yields 15 of 20. Shoulder and elbow errors regressed by more than 1°. Coverage dropped by 13.27 percentage points against a 2-point allowance.

For maximum extension, minimum knee flexion error fell from 9.51° to 4.46° on only six comparable Cycling clips. Pretrained fell from 11.78° to 9.87° on seven. A revolution needs at least eight distinct annotated phases. These sampled extrema can miss the true extremes. The median error in the **final averaged** minimum was 13.21°, 5.53° and 3.66° respectively on different sets of 19, four and five completed rides. Comparing only successful rides favors models that fail on hard inputs.

![Three estimates overlaid on the same visible annotated joints](training/results/joints.svg)

Independent Chromium stills used a fresh MediaPipe tracker per image and stateless ONNX inference. The 480 images contain 482 visible hip-knee-ankle triplets across both sides. MediaPipe returned 455 with 9.30° median error, pretrained 433 with 10.09°, and Cycling 451 with 5.05°. These diagnostics exclude missing predictions.

## Sustained performance and other browsers

![Five-minute ride in headed Chrome, ten-second bins](training/results/sustained.svg)

At 80 rpm MediaPipe averaged 292.6 accepted seconds, 391 turns and 80.18 rpm in the five-minute Chrome test. Both challengers accepted zero seconds and tracked the unannotated side for much of the ride. Gaps in the knee series mean no valid comparison. JavaScript heap samples rose from 4.8 to 25.4 MB for MediaPipe and about 4.6 to 5.1–5.2 MB for the challengers. The harness retains measurement logs, and these readings exclude worker and native memory. No leak-free verdict or CPU/GPU utilization is available.

For each local browser, five 45-second rides covered all cadences. Values below follow MediaPipe / pretrained / Cycling order.

| Browser | Median effective fps | Median p95 age, ms | Completed out of five | Five-minute completion |
|---|---|---|---|---|
| Chromium | 29.4 / 10.0 / 10.0 | 51 / 140 / 137 | 4 / 2 / 2 | yes / yes / yes |
| WebKit | 15.4 / 10.0 / 10.0 | 93 / 138 / 138 | 4 / 2 / 2 | yes / yes / no |
| Firefox | 18.0 / 10.0 / 10.0 | 102 / 168 / 166 | 4 / 2 / 2 | yes / yes / yes |

## What the tests represent

- [Vella and Guillaumier's dataset](https://zenodo.org/records/20800829) provides 24 frames spanning two turns per video. **All streams loop those images.** No suitable licensed continuous side-view ride was verified. No personal footage or physical webcam was used.
- A canvas MediaStream advances by elapsed time, independently of worker completion. A binary frame ID links the feed to source annotations. The production camera path uses default lens settings, a single in-flight prediction, alignment, settling, averaging, automatic finish and replay. Frame age runs from the scheduled slot through overlay drawing, including camera scheduling and test marker reads. It excludes display scanout. Missed slots include browser delivery losses. Duplicate IDs are counted once. Requested 720p or 1080p and 30 or 60 fps vary by clip, preserving portrait orientation where applicable. Browser delivery can fall below the request.
- Empty grey frames precede and follow riding to simulate appearance and dismount. Cycling produced one above-threshold empty-frame detection across clean starts. The others produced none. These transitions do not model the physical act of mounting. Mirror, tilt, affine side skew, two radial distortions, one-second occlusion, whole-image translation and changing cadence are synthetic stress cases on clip 0. MediaPipe completed all eight and each alternative completed zero. Translation is a proxy for movement and cannot isolate saddle motion. No calibrated 3D or corrected-lens accuracy is implied.
- Ground truth consists of visible 2D joints. The foot index is approximated by the big toe. The study has no independent reference for adjustment advice or actual physical cadence. Repeated-frame knee displacement is a jitter diagnostic. There are no device-wide phone performance claims.

## Training and reproducibility

Training used PyTorch 2.7.1 on Metal. Each fold held out four clips, used four for validation and trained on twelve. No verified rider identifiers were available, so the folds separate videos and cannot guarantee rider independence. Mean held-out visible landmark error across folds fell from 6.59 to 5.12 pixels at 192 × 256. Maximum absolute ONNX versus PyTorch logit difference was below 0.00001 on four examples per export. Distillation encouraged preservation of unlabelled outputs. Their accuracy remains unverified.

[Run instructions](training/README.md) · [Release checks](training/results/qualification.csv) · [Ride measurements, advice and replay](training/results/rides.csv) · [Turn errors](training/results/turns.csv) · [Frame errors](training/results/frames.csv) · [Stills](training/results/stills.csv) · [Sustained series](training/results/sustained.csv)

All 90 headed Chrome trials and 63 local browser trials produced logs. A passing harness run means inference executed, regardless of whether Live Fit completed. The earlier regression run passed 41 unit and 33 Playwright tests. Production keeps MediaPipe. A future approved challenger must also pass the worker's short on-device speed check before capture. The worker falls back during initialization and never mixes engines within a measurement.
