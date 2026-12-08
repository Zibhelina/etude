// Interface Studio controller: registers commands, restores saved layout + CSS on boot,
// and synchronizes resets triggered from Settings -> Plugins.
const STATE_KEY = "studio";
const EMPTY_STATE = { preset: "default", layout: {}, css: "" };

async function readSaved() {
  try {
    const raw = await etude.storage.get(STATE_KEY);
    if (!raw || typeof raw !== "object") return { ...EMPTY_STATE, layout: {} };
    return {
      preset: typeof raw.preset === "string" ? raw.preset : "custom",
      layout: raw.layout && typeof raw.layout === "object" && !Array.isArray(raw.layout) ? raw.layout : {},
      css: typeof raw.css === "string" ? raw.css : "",
    };
  } catch {
    return { ...EMPTY_STATE, layout: {} };
  }
}

async function applyState(state) {
  const hasLayout = state.layout && Object.keys(state.layout).length > 0;
  try {
    if (hasLayout) await etude.ui.setLayout(state.layout);
    else await etude.ui.clearLayout();
  } catch {
    // `ui.layout` permission may be revoked independently.
  }
  try {
    if (state.css && state.css.trim()) await etude.ui.setStyle(state.css);
    else await etude.ui.clearStyle();
  } catch {
    // `ui.style` permission may be revoked independently.
  }
}

async function resetAll() {
  try {
    await etude.storage.set(STATE_KEY, { ...EMPTY_STATE, layout: {} });
  } catch {}
  await applyState(EMPTY_STATE);
  try {
    await etude.floating.post({ type: "reset", state: EMPTY_STATE });
  } catch {}
}

await etude.commands.register({
  id: "toggle-studio",
  label: "Interface Studio: Open / close panel",
  shortcut: "Mod+Alt+I",
  contextMenu: true,
  async run() {
    if (await etude.floating.isOpen()) {
      await etude.floating.close();
    } else {
      await etude.floating.open({
        view: "studio",
        title: "Interface Studio",
        width: 448,
        height: 584,
      });
    }
  },
});

await etude.commands.register({
  id: "open-studio-screen",
  label: "Interface Studio: Open full screen",
  async run() {
    await etude.ui.openScreen("studio");
  },
});

await etude.commands.register({
  id: "open-dashboard",
  label: "Interface Studio: Open Focus Dashboard",
  contextMenu: true,
  async run() {
    await etude.ui.openScreen("dashboard");
  },
});

await etude.commands.register({
  id: "reset-default",
  label: "Interface Studio: Reset to default",
  async run() {
    await resetAll();
  },
});

etude.onUiReset(async () => {
  try {
    await etude.storage.set(STATE_KEY, { ...EMPTY_STATE, layout: {} });
  } catch {}
  try {
    await etude.floating.post({ type: "reset", state: EMPTY_STATE });
  } catch {}
});

// Restore the user's saved customization automatically on startup.
const initial = await readSaved();
if (Object.keys(initial.layout).length > 0 || initial.css.trim()) {
  await applyState(initial);
}
