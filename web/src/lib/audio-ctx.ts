/** The browser's AudioContext class, by its old WebKit name where that's the only one; undefined without Web Audio. */
export function audioContextClass(): typeof AudioContext | undefined {
  return window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}
