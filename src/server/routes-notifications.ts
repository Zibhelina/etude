import type { Hono } from "hono";
import type { NotificationCapabilities } from "../core/engine-contracts.ts";
import { EtudeError } from "../core/errors.ts";
import type { NotificationInput } from "../core/notifications.ts";
import { body, positiveId } from "./http.ts";

export function notificationRoutes(app: Hono, etude: NotificationCapabilities) {
  app.get("/api/notifications", (c) => {
    c.header("Cache-Control", "no-store");
    const { unread, limit } = c.req.query();
    if (unread !== undefined && unread !== "0" && unread !== "1") throw new EtudeError("unread must be 0 or 1");
    const notifications = etude.listNotifications({ unread: unread === "1", limit: limit === undefined ? undefined : positiveId(limit, "limit") });
    return c.json({ notifications, unread: etude.unreadNotificationCount() });
  });
  app.post("/api/notifications", async (c) => {
    const notification = etude.sendNotification(await body<NotificationInput>(c));
    return c.json({ notification, unread: etude.unreadNotificationCount() }, 201);
  });
  app.post("/api/notifications/read-all", (c) => c.json(etude.markAllNotificationsRead()));
  app.post("/api/notifications/clear", (c) => c.json(etude.clearNotifications()));
  app.post("/api/notifications/:id/read", (c) => c.json(etude.markNotificationRead(c.req.param("id"))));
  app.delete("/api/notifications/:id", (c) => c.json(etude.dismissNotification(c.req.param("id"))));
}
