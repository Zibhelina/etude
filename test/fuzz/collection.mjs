// Seed only the disposable browser core belonging to this profile.
export async function populate(page, origin) {
  await page.goto(origin + "/start");
  await page.waitForFunction(() => window.__etudeCore?.fetch != null);
  const records = await page.evaluate(async () => {
    try { localStorage.setItem("etude.winter.greetingSeen2026", "1"); } catch {}
    async function create(path, body) {
      const response = await window.__etudeCore.fetch("/api/" + path, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(path + ": " + await response.text());
      return response.json();
    }
    const deck = "QA & Notes";
    for (const [i, name] of [deck, deck, deck, deck + "::Revisão", "数学"].entries()) {
      await create("items", {
        id: "qa-card-" + i, deck: name, type: "basic", createOnly: true,
        fields: { front: i + " + 3 = ?", back: String(i + 3) },
      });
    }
    const { id } = await create("notes", {
      title: "QA Study notes",
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Café 日本語 Etude" }] }] },
    });
    const board = await create("notes", { title: "QA Board", kind: "kanban", template: "basic", parentId: id });
    const database = await create("notes", { title: "QA Table", kind: "database" });
    return { deck, note: id, board: board.id, database: database.id };
  });
  const query = "?deck=" + encodeURIComponent(records.deck);
  return {
    note: "notes?id=" + encodeURIComponent(records.note),
    board: "notes?id=" + encodeURIComponent(records.board),
    database: "notes?id=" + encodeURIComponent(records.database),
    deck: "deck?name=" + encodeURIComponent(records.deck),
    home: "home" + query, study: "study" + query, embed: "embed" + query, watch: "watch" + query,
    type: "types/basic", browse: "browse", library: "?library=1",
  };
}
