import { command, group, CliError } from "../registry.ts";
import { FEEDBACK_KINDS, buildFeedback, sendFeedback, type FeedbackKind } from "../../core/feedback.ts";

group({ name: "feedback", summary: "Feedback: tell the Etude team about a wrong or mistranslated card in a Market deck, an app bug, or an idea" });

command({
  name: "feedback send",
  summary: "Send a report to the Etude team (sync.etude.study). With --card, a card from a Market deck sends its deck, version and fields; cards from your own decks send nothing of theirs.",
  description: "Nothing is sent with --dry-run: it prints the report as it would go. The reply address is optional and used only to answer this report.",
  args: [{ name: "message", description: "What is wrong or what you'd like (3 to 2000 characters). `-` reads it from stdin.", variadic: true, required: true }],
  flags: [
    { name: "kind", type: "string", description: "content: wrong card content; translation: a wrong translation; bug: something in the app; idea: a suggestion.", values: [...FEEDBACK_KINDS], default: "bug" },
    { name: "card", type: "number", description: "The card the report is about (from a Market deck).", placeholder: "ID" },
    { name: "side", type: "string", description: "Which side of the card was showing.", values: ["front", "back"] },
    { name: "contact", type: "string", description: "An email address to answer you at.", placeholder: "EMAIL" },
  ],
  writes: true,
  dryRun: "self",
  examples: ['etude feedback send --kind translation --card 812 "谢谢 means thank you, not thanks a lot"', 'etude feedback send --kind bug "Study freezes after an undo on iPad" --contact ana@example.com', "etude feedback send --dry-run --kind content --card 812 'The audio says a different word'"],
  output: "{ id, sent: { kind, message, contact?, version, platform, os, locale?, screen?, card?: { deckId, deckVersion, deck, item, type, side?, fields } } } (with --dry-run: { dryRun: true, sent })",
  async run(ctx) {
    let message = ctx.args.message.join(" ");
    if (message === "-") message = ctx.stdin();
    const input = { kind: ctx.flags.kind as FeedbackKind, message, contact: ctx.flags.contact, cardId: ctx.flags.card, side: ctx.flags.side as "front" | "back" | undefined, screen: "cli" };
    if (input.cardId != null && (!Number.isInteger(input.cardId) || input.cardId <= 0)) throw new CliError("--card takes a card id", "usage");
    if (ctx.dry) return { dryRun: true, sent: buildFeedback(ctx.e, input) };
    return sendFeedback(ctx.e, input);
  },
});
