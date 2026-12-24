// Ask Etude runs CLI commands inside this worker. They load the first time a chat needs them.
import { registerCommandAdapter } from "../core/agent-command-adapter.ts";

registerCommandAdapter(async () => (await import("../cli/commands/index.ts")).commandAdapter());
