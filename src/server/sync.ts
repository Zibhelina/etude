import type { Hono } from "hono";
import type { Etude } from "../core/engine.ts";
import { syncFor } from "../core/sync/client.ts";
import { accountFor } from "../core/account.ts";
import { body } from "./http.ts";
export function syncRoutes(app:Hono,e:Etude) {
  const s=syncFor(e);
  app.get("/api/sync/status",c=>c.json(s.status()));
  app.post("/api/sync/setup",async c=>{s.setup(await body(c));return c.json(await s.probe());});
  app.post("/api/sync/signin",async c=>c.json(await s.signin((await body<{ email: string }>(c)).email)));
  app.post("/api/sync/verify",async c=>c.json(await s.verify((await body<{ code: string }>(c)).code)));
  app.post("/api/sync/second-factor",async c=>{const b=await body(c);return c.json(await s.secondStep({code:typeof b.code==="string"?b.code:undefined,recoveryCode:typeof b.recoveryCode==="string"?b.recoveryCode:undefined}));});
  app.post("/api/sync/unlock",async c=>c.json(await s.unlock(await body(c))));
  app.post("/api/sync/protect",async c=>c.json(await s.protect((await body<{ password: string }>(c)).password)));
  app.post("/api/sync/unprotect",async c=>c.json(await s.unprotect()));
  app.post("/api/sync/password",async c=>{const b=await body(c);const str=(v:unknown)=>typeof v==="string"&&v?v:undefined;return c.json(await s.changePassword({current:str(b.current),recovery:str(b.recovery),password:typeof b.password==="string"?b.password:""}));});
  app.post("/api/sync/auto",async c=>{const b=await body(c);await s.auto({pendingOnly:!!b?.pendingOnly});
    // Bought decks refunded or disputed get locked here too (at most every 30 minutes), not only when the Market opens.
    void accountFor(e).reconcilePurchases().catch(()=>{});
    return c.json(s.status());});
  app.post("/api/sync/now",async c=>c.json(await s.now()));
  app.post("/api/sync/off",async c=>c.json(await s.off()));
}
