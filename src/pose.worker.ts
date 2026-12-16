import { loadModel } from "./model";
const model = loadModel();
model
  .then(() => self.postMessage({ ready: true }))
  .catch(() => self.postMessage({ error: true }));
self.onmessage = async ({ data: { image, t } }) => {
  try {
    const landmarks = (await model).detectForVideo(image, t).landmarks[0];
    self.postMessage({ landmarks, t });
  } catch {
    self.postMessage({ error: true });
  } finally {
    image.close();
  }
};
