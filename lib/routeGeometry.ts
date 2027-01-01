import type { RoutePoint } from './tripPhase';

/**
 * Where a trip's stops land on a still map.
 *
 * The map under a finished route is a plain picture; the route is drawn over
 * it, so it can be curved, animated and share one look on posters, on the
 * trip page and in the landing moment. For that the picture's frame is worked
 * out here, in the web-mercator plane Apple and Google both draw in, with
 * exactly the picture's proportions: then nothing is padded by the map and
 * the same sums give the position of every stop.
 */

export interface XY {
  x: number;
  y: number;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface MapRegion {
  latitude: number;
  longitude: number;
  latitudeDelta: number;
  longitudeDelta: number;
}

export interface RouteFrame {
  /** The region to photograph; null when no flat map can show the trip in these proportions. */
  region: MapRegion | null;
  /** The stops, in points of the picture. */
  points: XY[];
}

// The world as a square from 0 to 1, x eastwards, y southwards.
const mercX = (lng: number) => (lng + 180) / 360;
const mercY = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
const wrapLng = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

/** A city and its surroundings: the least a frame shows, for trips with one stop. */
const MIN_WORLD = 1.6 / 360;
/** Close to the poles the map ends; a frame taller than this has nothing to show there. */
const MAX_WORLD = 0.96;

/**
 * The stops in the plane, without a jump at the date line: the widest gap
 * between them is left out, so Tokyo and Honolulu lie next to each other.
 */
function plane(route: RoutePoint[]): XY[] {
  const xs = route.map((p) => mercX(p.longitude));
  const sorted = [...xs].sort((a, b) => a - b);
  let start = sorted[0];
  let widest = 1 - (sorted[sorted.length - 1] - sorted[0]);
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (gap > widest) {
      widest = gap;
      start = sorted[i];
    }
  }
  return route.map((p, i) => ({ x: xs[i] < start ? xs[i] + 1 : xs[i], y: mercY(p.latitude) }));
}

/** `least` is the smallest piece of the world the frame shows, across its width (1 is all of it). */
export function frameRoute(route: RoutePoint[], width: number, height: number, insets: Insets, least = MIN_WORLD): RouteFrame {
  if (route.length === 0 || width <= 0 || height <= 0) return { region: null, points: [] };
  const pts = plane(route);
  const minX = Math.min(...pts.map((p) => p.x));
  const maxX = Math.max(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const maxY = Math.max(...pts.map((p) => p.y));
  const innerW = Math.max(1, width - insets.left - insets.right);
  const innerH = Math.max(1, height - insets.top - insets.bottom);

  // World units per point of the picture, the same in both directions.
  const unit = Math.max((maxX - minX) / innerW, (maxY - minY) / innerH, least / width);
  const left = (minX + maxX) / 2 - (insets.left + innerW / 2) * unit;
  let top = (minY + maxY) / 2 - (insets.top + innerH / 2) * unit;
  const worldW = width * unit;
  const worldH = height * unit;
  const fits = worldW <= MAX_WORLD && worldH <= MAX_WORLD;
  // Not past the end of the map: the picture would move, the route would not.
  if (fits) top = Math.max((1 - MAX_WORLD) / 2, Math.min(top, 1 - (1 - MAX_WORLD) / 2 - worldH));

  const points = pts.map((p) => ({ x: (p.x - left) / unit, y: (p.y - top) / unit }));
  if (!fits) return { region: null, points };

  const north = latOf(top);
  const south = latOf(top + worldH);
  return {
    region: {
      latitude: (north + south) / 2,
      longitude: wrapLng((left + worldW / 2) * 360 - 180),
      latitudeDelta: north - south,
      longitudeDelta: worldW * 360,
    },
    points,
  };
}

/** How far a leg bows out, as a part of its length. */
const BOW = 0.16;
const STEPS = 20;

/**
 * The flown line: every leg a gentle arc, bowing to alternate sides. Points
 * rather than bezier commands, so its length is known (for drawing it bit by
 * bit) and the live map can draw the same line.
 */
export function curveRoute(points: XY[]): XY[] {
  if (points.length === 0) return [];
  const out: XY[] = [points[0]];
  let side = 1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a.x === b.x && a.y === b.y) continue;
    // Straight back to where one came from: the other way round, not the same line twice.
    const back = i > 1 && points[i - 2].x === b.x && points[i - 2].y === b.y;
    if (back) side = -side;
    const cx = (a.x + b.x) / 2 + (b.y - a.y) * BOW * side;
    const cy = (a.y + b.y) / 2 - (b.x - a.x) * BOW * side;
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS;
      const u = 1 - t;
      out.push({ x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y });
    }
    side = -side;
  }
  return out;
}

export function lineLength(line: XY[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y);
  return sum;
}

/** How far along the line (0 to 1) each stop lies, for letting its pin land when the line gets there. */
export function stopFractions(points: XY[]): number[] {
  const total = lineLength(curveRoute(points)) || 1;
  return points.map((_, i) => lineLength(curveRoute(points.slice(0, i + 1))) / total);
}

export function svgPath(line: XY[]): string {
  return line.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
}

/** The same arcs as coordinates, for the live map. */
export function curveCoordinates(route: RoutePoint[]): RoutePoint[] {
  if (route.length < 2) return route;
  return curveRoute(plane(route)).map((p) => ({ latitude: latOf(p.y), longitude: wrapLng(p.x * 360 - 180) }));
}
