// Long questions step down from the big serif so they stay readable.
{
  const q = etude.root.firstElementChild;
  const n = q?.textContent.length ?? 0;
  if (q && (n > 260 || q.querySelector("pre, ul, ol, table, .katex-display, h1, h2, h3"))) q.classList.add("q-long");
  else if (q && n > 110) q.classList.add("q-mid");
}
const box = etude.$(".parts");
const multi = etude.view.parts.length > 1;
box.classList.toggle("multi", multi);
const singlePlaceholder = etude.escape(etude.t("card.numeric.placeholder", "Your answer"));
box.innerHTML = etude.view.parts.map((p, i) => `
  <label class="part">
    ${p.label ? `<span class="part-label prose">${etude.mdInline(p.label)}</span>` : multi ? `<span class="part-label" data-i18n="card.numeric.part" data-i18n-fallback="Part {n}" data-i18n-params="${etude.escape(JSON.stringify({ n: i + 1 }))}">${etude.escape(etude.t("card.numeric.part", "Part {n}", { n: i + 1 }))}</span>` : ""}
    <span class="e-row part-input only-answer">
      <input class="e-input mono" data-part="${i}" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="${multi ? "" : singlePlaceholder}"${multi ? "" : ' data-i18n-placeholder="card.numeric.placeholder"'} ${i === 0 ? "data-autofocus" : ""}>
      ${p.unit ? `<span class="e-unit">${etude.escape(p.unit)}</span>` : ""}
    </span>
    <span class="part-res only-result"><span class="ex-yours"></span><span class="ex-big expected"></span></span>
  </label>`).join("");
const inputs = etude.$$("input[data-part]");
if (Array.isArray(etude.answer)) inputs.forEach((el, i) => (el.value = etude.answer[i] ?? ""));
etude.getAnswer(() => inputs.map((el) => el.value));
inputs.forEach((el, i) => el.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (i < inputs.length - 1) inputs[i + 1].focus();
  else etude.submit();
}));
etude.onResult(({ grade, key }) => {
  const marks = grade?.details?.parts ?? [];
  inputs.forEach((el, i) => {
    el.disabled = true;
    const ok = !!marks[i]?.correct;
    el.classList.add(ok ? "is-correct" : "is-wrong");
    const part = el.closest(".part");
    const k = key?.parts?.[i] ?? {};
    const unit = k.unit ? ` ${etude.escape(k.unit)}` : "";
    const given = String(el.value ?? "").trim();
    // What you wrote, struck through when it's wrong; then the expected value, big.
    part.querySelector(".ex-yours").innerHTML = given
      ? `<span data-i18n-slots="card.numeric.youWrote" data-i18n-fallback="You wrote {answer}">${etude.escape(etude.t("card.numeric.youWrote", "You wrote {answer}", { answer: "\u0000" })).replace("\u0000", () => `<b data-i18n-slot="answer" class="${ok ? "ok" : "no"}">${etude.escape(given)}${/[a-zµμ%]/i.test(given) ? "" : unit}</b>`)}</span>`
      : document.body.dataset.preview
        ? ""
        : `<span data-i18n="card.numeric.leftBlank">${etude.escape(etude.t("card.numeric.leftBlank", "You left it blank"))}</span>`;
    part.querySelector(".ex-big").innerHTML = k.answer == null ? "" : `${etude.escape(std_fmt(k.answer, k.tolerance))}${unit ? `<small>${unit}</small>` : ""}`;
  });
});
function std_fmt(x, tolerance = 0.01) {
  if (typeof x !== "number") return String(x);
  const rounded = x !== 0 && (Math.abs(x) >= 1e6 || Math.abs(x) < 1e-3)
    ? x.toExponential(4).replace(/\.?0+e/, "e")
    : String(Number(x.toPrecision(6)));
  return Math.abs(Number(rounded) - x) <= Math.abs(x) * tolerance ? rounded : String(x);
}
