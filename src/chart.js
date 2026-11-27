import { indicators } from './engine.js';

export class CandleChart {
  bars = [];
  count = 85;
  offset = 0;
  pointer = null;

  constructor(canvas, onHover = () => {}) {
    this.canvas = canvas;
    this.hover = onHover;
    this.resize = new ResizeObserver(() => this.draw());
    this.resize.observe(canvas);
    canvas.addEventListener('wheel', event => {
      if (!this.bars.length) return;
      event.preventDefault();
      this.count = Math.max(12, Math.min(500, this.count + Math.sign(event.deltaY) * 9));
      this.draw();
    }, { passive: false });
    canvas.addEventListener('pointerdown', event => {
      this.drag = { x: event.clientX, offset: this.offset };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (this.drag && this.step) {
        this.offset = this.drag.offset + Math.round((event.clientX - this.drag.x) / this.step);
      }
      this.pointer = { x: event.offsetX, y: event.offsetY };
      this.draw();
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(name, () => { this.drag = null; });
    }
    canvas.addEventListener('pointerleave', () => { this.pointer = null; this.draw(); });
  }

  set(bars, options = {}) {
    this.bars = bars;
    this.options = options;
    this.series = options.overlays ? indicators(bars) : null;
    this.markers = new Map();
    if (options.marks) {
      const threshold = bars.at(-301)?.time ?? 0;
      const atr = indicators(bars).atr14;
      const indexes = new Map(bars.map(({ time }, index) => [time, index]));
      const add = (time, direction, text, color, outcome = false) => {
        if (time < threshold || !indexes.has(time)) return;
        const index = indexes.get(time), bar = bars[index], distance = (atr[index] ?? 0) * 0.65;
        if (!outcome && atr[index] === null) return;
        const price = outcome ? bar.high : direction === 'BUY' ? bar.low - distance : bar.high + distance;
        const entries = this.markers.get(time) ?? [];
        entries.push({ price, text, color, outcome });
        this.markers.set(time, entries);
      };
      for (const signal of options.signals ?? []) {
        const { time, direction, result, firstTime, endTime } = signal;
        add(time, direction, direction === 'BUY' ? '▲' : '▼', direction === 'BUY' ? '#168674' : '#a52a34');
        if (signal.first === 'loss') add(firstTime, direction, 'MG1', '#eea65a');
        if (result === 'direct') add(endTime, direction, '✔', '#35c3a6', true);
        if (result === 'recovery') add(endTime, direction, '✔ MG1 WIN', '#35c3a6', true);
        if (result === 'loss') add(endTime, direction, '✖', '#ec7783', true);
      }
    }
    this.draw();
  }

  fit() { this.offset = 0; this.count = 85; this.draw(); }

  draw() {
    const { canvas, bars } = this;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const ctx = canvas.getContext('2d'), dpr = devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.scale(dpr, dpr);
    const palette = getComputedStyle(canvas);
    const grid = palette.getPropertyValue('--grid'), muted = palette.getPropertyValue('--muted');
    const plot = Math.max(30, width - 78), top = 32, bottom = height - 27;
    const line = (x, y, a, b, color) => {
      ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(a, b); ctx.stroke();
    };
    ctx.font = '11px ui-monospace, monospace';
    line(plot, 0, plot, height, grid);
    line(0, bottom, width, bottom, grid);
    for (let i = 0; i <= 8; i++) {
      const x = i * plot / 8;
      line(x, 0, x, bottom, grid);
    }
    this.offset = Math.max(0, Math.min(this.offset, bars.length - 1));
    const end = bars.length - this.offset;
    const start = Math.max(0, end - this.count);
    const visible = bars.slice(start, end);
    const ranges = visible.flatMap(bar => [bar.low, bar.high, ...(this.markers?.get(bar.time) ?? []).map(marker => marker.price)]);
    if (this.series) ranges.push(...[...this.series.ema.slice(start, end), ...this.series.sma.slice(start, end)].filter(Number.isFinite));
    const min = ranges.length ? Math.min(...ranges) : 0;
    const max = ranges.length ? Math.max(...ranges) : 1;
    const pad = (max - min || Math.abs(max) * .01 || 1) * .07;
    const low = min - pad, high = max + pad;
    const yPrice = value => top + (high - value) * (bottom - top) / (high - low);
    const price = value => new Intl.NumberFormat('en', { maximumSignificantDigits: 7 }).format(value);
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: this.options?.zone ?? 'UTC', month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
    for (let i = 0; i <= 6; i++) {
      const y = top + i * (bottom - top) / 6;
      line(0, y, plot, y, grid);
      if (visible.length) { ctx.fillStyle = muted; ctx.fillText(price(high - i * (high - low) / 6), plot + 5, y + 3); }
    }
    this.hover(bars.at(-1));
    if (!visible.length) return;
    this.step = plot / visible.length;
    const xAt = i => (i + .5) * this.step;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, top, plot, bottom - top); ctx.clip();
    visible.forEach((bar, index) => {
      const x = xAt(index), color = bar.close > bar.open ? '#168674' : '#a52a34';
      line(x, yPrice(bar.low), x, yPrice(bar.high), color);
      const open = yPrice(bar.open), close = yPrice(bar.close), body = Math.min(this.step * .72, 18);
      ctx.fillStyle = color;
      ctx.fillRect(x - body / 2, Math.min(open, close), body, Math.max(1, Math.abs(open - close)));
      for (const marker of this.markers?.get(bar.time) ?? []) {
        ctx.fillStyle = marker.color;
        ctx.fillText(marker.text, Math.max(0, x - 5), yPrice(marker.price) - (marker.outcome ? 5 : 0));
      }
    });
    if (this.series) {
      for (const [name,color] of [['ema','#efc36c'],['sma','#59d7eb']]) {
        ctx.beginPath(); ctx.strokeStyle = color;
        for (let i = start; i < end; i++) {
          const value = this.series[name][i];
          if (value !== null) ctx.lineTo(xAt(i - start), yPrice(value));
        }
        ctx.stroke();
      }
    }
    const liveY = yPrice(bars.at(-1).close);
    ctx.setLineDash([4, 4]); line(0, liveY, plot, liveY, '#168674'); ctx.setLineDash([]);
    ctx.restore();
    for (let i = 0; i < visible.length; i += Math.max(1, Math.ceil(105 / this.step))) {
      ctx.fillStyle = muted; ctx.fillText(clock.format(visible[i].time * 1000), Math.min(xAt(i), plot - 95), bottom + 17);
    }
    const point = this.pointer;
    if (point && point.x < plot && point.y < bottom) {
      const index = Math.min(visible.length - 1, Math.max(0, Math.floor(point.x / this.step)));
      ctx.setLineDash([3, 3]); line(xAt(index), top, xAt(index), bottom, muted); line(0, point.y, plot, point.y, muted); ctx.setLineDash([]);
      ctx.fillStyle = muted; ctx.fillText(price(high - (point.y - top) * (high - low) / (bottom - top)), plot + 5, point.y + 4);
      this.hover(visible[index]);
    }
  }
}

export function equity(canvas, values) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = devicePixelRatio || 1;
  canvas.width = width * dpr; canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const min = Math.min(...values), span = Math.max(...values) - min || 1;
  ctx.strokeStyle = '#168674'; ctx.lineWidth = 2; ctx.beginPath();
  values.forEach((value, i) => ctx.lineTo(12 + i * (width - 24) / Math.max(1, values.length - 1), height - 17 - (value - min) * (height - 34) / span));
  if (values.length === 1) ctx.lineTo(width - 12, height - 17);
  ctx.stroke();
}
