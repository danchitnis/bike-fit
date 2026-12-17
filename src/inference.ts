import { enhancedModel } from "./enhanced-model";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { loadModel } from "./model";

export type Engine = "mediapipe" | "pretrained" | "cycling";
export interface Detector {
  engine: Engine;
  infer(
    image: ImageBitmap | HTMLVideoElement | HTMLCanvasElement,
    time: number,
  ): Promise<NormalizedLandmark[] | undefined>;
  inferRGB?(rgb: Uint8Array): Promise<NormalizedLandmark[] | undefined>;
  close(): void;
}
// Only change this after browser qualification and a redistribution review.
export const released: Engine = "mediapipe";
export function sustainable(times: number[]) {
  const sorted = times.toSorted((a, b) => a - b);
  return (
    times.length >= 12 &&
    times.reduce((a, b) => a + b, 0) / times.length <= 1000 / 15 &&
    sorted[Math.ceil(times.length * 0.95) - 1] < 100
  );
}
export async function detector(
  engine: Engine,
  fold?: number,
  offline = false,
): Promise<Detector> {
  if (engine === "mediapipe") {
    const model = await loadModel();
    return {
      engine,
      infer: async (img, t) => model.detectForVideo(img, t).landmarks[0],
      close: () => model.close(),
    };
  }
  const url = "/wasm/ort.wasm.bundle.min.mjs";
  const ort: typeof import("onnxruntime-web") = await import(
    /* @vite-ignore */ url
  );
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("/wasm/", location.href).href;
  const path = offline
    ? fold == null
      ? enhancedModel.path
      : `/models/offline${fold}.onnx`
    : engine === "cycling" && fold != null
      ? `/models/fold${fold}.onnx`
      : `/models/${engine}.onnx`;
  const session = await ort.InferenceSession.create(path, {
    executionProviders: ["wasm"],
  });
  const w = 192,
    h = 256,
    n = w * h;
  const canvas =
    typeof OffscreenCanvas === "undefined"
      ? Object.assign(document.createElement("canvas"), { width: w, height: h })
      : new OffscreenCanvas(w, h);
  const c = canvas.getContext("2d", {
    willReadFrequently: true,
  })! as OffscreenCanvasRenderingContext2D;
  const input = new Float32Array(n * 3);
  const image = new ort.Tensor("float32", input, [1, 3, h, w]);
  const indices = [
    [5, 11],
    [6, 12],
    [7, 13],
    [8, 14],
    [9, 15],
    [10, 16],
    [11, 23],
    [12, 24],
    [13, 25],
    [14, 26],
    [15, 27],
    [16, 28],
    [19, 29],
    [22, 30],
    [17, 31],
    [20, 32],
  ];
  function peak(data: Float32Array, j: number, size: number) {
    const start = j * size;
    let best = start;
    for (let i = start + 1; i < start + size; i++)
      if (data[i] > data[best]) best = i;
    return { position: (best - start) / 2, score: data[best] };
  }
  return {
    engine,
    close() {
      image.dispose();
      void session.release();
    },
    async inferRGB(rgb) {
      for (let i = 0; i < n; i++) {
        input[i] = (rgb[3 * i] - 123.675) / 58.395;
        input[n + i] = (rgb[3 * i + 1] - 116.28) / 57.12;
        input[2 * n + i] = (rgb[3 * i + 2] - 103.53) / 57.375;
      }
      rgb.fill(0);
      return run(0, 0, w, h);
    },
    async infer(frame) {
      const iw = "videoWidth" in frame ? frame.videoWidth : frame.width,
        ih = "videoHeight" in frame ? frame.videoHeight : frame.height;
      const scale = Math.min(w / iw, h / ih),
        dx = (w - iw * scale) / 2,
        dy = (h - ih * scale) / 2;
      c.fillStyle = "black";
      c.fillRect(0, 0, w, h);
      c.drawImage(frame, dx, dy, iw * scale, ih * scale);
      const pixels = c.getImageData(0, 0, w, h).data;
      for (let i = 0; i < n; i++) {
        input[i] = (pixels[4 * i] - 123.675) / 58.395;
        input[n + i] = (pixels[4 * i + 1] - 116.28) / 57.12;
        input[2 * n + i] = (pixels[4 * i + 2] - 103.53) / 57.375;
      }
      pixels.fill(0);
      c.clearRect(0, 0, w, h);
      return run(dx, dy, iw * scale, ih * scale);
    },
  };
  async function run(
    dx: number,
    dy: number,
    scaledWidth: number,
    scaledHeight: number,
  ) {
    try {
      const out = await session.run({ image });
      try {
        const landmarks: NormalizedLandmark[] = Array.from(
          { length: 33 },
          () => ({ x: 0, y: 0, z: 0, visibility: 0 }),
        );
        for (const [j, id] of indices) {
          const x = peak(out.x.data as Float32Array, j, w * 2),
            y = peak(out.y.data as Float32Array, j, h * 2);
          const confidence = Math.min(x.score, y.score);
          // SimCC peaks are scores, not MediaPipe probabilities. Use a fixed threshold for both exports.
          landmarks[id] = {
            x: (x.position - dx) / scaledWidth,
            y: (y.position - dy) / scaledHeight,
            z: 0,
            visibility: Math.max(0, Math.min(1, (confidence * 0.65) / 0.3)),
          };
        }
        return [0, 1].some((side) =>
          [11, 23, 25, 27].every((i) => landmarks[i + side].visibility >= 0.65),
        )
          ? landmarks
          : undefined;
      } finally {
        out.x.dispose();
        out.y.dispose();
      }
    } finally {
      input.fill(0);
    }
  }
}
