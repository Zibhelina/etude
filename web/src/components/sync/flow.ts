export const DEFAULT_SERVER = "https://sync.etude.study";

export interface SyncStatus {
  configured: boolean;
  bound: boolean;
  kind: "folder" | "cloud" | null;
  server?: string;
  folder?: string;
  signedIn: boolean;
  /** Signed in through the Etude account rather than Sync's own code. */
  account?: boolean;
  email?: string;
  unlocked: boolean;
  hasKeys: boolean;
  /** "password": end-to-end, opened with the Sync password. "server": the server keeps the vault key, so devices open it after signing in. */
  mode: "password" | "server" | null;
  /** The server can keep vault keys, so Sync can start without a password. */
  passwordOptional: boolean;
  lastSync: string | null;
  error: string | null;
  pending: number;
  /** The collection's sync: decks, items, cards, history and card type assets. */
  busy: boolean;
  /** While the collection syncs. */
  progress: SyncProgress | null;
  /** Events from other devices since the app started. */
  received?: number;
  /** Media files, which follow the collection in the background. `received` counts the files written from other devices. */
  media?: { active: boolean; progress: SyncProgress | null; error: string | null; received: number };
}

/** snapshot, download, types and upload count bytes; check counts media files. The total is null when it isn't known ahead. */
export interface SyncProgress {
  step: "snapshot" | "download" | "types" | "check" | "upload" | "apply";
  done: number;
  total: number | null;
  /** Bytes per second. */
  rate: number;
}

type Stage = "setup" | "signin" | "code" | "unlock" | "recovery" | "ready";
export type Flow = "email" | "loading" | "plan" | "password" | "recovery" | "ready";

interface SignInState {
  choosing: boolean;
  hasRecoveryKey: boolean;
  reauth: boolean;
  codeSent: boolean;
}

export function syncStage(status: SyncStatus | null, { choosing, hasRecoveryKey, reauth, codeSent }: SignInState): Stage {
  if (!status || choosing) return "setup";
  if (hasRecoveryKey) return "recovery";
  if (status.kind === "cloud" && (!status.signedIn || reauth)) return codeSent ? "code" : "signin";
  return status.unlocked ? "ready" : "unlock";
}

export function syncFlow(stage: Stage, { waitingForAccount, needsPlan }: { waitingForAccount: boolean; needsPlan: boolean }): Flow {
  if (stage === "ready" || stage === "recovery") return stage;
  if (stage !== "unlock") return "email";
  if (waitingForAccount) return "loading";
  return needsPlan ? "plan" : "password";
}
