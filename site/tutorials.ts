import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

// Publish a lesson by adding tutorials/<id>.<lang>.md and/or src/assets/tutorials/<id>.mp4.
// Localized .poster.<lang>.webp covers and .en.vtt captions live next to the movie.
const lessons = [
  ["first-card", "Your first flashcard", "Seu primeiro flashcard"],
  ["ai-cards", "Create flashcards with AI", "Criar flashcards com IA"],
  ["notes", "Add flashcards to notes", "Inserir flashcards nas notas"],
  ["transcription", "Transcribe a lecture", "Transcrever uma aula"],
  ["calendar", "Plan your week in Calendar", "Planejar a semana no calendário"],
  ["databases", "Build a database", "Criar um banco de dados"],
  ["market", "Explore the Market", "Explorar o Market"],
  ["share", "Share a deck", "Compartilhar um baralho"],
  ["download", "Download a deck", "Baixar um baralho"],
];

export function tutorials(site: string, lang: string) {
  const pt = lang === "pt-BR";
  const title = pt ? "Tutoriais" : "Tutorials";
  const description = pt ? "Aprenda a usar o Etude passo a passo, começando pelo seu primeiro flashcard." : "Learn how to use Etude step by step, starting with your first flashcard.";
  const links: string[] = [], upcoming: string[] = [], articles: string[] = [];
  for (const [id, en, br] of lessons) {
    const name = pt ? br : en;
    const guide = join(site, "tutorials", `${id}.${lang}.md`);
    const base = `assets/tutorials/${id}`;
    const has = (suffix: string) => existsSync(join(site, "src", base + suffix));
    const text = existsSync(guide) ? marked.parse(readFileSync(guide, "utf8"), { async: false }) : "";
    if (!text && !has(".mp4")) {
      upcoming.push(`<li>${name}</li>`);
      continue;
    }
    const captions = has(".en.vtt") ? `<track kind="captions" srclang="en" label="English" src="${base}.en.vtt">` : "";
    const cover = pt ? ".poster.pt-BR.webp" : ".poster.en.webp";
    const poster = has(cover) ? ` poster="${base}${cover}"` : "";
    const video = has(".mp4") ? `<video controls playsinline preload="none" aria-label="${name}" src="${base}.mp4"${poster}>${captions}</video>` : "";
    links.push(`<li><a href="#${id}">${name}</a></li>`);
    articles.push(`<article id="${id}"><h2>${name}</h2>${video}${text}</article>`);
  }
  const body = `<div class="wrap lessons">
    <h1>${title}</h1>
    <div class="lesson-layout">
      <nav aria-label="${title}"><ul>${links.join("")}</ul>
        ${upcoming.length ? `<h2>${pt ? "Em breve" : "Coming soon"}</h2><ul>${upcoming.join("")}</ul>` : ""}
      </nav>
      <div class="lesson-content">${articles.join("\n")}</div>
    </div>
  </div>`;
  return { title, description, body };
}
