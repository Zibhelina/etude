import assert from "node:assert/strict";

// Hold one local request before it reaches the worker. Other requests still run.
export async function delayWrite(page, method, prefix) {
  await page.evaluate(([method, prefix]) => {
    const send = window.__etudeTransport;
    window.resumeWrite = null;
    window.__etudeTransport = async (input, opts) => {
      if (opts?.method === method && String(input).startsWith(prefix)) {
        window.__etudeTransport = send;
        await new Promise((resolve) => { window.resumeWrite = resolve; });
      }
      return send(input, opts);
    };
  }, [method, prefix]);
  return {
    waiting: () => page.waitForFunction(() => typeof window.resumeWrite === "function"),
    release: () => page.evaluate(() => window.resumeWrite()),
  };
}

export async function checkReloadGuard(page, expected, step) {
  const warned = await page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  assert.equal(warned, expected, step);
  if (expected && (process.env.BROWSER_ENGINE ?? "chromium") === "chromium") {
    const unload = page.waitForEvent("dialog", { timeout: 4000 });
    await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
    const dialog = await unload;
    assert.equal(dialog.type(), "beforeunload");
    await dialog.dismiss();
  }
}
