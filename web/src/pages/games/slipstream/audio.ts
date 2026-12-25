// Speed-driven wind plus ski hum. The hum cuts out in the air, which makes a jump feel weightless.

import { gameAudio } from "../shared/sound.ts";

interface AudioRig {
  readonly wind: GainNode;
  readonly windTone: BiquadFilterNode;
  readonly hum: GainNode;
  readonly humTone: BiquadFilterNode;
  readonly src: AudioBufferSourceNode;
}

export class SledAudio {
  private rig: AudioRig | null = null;

  private build(): void {
    const ctx = gameAudio.getContext();
    const bus = gameAudio.getSfxBus();
    if (!ctx || !bus || this.rig) return;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const voice = (type: BiquadFilterType, hz: number, q: number) => {
      const tone = ctx.createBiquadFilter();
      tone.type = type;
      tone.frequency.value = hz;
      tone.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(tone).connect(gain).connect(bus);
      return { tone, gain };
    };
    const wind = voice("bandpass", 420, 0.8);
    const hum = voice("bandpass", 2600, 3.2);
    src.start();
    this.rig = { wind: wind.gain, windTone: wind.tone, hum: hum.gain, humTone: hum.tone, src };
  }

  update(speed: number, grounded: boolean): void {
    if (speed > 0) this.build();
    const ctx = gameAudio.getContext();
    if (!this.rig || !ctx) return;
    const k = Math.min(1, speed / 45);
    const now = ctx.currentTime;
    this.rig.wind.gain.setTargetAtTime(k * k * 0.2, now, 0.06);
    this.rig.windTone.frequency.setTargetAtTime(260 + k * 900, now, 0.08);
    this.rig.hum.gain.setTargetAtTime(grounded ? 0.02 + k * 0.09 : 0, now, grounded ? 0.03 : 0.012);
    this.rig.humTone.frequency.setTargetAtTime(1500 + k * 2600, now, 0.05);
  }

  dispose(): void {
    if (!this.rig) return;
    try { this.rig.src.stop(); } catch { /* already stopped */ }
    this.rig.wind.disconnect();
    this.rig.hum.disconnect();
    this.rig = null;
  }
}
