/**
 * Hand-drawn shapes as SVG paths. Each shape is drawn twice with a little wobble,
 * like a pen going over a line again. A seed keeps a shape the same between renders.
 */

/** Small deterministic random numbers, so a card's wobble does not change on every frame. */
export function seeded(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Turns any string (an id, a title) into a seed. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return Math.abs(h) || 1;
}

type Pt = [number, number];

function wobblyLine(a: Pt, b: Pt, rnd: () => number, amp: number): string {
  const mx = (a[0] + b[0]) / 2 + (rnd() - 0.5) * amp;
  const my = (a[1] + b[1]) / 2 + (rnd() - 0.5) * amp;
  return `Q${mx.toFixed(1)} ${my.toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
}

/**
 * A wobbly rounded rectangle. Returns the outline (two passes) and a fill shape.
 * `r` is the corner radius, `amp` how shaky the pen is.
 */
export function sketchRect(w: number, h: number, seed: number, r = 14, amp = 2.4) {
  const passes: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const rnd = seeded(seed + pass * 977);
    const j = () => (rnd() - 0.5) * amp;
    const i = 1.5 + pass * 0.6; // inset so strokes are not clipped
    const p: Pt[] = [
      [i + r + j(), i + j()],
      [w - i - r + j(), i + j()],
      [w - i + j(), i + r + j()],
      [w - i + j(), h - i - r + j()],
      [w - i - r + j(), h - i + j()],
      [i + r + j(), h - i + j()],
      [i + j(), h - i - r + j()],
      [i + j(), i + r + j()],
    ];
    const c: Pt[] = [
      [w - i, i],
      [w - i, h - i],
      [i, h - i],
      [i, i],
    ];
    let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
    d += wobblyLine(p[0], p[1], rnd, amp * 1.6);
    d += `Q${c[0][0]} ${c[0][1]} ${p[2][0].toFixed(1)} ${p[2][1].toFixed(1)}`;
    d += wobblyLine(p[2], p[3], rnd, amp * 1.6);
    d += `Q${c[1][0]} ${c[1][1]} ${p[4][0].toFixed(1)} ${p[4][1].toFixed(1)}`;
    d += wobblyLine(p[4], p[5], rnd, amp * 1.6);
    d += `Q${c[2][0]} ${c[2][1]} ${p[6][0].toFixed(1)} ${p[6][1].toFixed(1)}`;
    d += wobblyLine(p[6], p[7], rnd, amp * 1.6);
    d += `Q${c[3][0]} ${c[3][1]} ${(p[0][0] + (pass ? 3 : 0)).toFixed(1)} ${p[0][1].toFixed(1)}`;
    passes.push(d);
  }
  return { outline: passes, fill: passes[0] + 'Z' };
}

/** A wobbly circle (for avatars, stamps, the send button). */
export function sketchCircle(size: number, seed: number, amp = 2) {
  const passes: string[] = [];
  const c = size / 2;
  for (let pass = 0; pass < 2; pass++) {
    const rnd = seeded(seed + pass * 389);
    const r0 = c - 2 - pass * 0.8;
    const steps = 10;
    const start = rnd() * Math.PI * 2;
    const pts: Pt[] = [];
    for (let k = 0; k <= steps; k++) {
      const a = start + (k / steps) * Math.PI * 2 * (pass ? 1.03 : 1);
      const rr = r0 + (rnd() - 0.5) * amp;
      pts.push([c + Math.cos(a) * rr, c + Math.sin(a) * rr]);
    }
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let k = 1; k < pts.length; k++) {
      const prev = pts[k - 1];
      const cur = pts[k];
      const mid: Pt = [(prev[0] + cur[0]) / 2, (prev[1] + cur[1]) / 2];
      const out = [(mid[0] - c) * 1.04 + c, (mid[1] - c) * 1.04 + c];
      d += `Q${out[0].toFixed(1)} ${out[1].toFixed(1)} ${cur[0].toFixed(1)} ${cur[1].toFixed(1)}`;
    }
    passes.push(d);
  }
  return { outline: passes, fill: passes[0] + 'Z' };
}

/** A gentle wave line across a width, for the sea under headers and empty pages. */
export function wavePath(width: number, height: number, waveLen = 40, amp = 5): string {
  const mid = height / 2;
  let d = `M0 ${mid}`;
  for (let x = 0; x < width + waveLen; x += waveLen) {
    d += ` Q${x + waveLen / 4} ${mid - amp} ${x + waveLen / 2} ${mid} T${x + waveLen} ${mid}`;
  }
  return d;
}
