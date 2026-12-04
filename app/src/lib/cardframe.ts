// Where the on-screen card frame falls in the full photo. The camera preview fills the screen ("cover"): the
// photo is scaled until both sides cover the view and the overflow is cut off evenly. Pure, so it is tested.
export type Size = { w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };

/** The photo rectangle under `frame` (view coordinates), grown by `margin` of its size on each side, kept inside the photo. */
export function cropForFrame(photo: Size, view: Size, frame: Rect, margin = 0.06): Rect {
  const scale = Math.max(view.w / photo.w, view.h / photo.h);
  const offX = (view.w - photo.w * scale) / 2;
  const offY = (view.h - photo.h * scale) / 2;
  const x0 = (frame.x - offX) / scale;
  const y0 = (frame.y - offY) / scale;
  const w0 = frame.w / scale;
  const h0 = frame.h / scale;
  const mx = w0 * margin;
  const my = h0 * margin;
  const x = Math.max(0, Math.round(x0 - mx));
  const y = Math.max(0, Math.round(y0 - my));
  const w = Math.min(photo.w - x, Math.round(w0 + 2 * mx));
  const h = Math.min(photo.h - y, Math.round(h0 + 2 * my));
  return { x, y, w, h };
}
