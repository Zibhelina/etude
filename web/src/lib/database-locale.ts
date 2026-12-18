import type { MessageCatalog } from "../../../src/i18n/index.ts";
import { registerEnCatalog } from "@/lib/i18n";

// Populated at Vite build time by `enDatabaseLocaleSplit` with the lazy `notes.database.*` slice.
const dbEnCatalog: MessageCatalog = {};
registerEnCatalog(dbEnCatalog);
