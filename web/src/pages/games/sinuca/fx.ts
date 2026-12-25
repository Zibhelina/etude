// Visual FX helpers (particles, pocket floating callouts, damped camera shake) for Sinuca.

export interface SinucaParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface SinucaCallout {
  x: number;
  y: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
}

export interface SinucaFxState {
  particles: SinucaParticle[];
  callouts: SinucaCallout[];
  shake: number;
}

export function createSinucaFx(): SinucaFxState {
  return { particles: [], callouts: [], shake: 0 };
}

export function spawnPocketBurst(fx: SinucaFxState, x: number, y: number, color: string, label: string): void {
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    const spd = 45 + Math.random() * 145;
    fx.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      life: 0,
      maxLife: 0.45 + Math.random() * 0.25,
      size: 2.2 + Math.random() * 2.4,
      color: i % 3 === 0 ? "#f8f4e6" : color,
    });
  }
  fx.callouts.push({
    x,
    y: y - 10,
    text: label,
    life: 0,
    maxLife: 0.85,
    color: "#f8f6ef",
  });
}

export function spawnChalkPuff(fx: SinucaFxState, x: number, y: number, angle: number): void {
  for (let i = 0; i < 9; i++) {
    const spread = angle + Math.PI + (Math.random() - 0.5) * 1.1;
    const spd = 25 + Math.random() * 65;
    fx.particles.push({
      x: x - Math.cos(angle) * 14,
      y: y - Math.sin(angle) * 14,
      vx: Math.cos(spread) * spd,
      vy: Math.sin(spread) * spd,
      life: 0,
      maxLife: 0.35 + Math.random() * 0.2,
      size: 1.8 + Math.random() * 2.2,
      color: i % 2 === 0 ? "#8dc4e6" : "#dceef7",
    });
  }
}

export function spawnImpactSparks(fx: SinucaFxState, x: number, y: number, intensity: number): void {
  if (intensity < 0.32) return;
  const count = Math.min(10, Math.floor(intensity * 10));
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 30 + Math.random() * 90 * intensity;
    fx.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      life: 0,
      maxLife: 0.24 + Math.random() * 0.14,
      size: 1.5 + Math.random() * 1.4,
      color: "#f6f3eb",
    });
  }
  if (intensity > 0.58) {
    fx.shake = Math.min(5.5, Math.max(fx.shake, (intensity - 0.5) * 9));
  }
}

export function stepSinucaFx(fx: SinucaFxState, dt: number): void {
  fx.shake = Math.max(0, fx.shake - dt * 26);

  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      fx.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-3.4 * dt);
    p.vy *= Math.exp(-3.4 * dt);
  }

  for (let i = fx.callouts.length - 1; i >= 0; i--) {
    const c = fx.callouts[i];
    c.life += dt;
    if (c.life >= c.maxLife) {
      fx.callouts.splice(i, 1);
      continue;
    }
    c.y -= 36 * dt;
  }
}

export function drawSinucaFx(ctx: CanvasRenderingContext2D, fx: SinucaFxState, portrait: boolean): void {
  for (const p of fx.particles) {
    const alpha = Math.max(0, 1 - p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.9;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (const c of fx.callouts) {
    const t = c.life / c.maxLife;
    const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
    ctx.save();
    ctx.translate(c.x, c.y);
    if (portrait) ctx.rotate(-Math.PI / 2);
    ctx.globalAlpha = alpha;
    ctx.font = "700 17px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillText(c.text, 1, 2);
    ctx.fillStyle = c.color;
    ctx.fillText(c.text, 0, 0);
    ctx.restore();
  }
}
