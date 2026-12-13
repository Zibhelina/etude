type Area = { x: number; y: number; width: number; height: number };
type Bounds = Pick<Area, "width" | "height"> & Partial<Pick<Area, "x" | "y">>;

/** Let the window manager place the window again if its title bar is out of reach. */
export function windowBounds(saved: Bounds, areas: Area[], primary: Area): Bounds {
  const { x, y } = saved;
  const width = Number.isSafeInteger(saved.width) && saved.width >= 200 ? saved.width : 1180;
  const height = Number.isSafeInteger(saved.height) && saved.height >= 220 ? saved.height : 800;
  if (x !== undefined && y !== undefined && Number.isSafeInteger(x) && Number.isSafeInteger(y)) {
    const visible = areas.some((a) => width <= a.width && height <= a.height &&
      x + width >= a.x + 64 && x <= a.x + a.width - 64 && y >= a.y && y <= a.y + a.height - 32);
    if (visible) return { x, y, width, height };
  }
  return { width: Math.min(width, primary.width), height: Math.min(height, primary.height) };
}
