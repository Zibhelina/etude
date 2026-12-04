// Minimi / Fun mode is temporarily disabled across the UI.
// Exports are retained so existing settings and callers stay compatible.

export const funMode = () => false;

export function setFunMode(_on: boolean, _opts: { save?: boolean } = {}) {
  return undefined;
}

export async function loadFunMode() {
  return;
}

export function useFunMode(): boolean {
  return false;
}
