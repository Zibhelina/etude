// /api/account/*: the app's view of the Etude account. Each route maps to one AccountClient call.
import type { Hono } from "hono";
import type { Etude } from "../core/engine.ts";
import { accountFor, AccountError } from "../core/account.ts";
import { body, mimeEssence } from "./http.ts";

const COVER_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif"]);

export function accountRoutes(app: Hono, e: Etude) {
  const a = accountFor(e);
  const need = (v: unknown, what: string) => {
    if (typeof v !== "string" || !v.trim()) throw new AccountError(`${what} is required`, 400, "invalid");
    return v;
  };

  app.get("/api/account", async (c) => c.json(await a.status()));
  app.patch("/api/account/me", async (c) => c.json(await a.setDisplayName(String((await body(c)).displayName ?? ""))));
  app.put("/api/account/server", async (c) => c.json(a.setServer(String((await body(c)).server ?? ""))));
  app.post("/api/account/signin", async (c) => c.json(await a.signin(need((await body(c)).email, "email"))));
  app.post("/api/account/verify", async (c) => {
    const b = await body<Record<string, unknown> & { deviceName?: string }>(c);
    return c.json(await a.verify(need(b.code, "code"), b.deviceName, typeof b.email === "string" ? b.email : undefined));
  });
  app.post("/api/account/second-factor", async (c) => {
    const b = await body(c);
    return c.json(await a.secondStep({ code: typeof b.code === "string" ? b.code : undefined, recoveryCode: typeof b.recoveryCode === "string" ? b.recoveryCode : undefined }));
  });
  app.post("/api/account/signout", async (c) => c.json(await a.signout()));

  app.get("/api/account/two-factor", async (c) => c.json(await a.twoFactor()));
  app.put("/api/account/two-factor", async (c) => c.json(await a.setTwoFactor((await body(c)).enabled === true)));
  app.post("/api/account/authenticator", async (c) => c.json(await a.authenticatorStart()));
  app.post("/api/account/authenticator/confirm", async (c) => c.json(await a.authenticatorConfirm(need((await body(c)).code, "code"))));
  app.delete("/api/account/authenticator", async (c) => c.json(await a.removeAuthenticator()));
  app.post("/api/account/recovery-codes", async (c) => c.json(await a.newRecoveryCodes()));

  app.get("/api/account/passkeys", async (c) => c.json(await a.passkeys()));
  app.delete("/api/account/passkeys/:id", async (c) => c.json(await a.removePasskey(c.req.param("id"))));
  app.post("/api/account/passkeys/register/options", async (c) => c.json(await a.passkeyRegisterOptions()));
  app.post("/api/account/passkeys/register/verify", async (c) => c.json(await a.passkeyRegisterVerify(await body(c))));
  app.post("/api/account/passkeys/login/options", async (c) => c.json(await a.passkeyLoginOptions()));
  app.post("/api/account/passkeys/login/verify", async (c) => c.json(await a.passkeyLoginVerify(await body(c))));

  app.get("/api/account/devices", async (c) => c.json(await a.devices()));
  app.patch("/api/account/devices/:id", async (c) => c.json(await a.renameDevice(c.req.param("id"), need((await body(c)).name, "name"))));
  app.delete("/api/account/devices/:id", async (c) => c.json(await a.revokeDevice(c.req.param("id"))));

  app.get("/api/account/email", async (c) => c.json(await a.emailPending()));
  app.post("/api/account/email/start", async (c) => c.json(await a.emailStart(need((await body(c)).email, "email"))));
  app.post("/api/account/email/verify", async (c) => c.json(await a.emailVerify(need((await body(c)).code, "code"))));
  app.delete("/api/account/email", async (c) => c.json(await a.emailCancel()));

  app.get("/api/account/export", async (c) => {
    const data = await a.exportData();
    c.header("Content-Disposition", `attachment; filename="etude-account-${new Date().toISOString().slice(0, 10)}.json"`);
    c.header("Cache-Control", "no-store");
    return c.json(data);
  });
  app.post("/api/account/delete", async (c) => c.json(await a.deleteAccount(String((await body(c)).confirm ?? ""))));

  app.get("/api/account/billing", async (c) => c.json(await a.billing()));
  app.post("/api/account/billing/checkout", async (c) => {
    const b = await body(c);
    const plan = b?.plan === "yearly" ? "yearly" : "monthly";
    const tier = b?.tier === "plus" || b?.tier === "max" ? b.tier : "basic";
    return c.json(await a.syncCheckout(plan, tier));
  });
  app.post("/api/account/billing/credits/checkout", async (c) => {
    const pack = (await body(c))?.pack;
    if (pack !== "pack_10k" && pack !== "pack_50k") throw new AccountError("pack must be pack_10k or pack_50k", 400, "invalid");
    return c.json(await a.creditsCheckout(pack));
  });
  app.post("/api/account/billing/portal", async (c) => c.json(await a.billingPortal()));
  app.get("/api/account/billing/apple", async (c) => c.json(await a.appleInfo()));
  app.post("/api/account/billing/apple/transaction", async (c) => c.json(await a.appleTransaction(need((await body(c)).jws, "jws"))));
  app.get("/api/account/billing/google", async (c) => c.json(await a.googleInfo()));
  app.post("/api/account/billing/google/purchase", async (c) => c.json(await a.googlePurchase(need((await body(c)).purchaseToken, "purchaseToken"))));
  app.post("/api/account/billing/google/credits", async (c) => {
    const b = await body(c);
    return c.json(await a.googleCredits(need(b.productId, "productId"), need(b.purchaseToken, "purchaseToken")));
  });
  app.get("/api/account/ai/status", async (c) => c.json(await a.aiStatus()));
  app.get("/api/account/ai/history", async (c) => {
    const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
    const before = c.req.query("before") || undefined;
    return c.json(await a.aiHistory({ limit, before }));
  });

  app.get("/api/account/market", async (c) => c.json(await a.paidIndex()));
  app.post("/api/account/market/checkout", async (c) => c.json(await a.checkout(need((await body(c)).listing, "listing"))));
  app.get("/api/account/library", async (c) => c.json(await a.library()));
  app.post("/api/account/library/install", async (c) => {
    const b = await body(c);
    return c.json(await a.install(need(b.listing, "listing"), { dryRun: !!b.dryRun, immediateAccess: b.immediateAccess === true }));
  });

  app.get("/api/account/creator", async (c) => c.json({ creator: await a.creator() }));
  app.post("/api/account/creator", async (c) => {
    const b = await body<Record<string, unknown> & { displayName?: string }>(c);
    return c.json(await a.becomeCreator(need(b.country, "country"), b.displayName));
  });
  app.post("/api/account/creator/onboarding", async (c) => c.json(await a.onboardingLink()));
  app.post("/api/account/creator/dashboard", async (c) => c.json(await a.dashboardLink()));
  app.get("/api/account/creator/sales", async (c) => c.json(await a.sales()));
  app.get("/api/account/listings", async (c) => c.json(await a.listings()));
  app.post("/api/account/listings", async (c) => c.json(await a.createListing(await body(c))));
  app.patch("/api/account/listings/:id", async (c) => c.json(await a.updateListing(c.req.param("id"), await body(c))));
  app.put("/api/account/listings/:id/cover", async (c) => c.json(await a.setCover(c.req.param("id"), await body(c))));
  app.post("/api/account/listings/:id/versions", async (c) => c.json(await a.newVersion(c.req.param("id"), await body(c))));
  app.post("/api/account/listings/:id/submit", async (c) => c.json(await a.submit(c.req.param("id"))));
  app.post("/api/account/listings/:id/hide", async (c) => c.json(await a.hide(c.req.param("id"))));
  app.delete("/api/account/listings/:id/revision", async (c) => c.json(await a.withdrawChanges(c.req.param("id"))));
  app.get("/api/account/covers/:hash", async (c) => {
    const { type, body } = await a.cover(c.req.param("hash"));
    const essence = mimeEssence(type);
    const contentType = COVER_IMAGE_TYPES.has(essence) ? essence : "application/octet-stream";
    return c.body(body, 200, {
      "Content-Type": contentType,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    });
  });

  app.get("/api/account/review", async (c) => c.json(await a.reviewQueue()));
  app.post("/api/account/review/:id/approve", async (c) => c.json(await a.approve(c.req.param("id"), (await body<{ notes?: string }>(c)).notes)));
  app.post("/api/account/review/:id/reject", async (c) => c.json(await a.reject(c.req.param("id"), need((await body(c)).notes, "notes"))));

  // Likes, dislikes, downloads and comments on Market entries (keys: deck/<id>, theme/<id>, type/<id>, paid/<listing>).
  app.get("/api/account/market/stats", async (c) => c.json(await a.marketStats()));
  app.get("/api/account/market/entry-stats", async (c) => c.json(await a.entryStats(need(c.req.query("key"), "key"))));
  app.put("/api/account/market/votes", async (c) => {
    const b = await body(c);
    if (b.value !== 1 && b.value !== -1 && b.value !== 0) throw new AccountError("value is 1 (like), -1 (dislike) or 0 (no vote)", 400, "invalid");
    return c.json(await a.vote(need(b.key, "key"), b.value));
  });
  app.get("/api/account/market/comments", async (c) => c.json(await a.comments(need(c.req.query("key"), "key"), c.req.query("before") || undefined)));
  app.post("/api/account/market/comments", async (c) => {
    const b = await body(c);
    return c.json(await a.postComment(need(b.key, "key"), need(b.body, "body")));
  });
  app.patch("/api/account/market/comments/:id", async (c) => c.json(await a.editComment(c.req.param("id"), need((await body(c)).body, "body"))));
  app.delete("/api/account/market/comments/:id", async (c) => c.json(await a.deleteComment(c.req.param("id"))));
  app.post("/api/account/market/comments/:id/report", async (c) => {
    const reason = (await body(c)).reason;
    return c.json(await a.reportComment(c.req.param("id"), typeof reason === "string" ? reason : undefined));
  });
  app.get("/api/account/market/blocks", async (c) => c.json(await a.blocks()));
  app.post("/api/account/market/blocks/:id", async (c) => c.json(await a.block(c.req.param("id"))));
  app.delete("/api/account/market/blocks/:id", async (c) => c.json(await a.unblock(c.req.param("id"))));
}
