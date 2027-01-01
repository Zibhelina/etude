import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { UpdateStatus } from "../web/src/lib/api/types/app.ts";
import { dialogClasses } from "../web/src/lib/device.ts";
import { resolveUpdateNotice, updateNoticeKey, type UpdateNoticePrefs } from "../web/src/lib/update-notice.ts";

const emptyPrefs: UpdateNoticePrefs = { dismissedKey: null, readKey: null, clearedKey: null, reopenedKey: null };

describe("update notice popup -> inbox lifecycle", () => {
  it("computes stable keys across desktop, git, package, web, and empty mock payloads", () => {
    assert.equal(updateNoticeKey(null, false), null);
    assert.equal(updateNoticeKey({} as UpdateStatus, false), null);
    assert.equal(updateNoticeKey(null, true), "web:ready");
    const now = "2027-01-01T12:00:00Z";
    assert.equal(
      updateNoticeKey({ kind: "desktop", mode: "self", version: "3.12.1", latest: "3.12.2", ready: false, percent: 45, url: "", canRestart: false, checked: now }, false),
      null,
      "self-update stays quiet while still downloading",
    );
    assert.equal(
      updateNoticeKey({ kind: "desktop", mode: "self", version: "3.12.1", latest: "3.12.2", ready: true, percent: 100, url: "", canRestart: false, checked: now }, false),
      "desktop:3.12.2",
    );
    assert.equal(
      updateNoticeKey({ kind: "desktop", mode: "link", version: "3.12.1", latest: "3.12.2", ready: false, percent: null, url: "", canRestart: false, checked: now }, false),
      "desktop:3.12.2",
    );
    assert.equal(
      updateNoticeKey({ kind: "git", branch: "main", ahead: 0, dirty: [], version: "3.12.1", commit: "aaa", upstream: "origin/main", behind: 0, incoming: [], canRestart: true, checked: now }, false),
      null,
    );
    assert.equal(
      updateNoticeKey(
        { kind: "git", branch: "main", ahead: 0, dirty: [], version: "3.12.1", commit: "aaa", upstream: "origin/main", behind: 2, incoming: [{ sha: "bbb1234", subject: "Fix bug", date: now }], canRestart: true, checked: now },
        false,
      ),
      "git:bbb1234",
    );
    assert.equal(
      updateNoticeKey({ kind: "package", version: "3.12.1", latest: "3.12.2", url: "https://example.com", canRestart: false, checked: now }, false),
      "package:3.12.2",
    );
  });

  it("shows a new update as a popup, moves it to unread Inbox on dismiss, and resurfaces for newer releases", () => {
    const key = "desktop:3.12.2";
    assert.deepEqual(resolveUpdateNotice(key, emptyPrefs), { key, popup: true, reopened: false, inInbox: false, unread: false });

    // After dismissing the popup, it moves to the Inbox as unread.
    const dismissed: UpdateNoticePrefs = { ...emptyPrefs, dismissedKey: key };
    assert.deepEqual(resolveUpdateNotice(key, dismissed), { key, popup: false, reopened: false, inInbox: true, unread: true });

    // Marking read keeps it in the Inbox without an unread badge.
    const read: UpdateNoticePrefs = { ...dismissed, readKey: key };
    assert.deepEqual(resolveUpdateNotice(key, read), { key, popup: false, reopened: false, inInbox: true, unread: false });

    // Clicking the Inbox row reopens the popup while preserving Inbox state.
    const reopened: UpdateNoticePrefs = { ...read, reopenedKey: key };
    assert.deepEqual(resolveUpdateNotice(key, reopened), { key, popup: true, reopened: true, inInbox: true, unread: false });

    // Clearing from Inbox hides both popup and Inbox row for this version.
    const cleared: UpdateNoticePrefs = { ...dismissed, clearedKey: key };
    assert.deepEqual(resolveUpdateNotice(key, cleared), { key, popup: false, reopened: false, inInbox: false, unread: false });

    // A newer release shows as a fresh popup even if the previous release was dismissed or cleared.
    assert.deepEqual(resolveUpdateNotice("desktop:3.12.3", cleared), { key: "desktop:3.12.3", popup: true, reopened: false, inInbox: false, unread: false });
  });

  it("keeps compiled sm: dialog utilities on desktop while dropping them on phone", () => {
    assert.equal(dialogClasses("gap-4 sm:max-w-[420px] sm:p-7", false), "gap-4 sm:max-w-[420px] max-w-[420px] sm:p-7 p-7");
    assert.equal(dialogClasses("gap-4 sm:max-w-[420px] sm:p-7", true), "gap-4");
  });
});
