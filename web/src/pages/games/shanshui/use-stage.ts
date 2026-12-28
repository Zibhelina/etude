// The canvas behind the interface: creates the 3D world and its sound, runs the frame loop, survives a lost WebGL context
// and lets the player look around.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import voiceSpriteUrl from "@/assets/games/shanshui-voice.mp3";
import type { Scene } from "./atmosphere";
import { ShanshuiAudio } from "./audio";
import type { BiomeId, GameMode } from "./modes";
import type { ShanshuiProgress, StrokeTemplate } from "./types";
import { ShanshuiWorld, type CameraPreset } from "./world";

export function useStage(hero: boolean, progressRef: RefObject<ShanshuiProgress>) {
  const [failed, setFailed] = useState(false);
  /** Bumped when the browser hands back a lost WebGL context, to rebuild the world. */
  const [generation, setGeneration] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const worldRef = useRef<ShanshuiWorld | null>(null);
  const audioRef = useRef<ShanshuiAudio | null>(null);
  /** Called once per frame before the world moves. The game replaces it on every render. */
  const frameRef = useRef<(dt: number) => void>(() => undefined);
  /** Whether a new voice may speak. Listening always does. */
  const speechRef = useRef(true);
  const settledRef = useRef(false);
  const orbitRef = useRef({ pointer: -1, x: 0, y: 0 });

  /** Recentres the valley in the space the dock leaves free: beside it on wide screens, above it on phones. */
  const clearDock = useCallback(() => {
    const [stage, dock] = [stageRef.current, dockRef.current];
    if (!stage || !dock) return worldRef.current?.setCovered(0, 0);
    const [w, h] = [stage.clientWidth, stage.clientHeight];
    const sheet = dock.offsetWidth > w * 0.7;
    worldRef.current?.setCovered(sheet ? 0 : 1 - dock.offsetLeft / w, sheet ? 1 - dock.offsetTop / h : 0);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    let world: ShanshuiWorld;
    try {
      world = new ShanshuiWorld(canvas, stage.clientWidth, stage.clientHeight, { heroCapture: hero });
    } catch (error) {
      console.error("Shanshui could not start WebGL", error);
      setFailed(true);
      return;
    }
    worldRef.current = world;
    settledRef.current = false;
    const audio = new ShanshuiAudio(voiceSpriteUrl);
    audio.setMuted(progressRef.current.muted);
    audio.setSpeechEnabled(speechRef.current);
    audioRef.current = audio;

    const lost = (e: Event) => {
      e.preventDefault();
      teardown();
    };
    const restored = () => setGeneration((n) => n + 1);
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);

    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      frame = requestAnimationFrame(tick);
      // The first frame can be stamped before `last` was read, so never let time run backwards.
      const dt = Math.min(Math.max(0, (now - last) / 1000), 0.05);
      last = now;
      frameRef.current(dt);
      world.step(dt);
      if (stage.dataset.ready !== "true") stage.dataset.ready = "true";
    });

    const observer = new ResizeObserver(() => {
      world.resize(stage.clientWidth, stage.clientHeight);
      clearDock();
    });
    observer.observe(stage);
    // Runs as soon as the context goes: its objects can't be freed once a new context has taken its place.
    let live = true;
    function teardown() {
      if (!live) return;
      live = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      audio.dispose();
      world.dispose();
      worldRef.current = null;
      audioRef.current = null;
    }
    return () => {
      teardown();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
    };
  }, [clearDock, generation, hero, progressRef]);

  const orbitUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (orbitRef.current.pointer === e.pointerId) orbitRef.current.pointer = -1;
  };
  const orbit = {
    onPointerDown: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (hero || orbitRef.current.pointer !== -1 || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      orbitRef.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const drag = orbitRef.current;
      if (drag.pointer !== e.pointerId) return;
      worldRef.current?.orbitBy(e.clientX - drag.x, e.clientY - drag.y);
      orbitRef.current = { ...drag, x: e.clientX, y: e.clientY };
    },
    onPointerUp: orbitUp,
    onPointerCancel: orbitUp,
    onLostPointerCapture: orbitUp,
  };

  return { stageRef, canvasRef, dockRef, worldRef, audioRef, frameRef, speechRef, settledRef, generation, failed, clearDock, orbit };
}

/** Keeps the world showing what the game says, also after a lost context brought a new one. */
export function useStageView({ worldRef, settledRef, generation }: ReturnType<typeof useStage>, view: {
  mode: GameMode;
  scene: Scene;
  biome: BiomeId | null;
  preset: CameraPreset;
  ghost: StrokeTemplate | null;
}): void {
  const { mode, scene, biome, preset, ghost } = view;
  useEffect(() => worldRef.current?.setScenario(mode), [generation, mode, worldRef]);
  useEffect(() => {
    // A new world opens on the valley as it stands instead of waking it again.
    worldRef.current?.setAwakening(scene.awakening, !settledRef.current);
    settledRef.current = true;
  }, [generation, scene, settledRef, worldRef]);
  useEffect(() => worldRef.current?.setBiome(biome), [biome, generation, worldRef]);
  useEffect(() => worldRef.current?.setCameraPreset(preset), [generation, preset, worldRef]);
  useEffect(() => worldRef.current?.setGhostStroke(ghost), [generation, ghost, worldRef]);
}
