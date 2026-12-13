// Long questions step down from the big serif so they stay readable.
{
  const q = etude.root.firstElementChild;
  const n = q?.textContent.length ?? 0;
  if (q && (n > 260 || q.querySelector("pre, ul, ol, table, .katex-display, h1, h2, h3"))) q.classList.add("q-long");
  else if (q && n > 110) q.classList.add("q-mid");
}
const input = etude.$("#answer");
if (etude.answer != null) input.value = etude.answer;
if (!input.placeholder) {
  input.placeholder = etude.t("card.typed.placeholder", "Type your answer");
  input.setAttribute("data-i18n-placeholder", "card.typed.placeholder");
}
etude.getAnswer(() => input.value);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); etude.submit(); }
});
let refreshAccepted = () => {};
etude.onLocale(() => refreshAccepted());

etude.onResult(({ grade, key, answer }) => {
  input.disabled = true;
  const ok = (grade?.score ?? 0) >= 1;
  input.classList.add(ok ? "is-correct" : "is-wrong");
  const given = String(answer ?? input.value ?? "").trim();
  const answers = (key?.answers ?? []).map(String);
  // What you wrote, struck through when it's wrong; then the answer, big.
  const yours = etude.$(".ex-yours");
  if (yours) {
    yours.innerHTML = given
      ? `<span data-i18n-slots="card.typed.youWrote" data-i18n-fallback="You wrote {answer}">${etude.escape(etude.t("card.typed.youWrote", "You wrote {answer}", { answer: "\u0000" })).replace("\u0000", () => `<b data-i18n-slot="answer" class="${ok ? "ok" : "no"}">${etude.escape(given)}</b>`)}</span>`
      : document.body.dataset.preview
        ? ""
        : `<span data-i18n="card.typed.leftBlank">${etude.escape(etude.t("card.typed.leftBlank", "You left it blank"))}</span>`;
  }
  const big = etude.$(".ex-big");
  if (big) big.textContent = answers[0] ?? "";
  const also = etude.$(".ex-also");
  if (also && answers.length > 1) {
    const items = answers.slice(1).map((a) => `<span>${etude.escape(a)}</span>`);
    refreshAccepted = () => {
      const list = etude.locale === "en" || etude.locale === "en-XA"
        ? items.join(", ")
        : new Intl.ListFormat(etude.locale, { type: "unit" }).formatToParts(items.map((_, i) => String(i)))
          .map((part) => part.type === "element" ? items[Number(part.value)] : etude.escape(part.value)).join("");
      also.innerHTML = `<span data-i18n-slots="card.typed.alsoAccepted" data-i18n-fallback="Also accepted: {answers}">${etude.escape(etude.t("card.typed.alsoAccepted", "Also accepted: {answers}", { answers: "\u0000" })).replace("\u0000", () => `<span data-i18n-slot="answers">${list}</span>`)}</span>`;
    };
    refreshAccepted();
  }
});
