// Overview tiles are 768 × 768 even at 1x. Keep the entire viewport, but only
// a small margin of decoded images for immediately reversing a pan.
export class OverviewCache {
  private entries = new Map<string, HTMLImageElement>();
  private visible = new Set<string>();

  constructor(private invalidate: () => void, private spare = 6) {}

  beginFrame() {
    this.visible.clear();
  }

  get(key: string, url: string) {
    this.visible.add(key);
    const image = this.entries.get(key);
    if (image) {
      this.entries.delete(key);
      this.entries.set(key, image);
      return image.complete && image.naturalWidth ? image : undefined;
    }
    const pending = new Image();
    this.entries.set(key, pending);
    pending.crossOrigin = 'anonymous';
    pending.onload = () => {
      pending.onload = null;
      if (this.entries.get(key) === pending && this.visible.has(key)) this.invalidate();
    };
    pending.src = url;
    return undefined;
  }

  endFrame() {
    let excess = this.entries.size - this.visible.size - this.spare;
    for (const [key, image] of this.entries) {
      if (this.visible.has(key)) break; // visible entries were moved to the end
      if (excess > 0 || !image.complete || !image.naturalWidth) {
        this.remove(key, image);
        excess--;
      }
    }
  }

  private remove(key: string, image: HTMLImageElement) {
    this.entries.delete(key);
    image.onload = null;
    if (!image.complete) image.removeAttribute('src');
  }

  clear() {
    this.visible.clear();
    for (const [key, image] of this.entries) this.remove(key, image);
  }
}
