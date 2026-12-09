import { h } from './dom';
import { mapHeight, mapPoint, mapWidth } from './mapCoordinates';
import type { JourneyLocation } from '../core/types';

export type MapMode = 'region' | 'local';
export interface MapPin {
  place: JourneyLocation;
  state: 'current' | 'open' | 'next' | 'locked' | 'town' | 'site';
  reachable?: boolean;
  description: string;
  activate(): void;
}
type Anchor = { x: number; y: number };
type Box = Anchor & { width: number; height: number };
// Reopening the map creates fresh buttons. Cache geometry only, never their handlers.
const labelLayouts = new Map<string, Box[]>();
const constrain = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;

function overlap(a: Box, b: Box): number {
  return Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
}

/** Keep neighboring exits individually tappable, including multiple floors at one map coordinate. */
function placeLabel(anchor: Anchor, width: number, height: number, direction: number, bounds: Box, obstacles: Box[]): Box {
  let best = { ...anchor, width, height };
  let bestScore = Infinity;
  let bestOverlap = Infinity;
  const cos = Math.cos(direction), sin = Math.sin(direction);
  const assess = (left: number, top: number) => {
    const x = constrain(left, 4, bounds.width - width - 4);
    const y = constrain(top, 4, bounds.height - height - 4);
    const box = { x, y, width, height };
    const padded = { x: x - 2, y: y - 2, width: width + 4, height: height + 4 };
    const dx = x + width / 2 - anchor.x, dy = y + height / 2 - anchor.y;
    const length = Math.hypot(dx, dy);
    const alignment = length ? (cos * dx + sin * dy) / length : 0;
    let score = length + (1 - alignment) * 55;
    if (score >= bestScore) return;
    let obstruction = 0;
    for (const obstacle of obstacles) {
      const area = overlap(padded, obstacle);
      obstruction += area;
      score += area * 5000;
      if (score >= bestScore) return;
    }
    best = box; bestScore = score; bestOverlap = obstruction;
  };
  for (const distance of [8, 22, 43, 72, 105, 145]) {
    for (let i = 0; i < 16; i++) {
      const angle = direction + Math.PI * i / 8;
      assess(anchor.x - width / 2 + Math.cos(angle) * (distance + width / 2),
        anchor.y - height / 2 + Math.sin(angle) * (distance + height / 2));
    }
  }
  // At small widths a label can collide with an unrelated map dot even at the
  // ends of its leader. Search the whole paper before covering a selectable spot.
  if (bestOverlap > 0) {
    for (let x = 4; x <= bounds.width - width; x += 6)
      for (let y = 4; y <= bounds.height - height; y += 6) assess(x, y);
  }
  return best;
}

function isDot(pin: MapPin): boolean {
  return pin.state === 'town' || pin.state === 'site' || pin.state === 'current';
}

function mapWindow(mode: MapMode, pins: MapPin[], center: string): Box {
  if (mode === 'region') return { x: 0, y: 0, width: mapWidth, height: mapHeight };
  const local = [mapPoint(center), ...pins.filter((pin) => !isDot(pin)).map((p) => mapPoint(p.place.id))];
  const xs = local.map(([x]) => x), ys = local.map(([, y]) => y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const rightEdge = Math.max(...xs), lowerEdge = Math.max(...ys);
  const width = Math.min(mapWidth, Math.max(65, rightEdge - left + 32, (lowerEdge - top + 30) * mapWidth / mapHeight));
  const height = width * mapHeight / mapWidth;
  return {
    x: constrain((left + rightEdge - width) / 2, 0, mapWidth - width),
    y: constrain((top + lowerEdge - height) / 2, 0, mapHeight - height),
    width, height,
  };
}

export class JourneyMap {
  readonly element = h('div', { class: 'journey-map', role: 'group', 'aria-label': '지도 위 장소' });
  private art = h('img', { class: 'journey-art', src: '/map/kanto.png', alt: '', draggable: false });
  private lines = h('canvas', { class: 'journey-lines', 'aria-hidden': 'true' });
  private targets = h('div', { class: 'journey-targets' });
  private markers: { pin: MapPin; el: HTMLButtonElement }[] = [];
  private anchors: { pin: MapPin; el: HTMLButtonElement }[] = [];
  private mode: MapMode = 'region';
  private center = '';
  private resize = new ResizeObserver(() => this.draw());

  constructor() {
    this.element.append(this.art, this.lines, this.targets);
    this.resize.observe(this.element);
  }

  destroy(): void { this.resize.disconnect(); }

  update(mode: MapMode, pins: MapPin[], center: string): void {
    this.center = center;
    this.mode = mode;
    this.markers = pins.map((pin) => {
      const el = h('button', {
        type: 'button', class: `map-pin map-${pin.state}${pin.reachable ? ' map-reachable' : ''}`, 'data-place': pin.place.id, 'data-name': pin.place.name,
        title: pin.description, 'aria-label': pin.description,
        onclick: () => pin.activate(),
      }, h('i', { class: 'pin-symbol', 'aria-hidden': 'true' }),
      isDot(pin) ? null : h('span', {}, pin.place.name));
      return { pin, el };
    });
    // A leader and its caption are two pointer surfaces for the same exit.
    // A shared tile already has an interactive dot for inspecting all its floors.
    const dots = new Set(pins.filter(isDot).map((pin) => mapPoint(pin.place.id).join(',')));
    this.anchors = this.markers.filter(({ pin }) => !isDot(pin) && !dots.has(mapPoint(pin.place.id).join(',')))
      .map(({ pin }) => ({
        pin, el: h('button', {
          type: 'button', class: 'map-anchor', 'data-anchor': pin.place.id,
          tabindex: '-1', 'aria-hidden': 'true', title: pin.description, onclick: () => pin.activate(),
        }),
      }));
    this.targets.replaceChildren(...this.anchors.map(({ el }) => el), ...this.markers.map(({ el }) => el));
    this.draw();
  }

  private draw(): void {
    const width = this.element.clientWidth, height = this.element.clientHeight;
    if (!width || !height || !this.markers.length) return;
    const frame = mapWindow(this.mode, this.markers.map((m) => m.pin), this.center);
    const project = (id: string): Anchor => {
      const [x, y] = mapPoint(id);
      return { x: (x - frame.x) * width / frame.width, y: (y - frame.y) * height / frame.height };
    };
    // Measure every label before changing any styles or resizing the canvas.
    const labels = this.markers.filter(({ pin }) => !isDot(pin)).map(({ pin, el }) => ({
      pin, el, anchor: project(pin.place.id), width: el.offsetWidth, height: el.offsetHeight,
    }));
    const cacheKey = JSON.stringify([width, height, this.mode, this.center,
      this.markers.map(({ pin }) => [pin.place.id, pin.state]),
      labels.map((label) => [label.width, label.height])]);
    Object.assign(this.art.style, {
      width: `${100 * mapWidth / frame.width}%`, height: `${100 * mapHeight / frame.height}%`,
      left: `${-100 * frame.x / frame.width}%`, top: `${-100 * frame.y / frame.height}%`,
    });
    const scale = window.devicePixelRatio || 1;
    this.lines.width = Math.round(width * scale);
    this.lines.height = Math.round(height * scale);
    const ctx = this.lines.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    const current = project(this.center);
    const dots = [...this.markers.filter(({ pin }) => isDot(pin)), ...this.anchors]
      .map(({ pin, el }) => ({ pin, el, ...project(pin.place.id) }));
    const obstacles: Box[] = [current, ...labels.map(({ anchor }) => anchor)].map(
      ({ x, y }) => ({ x: x - 7, y: y - 7, width: 14, height: 14 }),
    );
    const sharedCount = labels.filter(({ anchor }) => anchor.x === current.x && anchor.y === current.y).length;
    for (const dot of dots) {
      let separation = 24;
      for (const other of dots) if (other !== dot) {
        const d = Math.max(Math.abs(dot.x - other.x), Math.abs(dot.y - other.y));
        if (d > 0) separation = Math.min(separation, d);
      }
      // In dense stretches retain an independently clickable centre for every
      // marker. Zooming around that stretch gives its targets more screen area.
      const target = Math.max(6, Math.min(24, separation * 1.5));
      Object.assign(dot.el.style, { width: `${target}px`, height: `${target}px`, left: `${dot.x}px`, top: `${dot.y}px` });
      dot.el.hidden = dot.x < 0 || dot.y < 0 || dot.x > width || dot.y > height;
      if (!dot.el.hidden && dot.pin.state !== 'current') obstacles.push({ x: dot.x - 2.5, y: dot.y - 2.5, width: 5, height: 5 });
    }
    let boxes = labelLayouts.get(cacheKey);
    if (!boxes) {
      let sharedAnchorIndex = 0;
      boxes = labels.map((label) => {
        const dx = label.anchor.x - current.x, dy = label.anchor.y - current.y;
        const direction = dx || dy ? Math.atan2(dy, dx) : sharedAnchorIndex++ * Math.PI * 2 / sharedCount;
        const box = placeLabel(label.anchor, label.width, label.height, direction, { x: 0, y: 0, width, height }, obstacles);
        obstacles.push(box);
        return box;
      });
      if (labelLayouts.size >= 32) labelLayouts.delete(labelLayouts.keys().next().value!);
      labelLayouts.set(cacheKey, boxes);
    }
    for (const [index, { pin, el, anchor }] of labels.entries()) {
      const box = boxes[index]!;
      el.style.left = `${box.x}px`; el.style.top = `${box.y}px`;
      const x = constrain(anchor.x, box.x + 2, right(box) - 2);
      const y = constrain(anchor.y, box.y + 2, bottom(box) - 2);
      ctx.beginPath(); ctx.moveTo(anchor.x, anchor.y); ctx.lineTo(x, y);
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#26322d'; ctx.stroke();
      ctx.lineWidth = 1.5; ctx.strokeStyle = pin.state === 'next' ? '#ffdf77' : '#ede8d9'; ctx.stroke();
      if (anchor.x !== current.x || anchor.y !== current.y) {
        ctx.fillStyle = '#273a31'; ctx.fillRect(anchor.x - 3, anchor.y - 3, 6, 6);
        ctx.fillStyle = pin.state === 'next' ? '#ffdc6e' : '#fff6d9'; ctx.fillRect(anchor.x - 1.5, anchor.y - 1.5, 3, 3);
      }
    }
  }
}
