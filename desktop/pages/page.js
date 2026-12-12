// The two pages the app shows without the engine: starting, and what went wrong. They take the
// last theme's background from ?bg, so the window doesn't flash a different color.
const q = new URLSearchParams(location.search);
const bg = /^#[0-9a-f]{6}$/i.test(q.get("bg") ?? "") ? q.get("bg") : "#070707";
const lang = q.get("lang");
if (lang && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) document.documentElement.lang = lang;
const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
document.documentElement.style.background = bg;
if (0.2126 * r + 0.7152 * g + 0.0722 * b > 140) document.documentElement.classList.add("light");

addEventListener("DOMContentLoaded", () => {
  for (const id of ["starting", "title", "detail", "retry", "logs"]) {
    const el = document.getElementById(id);
    if (el && q.get(id)) el.textContent = q.get(id);
  }
  if (document.body.classList.contains("is-starting") && window.EtudeLogoFold?.createEtudeLogoFold) {
    const mark = document.querySelector(".mark");
    if (mark) {
      mark.textContent = "";
      window.EtudeLogoFold.createEtudeLogoFold(mark, {
        mode: "loop",
        size: 112,
        speed: 1.05,
        theme: document.documentElement.classList.contains("light") ? "light" : "dark",
        autoplay: true,
        respectReducedMotion: true,
      });
    }
  }
  document.getElementById("retry")?.addEventListener("click", () => window.etudeDesktop?.retry());
  document.getElementById("logs")?.addEventListener("click", () => window.etudeDesktop?.showLogs());
});
