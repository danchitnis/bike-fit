import { fullFrame, Remap } from "./lens";
export class OpticalView {
  private raw = document.createElement("canvas");
  private input = this.raw.getContext("2d", { willReadFrequently: true })!;
  private output: CanvasRenderingContext2D;
  private mapping?: Remap;
  private pixels?: ImageData;
  private strength = 0;
  crop = fullFrame(0, 0);
  get width() {
    return this.raw.width;
  }
  get height() {
    return this.raw.height;
  }
  constructor(private target: HTMLCanvasElement) {
    this.output = target.getContext("2d")!;
  }
  configure(w: number, h: number, strength: number, zoom: number) {
    this.raw.width = w;
    this.raw.height = h;
    this.strength = strength;

    const width = Math.floor(w / zoom),
      height = Math.floor(h / zoom);
    this.crop = {
      x: Math.floor((w - width) / 2),
      y: Math.floor((h - height) / 2),
      width,
      height,
    };
    this.mapping = undefined;
    this.pixels?.data.fill(0);
    this.pixels = undefined;
    this.target.width = width;
    this.target.height = height;
  }
  clear() {
    this.configure(0, 0, 0, 1);
    this.target.hidden = true;
  }
  render(video: HTMLVideoElement) {
    const { x, y, width, height } = this.crop;
    const bypass =
      !this.strength && width === this.width && height === this.height;
    this.target.hidden = bypass;
    if (bypass) return video;
    if (!this.strength)
      this.output.drawImage(video, x, y, width, height, 0, 0, width, height);
    else {
      this.mapping ??= new Remap(
        this.width,
        this.height,
        this.crop,
        this.strength,
      );
      this.pixels ??= this.output.createImageData(width, height);
      this.input.drawImage(video, 0, 0, this.width, this.height);
      const src = this.input.getImageData(0, 0, this.width, this.height);
      try {
        this.mapping.apply(src.data, this.pixels.data);
        this.output.putImageData(this.pixels, 0, 0);
      } finally {
        src.data.fill(0);
        this.pixels.data.fill(0);
        this.input.clearRect(0, 0, this.width, this.height);
      }
    }
    return this.target;
  }
}
