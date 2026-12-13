import { always, eventually } from "@antithesishq/bombadil";
import { actions, extract, weighted } from "@antithesishq/bombadil/browser";
import { defaultActions } from "@antithesishq/bombadil/browser/defaults";
export * from "@antithesishq/bombadil/browser/defaults/properties";

const ui = extract(({ document, window }) => {
  const root = document.getElementById("root");
  const visible = (selector) => [...document.querySelectorAll(selector)].some((el) => el.getClientRects().length);
  return {
    origin: window.location.origin,
    route: window.location.pathname,
    painted: !!root?.innerText.trim() && root.getBoundingClientRect().height > 0,
    crashed: !!root?.querySelector(':scope > [role="alert"] h1'),
    orphan: visible('[data-slot="dialog-overlay"], [data-slot="alert-dialog-overlay"], [data-slot="sheet-overlay"]') &&
      !visible('[role="dialog"], [role="alertdialog"]'),
    device: document.documentElement.dataset.device ?? null,
    editing: !!document.activeElement?.isContentEditable,
    warmingUp: window.performance.now() < 750,
    ratings: visible(".st-rb"),
  };
});

export const inApp = always(() => ui.current.origin === "http://127.0.0.1:4791" &&
  /^\/(?:start|decks|archive|deck|home|study|watch|browse|notes|calendar|agenda|stats|settings|market|course|types(?:\/.*)?|more|agents|etudex|ask)?$/.test(ui.current.route));
export const noCrashScreen = always(() => !ui.current.crashed);
export const liveRoot = always(eventually(() => ui.current.painted).within(3, "seconds"));
export const noOrphanBackdrop = always(eventually(() => !ui.current.orphan).within(2, "seconds"));

const keys = actions(() => {
  const codes = [9, 13, 27, 32, 37, 38, 39, 40];
  return codes.map((code) => ({ PressKey: { code } }));
});
const edit = actions(() => ui.current.editing ? [{ TypeText: { text: { Text: [1, 40] } } }] : []);
// Avoid leaving a lazy route before it mounts, and give a review time to flip before rating.
const review = actions(() => {
  if (ui.current.route !== "/study") return [];
  const codes = ui.current.ratings ? [49, 50, 51, 52, 85] : [32, 13, 32, 85];
  return ["Wait", ...codes.map((code) => ({ PressKey: { code } }))];
});
const mix = weighted([[100, defaultActions], [30, keys], [80, edit], [2000, review]]);
export const explore = actions(() => ui.current.warmingUp ? ["Wait"] : mix.generate());
