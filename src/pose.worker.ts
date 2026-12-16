import { refine, prepareCrop, restore } from "./refinement";
import {
  detector,
  released,
  sustainable,
  type Detector,
  type Engine,
} from "./inference";
let model: Detector | undefined;
let offline = false;
async function init(
  engine: Engine,
  fold: number | undefined,
  benchmark: boolean,
) {
  let candidate: Detector | undefined;
  try {
    candidate = await detector(engine, fold);
    if (engine !== "mediapipe" && !benchmark) {
      const blank = new OffscreenCanvas(1280, 720);
      const img = blank.transferToImageBitmap();
      try {
        const times = [];
        for (let i = 0; i < 14; i++) {
          const start = performance.now();
          await candidate.infer(img, start);
          if (i >= 2) times.push(performance.now() - start);
        }
        if (!sustainable(times)) throw Error("Device speed check failed");
      } finally {
        img.close();
      }
    }
    return candidate;
  } catch (e) {
    candidate?.close();
    if (benchmark || engine === "mediapipe") throw e;
    return detector("mediapipe");
  }
}
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      offline = !!data.offline;
      model = offline
        ? await detector("cycling", data.fold, true)
        : await init(data.engine ?? released, data.fold, !!data.benchmark);
      self.postMessage({ ready: true, engine: model.engine });
      return;
    }
    if (offline) {
      if (data.crop) {
        const { rgb, box, width, height } = data.crop;
        const points = await model!.inferRGB!(rgb);
        self.postMessage({
          landmarks: points && restore(points, width, height, box, false),
          t: data.t,
        });
        return;
      }
      const result = await refine(
        model!,
        data.image,
        data.guide,
        data.compareViews === true,
      );
      self.postMessage({ ...result, t: data.t, engine: model!.engine });
      return;
    }
    const landmarks = await model!.infer(data.image, data.t);
    let crop;
    if (data.sample && landmarks) {
      try {
        crop = prepareCrop(data.image, landmarks);
      } catch {
        self.postMessage({ landmarks, t: data.t, cropError: true });
        return;
      }
    }
    self.postMessage(
      { landmarks, t: data.t, engine: model!.engine, crop },
      { transfer: crop ? [crop.rgb.buffer] : [] },
    );
  } catch (e) {
    self.postMessage({ error: String(e), engine: model?.engine });
  } finally {
    data.crop?.rgb.fill(0);
    data.image?.close();
  }
};
