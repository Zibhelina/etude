import { NOTIFICATION_KINDS } from "../../core/notifications.ts";
import { CliError, command, group } from "../registry.ts";

group({ name: "notify", summary: "Send and manage local inbox notifications", defaultVerb: "list" });

command({
  name: "notify send",
  summary: "Send a notification to windows connected to this collection.",
  description: "Targets open in order of preference: chat, note, internal route. The local inbox keeps up to 200 items, evicting dismissed and read items first. Sync does not carry notifications.",
  flags: [
    { name: "title", type: "string", description: "Required title, up to 160 characters." },
    { name: "body", type: "string", description: "Message, up to 600 characters." },
    { name: "chat", type: "string", description: "Conversation ID to open." },
    { name: "note", type: "string", description: "Note ID to open." },
    { name: "route", type: "string", description: "Internal app path." },
    { name: "kind", type: "string", description: "Notification kind.", values: [...NOTIFICATION_KINDS], default: "info" },
    { name: "silent", type: "boolean", description: "Suppress the notification sound." },
  ],
  examples: ['etude notify send --title "Review ready" --kind done --route /study'],
  writes: true, dryRun: true, output: "{ notification, unread }",
  run({ e, flags, agent, mcp }) {
    const { title, body, chat: chatId, note: noteId, route, kind, silent } = flags;
    const notification = e.sendNotification({ title: title!, body: body!, chatId, noteId, route, kind, silent }, agent ? "agent" : mcp ? "mcp" : "cli");
    return { notification, unread: e.unreadNotificationCount() };
  },
});

command({
  name: "notify list",
  summary: "List recent notifications, newest first, and the total unread count.",
  flags: [
    { name: "unread", type: "boolean", description: "Show only unread notifications." },
    { name: "limit", type: "number", description: "Number of results, 1 to 200.", default: 50 },
  ],
  examples: ["etude notify list --unread --limit 10"],
  output: "{ notifications, unread }",
  run: ({ e, flags }) => ({ notifications: e.listNotifications({ unread: flags.unread, limit: flags.limit }), unread: e.unreadNotificationCount() }),
});

const mutation = { writes: true, dryRun: true, output: "{ ok: true, unread }" };
command({
  ...mutation, name: "notify read", summary: "Mark a notification or the whole inbox as read.",
  args: [{ name: "id", description: "Notification ID, unless using --all." }],
  flags: [{ name: "all", type: "boolean", description: "Mark all as read." }],
  examples: ["etude notify read --all"],
  run({ e, args, flags }) {
    if (!!args.id === !!flags.all) throw new CliError("Provide an id or --all");
    return flags.all ? e.markAllNotificationsRead() : e.markNotificationRead(args.id!);
  },
});

command({
  ...mutation, name: "notify dismiss", summary: "Dismiss a notification.",
  args: [{ name: "id", description: "Notification ID.", required: true }],
  examples: ["etude notify dismiss <id>"],
  run: ({ e, args }) => e.dismissNotification(args.id),
});

command({
  ...mutation, name: "notify clear", summary: "Dismiss all notifications.",
  examples: ["etude notify clear"],
  run: ({ e }) => e.clearNotifications(),
});
