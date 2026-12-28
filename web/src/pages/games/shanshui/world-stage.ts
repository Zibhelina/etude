// Shared contract for Shanshui's mode-specific 3D scenarios (Journey valley, Burning Pagoda arena, Scholar's Study, Canal Night Market).

import type * as THREE from "three";

export interface ScenarioLighting {
  readonly zenith: string;
  readonly horizon: string;
  readonly coolHorizon: string;
  readonly nadir: string;
  readonly fogColor: string;
  readonly fogDensity: number;
  readonly keyColor: string;
  readonly keyIntensity: number;
  readonly keyPos: readonly [number, number, number];
  readonly fillSky: string;
  readonly fillGround: string;
  readonly fillIntensity: number;
  readonly night: number;
  readonly bloomStrength: number;
  readonly bloomThreshold: number;
}

export interface ScenarioStage {
  readonly group: THREE.Group;
  readonly lighting: ScenarioLighting;
  readonly cameraEye: readonly [number, number, number];
  readonly cameraTarget: readonly [number, number, number];
  /** Center of the 3D air-calligraphy plane & floating Jade Spirit Brush in this scenario. */
  readonly inkOrigin: readonly [number, number, number];
  readonly inkScale: number;
  update(dt: number, elapsed: number, intensity: number, extraCount?: number): void;
  dispose(): void;
}
