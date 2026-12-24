import { useCallback, useEffect, useState } from "react";

export type DeckCoverShape = "square" | "card";
export type DeckDetailLayout = "poster" | "card" | "split";

const SHAPE_KEY = "etude.deckCoverShape.v1";
const DETAIL_KEY = "etude.deckDetailLayout.v1";
const SHAPE_EVENT = "etude:deck-cover-shape";
const DETAIL_EVENT = "etude:deck-detail-layout";

function readShape(): DeckCoverShape {
  try {
    return localStorage.getItem(SHAPE_KEY) === "card" ? "card" : "square";
  } catch {
    return "square";
  }
}

function readDetailLayout(): DeckDetailLayout {
  try {
    const v = localStorage.getItem(DETAIL_KEY);
    return v === "split" || v === "poster" ? v : "card";
  } catch {
    return "card";
  }
}

export function useDeckCoverShape(): [DeckCoverShape, (next: DeckCoverShape) => void] {
  const [shape, setShapeState] = useState<DeckCoverShape>(readShape);
  useEffect(() => {
    const sync = () => setShapeState(readShape());
    window.addEventListener(SHAPE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(SHAPE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const setShape = useCallback((next: DeckCoverShape) => {
    try { localStorage.setItem(SHAPE_KEY, next); } catch {}
    setShapeState(next);
    window.dispatchEvent(new Event(SHAPE_EVENT));
  }, []);
  return [shape, setShape];
}

export function useDeckDetailLayout(): [DeckDetailLayout, (next: DeckDetailLayout) => void] {
  const [layout, setLayoutState] = useState<DeckDetailLayout>(readDetailLayout);
  useEffect(() => {
    const sync = () => setLayoutState(readDetailLayout());
    window.addEventListener(DETAIL_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(DETAIL_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const setLayout = useCallback((next: DeckDetailLayout) => {
    try { localStorage.setItem(DETAIL_KEY, next); } catch {}
    setLayoutState(next);
    window.dispatchEvent(new Event(DETAIL_EVENT));
  }, []);
  return [layout, setLayout];
}
