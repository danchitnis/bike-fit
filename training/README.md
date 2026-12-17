# Cycling pose experiment

Run from the project root on Apple Silicon. Use Python 3.11, uv and the project's Node version. Only use public test data. The app never saves camera images for training.

1. Download [Vella & Guillaumier's dataset](https://zenodo.org/records/20800829) into `training/data/` as `images.zip` and `annotations.xml`. Save the [OpenMMLab RTMPose-M WholeBody checkpoint](https://download.openmmlab.com/mmpose/v1/projects/rtmposev1/rtmpose-m_simcc-coco-wholebody_pt-aic-coco_270e-256x192-cd5e845c_20230123.pth) as `training/data/base.pth`. The loader verifies SHA-256 before use.
2. If identities are known, add `training/data/riders.json` mapping CVAT task IDs to stable anonymous rider IDs. Absent IDs are grouped by video only.
3. Run the following commands. Keep the server on loopback. Close other demanding applications and leave the benchmark tab in front.

```sh
uv run --no-project --python 3.11 --with-requirements training/requirements.txt python -u training/train.py
python3 training/prepare.py
npm ci
npm run build
npm run test:e2e -- tests/realtime.bench.ts --project=chrome --workers=1
```

Use `--grep smoke` for a short compatibility check. Choose `chromium`, `webkit` or `firefox` for other engines. The full matrix takes over an hour per browser. Raw results are under `.validation/live` unless overridden with `POSE_BENCH_OUTPUT`. Never serve this test server publicly.

The five independent exports are held-out evaluation models. Each uses three training folds, one validation fold and one untouched test fold. Each browser run uses the export for that video's test fold. The fixed 192 × 256 graph is implemented in PyTorch against OpenMMLab checkpoint keys. Frozen batch statistics and a teacher loss on the 119 unlabelled outputs limit drift. Big toe proxies the foot index. This is a full-frame single-person experiment without a separate person detector.

For a qualified release, review model distribution rights, stage the chosen ONNX file as `public/models/cycling.onnx` or `public/models/pretrained.onnx`, and change `released` in `src/inference.ts`. Never deploy the test fixtures.

After the live benchmark, run independent stills and regenerate the tables and SVG figures. Pass the directory containing the headed Chrome JSON files as an additional argument when results are split across machines.

```sh
node training/stills.mjs
python3 training/report.py .validation/live
```

The checked-in comparison used all 90 Chrome cases. For the three local browser projects the filter was `--grep 'smoke|clean-[0-4]-|long-0-'`. The report needs clean Chrome runs for the paired table and all three Chrome endurance runs for the time series. Use fresh output directories for new experiments. Browser benchmark success indicates that the harness ran. Check the qualification and ride tables before considering deployment.

## Offline refinement

Run the original training, preparation, build and independent still benchmark first. Then run these commands from the repository root.

```sh
python3 training/offline_setup.py inputs
uv run --no-project --python 3.11 --with-requirements training/requirements.txt python -u training/refine.py
python3 training/offline_setup.py exports
npm run build
node training/stills.mjs --offline
python3 training/compare_offline.py
```

Each new fold starts from its corresponding cycling checkpoint. The loader checks the previous split, frame metadata and checkpoint hashes. Public-image MediaPipe predictions define a rider region with 32% padding. Missing guides use the full image. Only the offline worker sees the crop. The camera preview and live detector remain unchanged.

Training uses the original distillation and augmentation with four head epochs followed by up to ten epochs including the last backbone stage. Checkpoint selection minimizes the mean validation error across knee, hip, shoulder, elbow and ankle angles, capping individual errors at 45°. Reported test errors are uncapped.

The browser evaluates a single pass and a combination of two crop sizes with horizontal reflections. It reverses side swaps and maps the joints back to source coordinates before taking coordinate medians. At least two confident votes are needed per joint. The comparison uses the same visible side and source frame for all four methods. Knee extrema require every phase of a twelve-frame turn. Per-clip wins require eight shared samples or two shared complete turns.

The five ONNX exports live in `training/offline-models/`. They are for evaluation only. The developer server serves the copies in `training/fixtures/` only in benchmark mode. The archived joint replay cannot supply image pixels for a second inference pass.

After evaluating the folds, refit one candidate on all data and run a browser loading check on one training example per clip.

```sh
uv run --no-project --python 3.11 --with-requirements training/requirements.txt python -u training/finalize.py
node training/stills.mjs --final
```

Both stages use four head and eight final-stage epochs, based on median validation selections. The final ONNX file is `training/offline-final/offline.onnx`. In the pose worker, initialize with `{init: true, offline: true}` and supply one `{image, guide, t}` at a time. The guide contains MediaPipe landmarks for that image. The worker uses one view by default. The four-view benchmark additionally sets `compareViews: true`. No production model is published by these commands.

## Integrated Live Fit benchmark

The app serves the packed 11-bit export from `public/models/cycling-11bit-v1.onnx`. Astro copies it into `dist/models/` with the other static assets. No Python environment, model download service or training directory is needed to build. The full-precision training export stays outside the site. If upgrading an older workspace, move its generated `public/models/offline.onnx` outside `public/` before building. Without the packed asset the checkbox is disabled and Live fit still works.

The browser loads enhanced weights from the same origin after an eligible opted-in ride. To test this production path, leave `POSE_PRECISION` unset and run the following with the public benchmark frames installed.

```sh
npm run build
npm run test:e2e -- tests/realtime.bench.ts --project=chromium --project=webkit --project=firefox --workers=1 --grep=enhanced-installed
```

To reproduce the packed file from the final FP32 export, run `python3 training/quantize.py --final-only` with the pinned Python dependencies. The candidate is `.validation/quantization/packed11/offline.onnx`. The bundled v1 SHA-256 is `ea37b9e09488018fdb1e6188d52655866871ad0fe1396e443b7ba0f70a60af7f`. Use a new filename and update `src/enhanced-model.ts`, `public/_headers` and the release tests when changing weights. Keep each site asset under 25 MiB.

For evaluation, stage the held-out exports using the offline refinement steps above. The loopback benchmark selects each clip's held-out fold. The separate `--grep=enhanced-installed` smoke test loads the installed all-data model, saves during processing and checks both versions after reload. The report excludes this test. Only the live camera uses MediaPipe. Run one serial browser project at a time.

```sh
npm run build
npm run test:e2e -- tests/realtime.bench.ts --project=chrome --workers=1 --grep=enhanced --grep-invert 'installed'
python3 training/integrated.py .validation/enhanced
```

For the local subset use `--project=chromium --project=webkit --project=firefox --workers=1 --grep=enhanced --grep-invert 'clean-([5-9]|1[0-9])-|installed|smoke-|shearX|shearY|corrected|decentered'`. Pass additional log directories as arguments to the report script when combining separate runs. Do not count the same browser and scenario twice.

The test-only camera uses public frames and records timestamped joint coordinates and crop counts. The application never saves temporary crops. A completed test means the browser ran the protocol. Check the CSV for measurement eligibility, the duration actually used by each pass and per-joint errors.

## Weight compression assessment

Use the final export, the five offline fold exports and the public benchmark fixtures described above. Install NumPy and ONNX from the pinned requirements. Build the app first. Run from the repository root.

```sh
python3 training/quantize.py
for precision in fp32 fp16 int8 mixed packed11; do
  POSE_PRECISION=$precision node training/stills.mjs
done
python3 training/compare_precision.py
for browser in chromium webkit firefox; do
  POSE_BROWSER=$browser POSE_PRECISION=packed11 node training/stills.mjs --final
done
POSE_PRECISION=packed11 POSE_BENCH_OUTPUT=.validation/quantization/ride npm run test:e2e -- tests/realtime.bench.ts --project=chromium --workers=1 --grep=enhanced-installed
```

The exporter writes to `.validation/quantization/<variant>/`. Use `--final-only` to skip exporting the five evaluation folds. The loopback test server substitutes weights only in benchmark mode. The static production build stays unchanged. Chromium evaluates the single-pass worker on held-out frames. The final model checks exercise the all-data export and are excluded from accuracy metrics. See [paired metrics](results/precision.csv) and [interpretation](../MODEL_COMPARISON.md#weight-compression).
