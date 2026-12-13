import { crc32, deflateSync } from "node:zlib";
import { strToU8, zipSync } from "fflate";
import { serializeCsv } from "../src/core/database-csv.ts";

// A real, decodable PNG so browser tests also exercise image loading and sizing.
function landscape() {
  const width = 900, height = 260;
  const rgb = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = Math.min(1, y / 180);
      const color = y > 211 + 20 * Math.sin(x / 74) - 17 * Math.cos(x / 150) ? [31, 47, 70]
        : y > 185 + 22 * Math.sin(x / 55) - 23 * Math.sin(x / 120) ? [53, 77, 100]
        : y > 153 + 16 * Math.cos(x / 45) - 17 * Math.sin(x / 100) ? [108, 119, 148]
        : y > 132 + 30 * Math.sin(x / 88) - 8 * Math.cos(x / 25) ? [176, 144, 158]
        : (x - 665) ** 2 + (y - 102) ** 2 < 46 ** 2 ? [255, 243, 188]
        : [119 + 136 * t, 117 + 84 * t, 166 - 18 * t];
      rgb.set(color, y * (1 + width * 3) + 1 + 3 * x);
    }
  }
  function word(n: number) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(n);
    return b;
  }
  function chunk(name: string, data: Buffer) {
    const bytes = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([word(data.length), bytes, word(crc32(bytes))]);
  }
  const header = Buffer.concat([word(width), word(height), Buffer.from([8, 2, 0, 0, 0])]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(rgb)), chunk("IEND", Buffer.alloc(0))]);
}

export const cover = landscape();
const id = (n: number) => n.toString(16).padStart(32, "a");
const projects = "Projects " + id(1);
const tasks = "Tasks " + id(2);
const overview = "Overview " + id(3);
const notes = "Field notes " + id(4);
const projectRows = [
  ["Dusk atlas", "In progress", "75%", "December 12, 2026", "No"],
  ["Tide calendar", "Not started", "0%", "Dec 15, 2026", "No"],
  ["Summit guide", "Complete", "100%", "2026-12-02", "Yes"],
  ["Harbor prints", "In progress", "50%", "2026/12/18", "No"],
  ["Wind maps", "To-do", "0%", "December 20, 2026 3:30 PM", "No"],
  ["Lunar index", "Done", "100%", "December 1, 2026 → December 4, 2026", "Yes"],
];
const taskNames = [
  "Proof the cover", "Map spring tides", "Trace the ridge", "Select a paper", "Label wind roses", "Check moon phases",
  "Compare the twilight palette with the last print from the studio",
];
const projectPage = (i: number) => projectRows[i][0] + " " + id(16 + i);
const taskPage = (i: number) => taskNames[i].slice(0, 50).trim() + " " + id(32 + i);
const taskLink = (i: number) => `${taskNames[i]} (https://www.notion.so/studio/task-${id(32 + i)})`;

export function notionFixture(): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const asset = `${projectPage(0)}/Cover proof.png`;
  const rows = projectRows.map(([name, status, progress, due, done], i) => [
    name, status, i === 0 ? [taskLink(0), taskLink(6)].join(", ") : taskLink(i), progress, due, done,
    i === 0 ? encodeURI(projects + "/" + asset) : "",
  ]);
  const header = ["Name", "Status", "Tasks", "Progress", "Due", "Printed", "Files"];
  files[projects + ".csv"] = strToU8(serializeCsv([header, rows[1]]));
  files[projects + "_all.csv"] = strToU8("\uFEFF" + serializeCsv([header, ...rows]));
  files[projects + "/" + asset] = cover;
  files[projects + "/" + projectPage(0) + ".md"] = strToU8(`# Dusk atlas

Status: In progress
Progress: 75%
Due: December 12, 2026
Printed: No

<aside>
🌄 Keep the last light on the ridge. **Proof on uncoated stock.**
</aside>

![Ridges at dusk](${encodeURI(asset)})

<details><summary>Print settings</summary>

Use two inks and a 3 mm bleed.

- [x] Match the violet sky
- [ ] Check the shadows

</details>

See [field notes](../${encodeURI(notes)}.md).
`);
  files[`${projects}/${projectPage(0)}/Color study ${id(5)}.md`] = strToU8("# Color study\n\nMix indigo and warm ochre.");
  const taskRows = taskNames.map((name, i) => {
    const j = i % projectRows.length;
    const project = `${projectRows[j][0]} (${encodeURI(projects + "/" + projectPage(j) + ".md")})`;
    files[`${tasks}/${taskPage(i)}.md`] = strToU8(`# ${name}\n\nProject: ${project}\n\n${i === 6 ? "Check the violet separations." : "Review the latest proof."}`);
    if (j !== 0) files[`${projects}/${projectPage(j)}.md`] = strToU8(`# ${projectRows[j][0]}\n\nStatus: ${projectRows[j][1]}\n\nSee the notes from the workshop.`);
    return [name, project, i % 2 ? "☑" : "☐", i % 2 ? "High" : "Low", i % 2 ? "Design, Paper" : "Design, Ink"];
  });
  files[tasks + ".csv"] = strToU8(serializeCsv([["Name", "Project", "Done", "Priority", "Tags"], ...taskRows]));
  files[overview + ".md"] = strToU8(`# Overview

Our winter print series. Read the [field notes](${encodeURI(notes)}.md) before the next proof.

[Projects](${encodeURI(projects)}.csv)
`);
  files[notes + ".md"] = strToU8(`# Field notes\n\nReturn to [the collection](https://www.notion.so/Overview-${id(3)}?pvs=4).`);
  files[`Reference ${id(6)}/Paper sizes.pdf`] = strToU8("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  files["__MACOSX/Hidden.md"] = strToU8("Ignored");
  files[".DS_Store"] = strToU8("Ignored");
  const part = zipSync({ "ExportBlock-2950f981-03cd-4c16-ac96-630780fea09f-Part-1.zip": zipSync(files) });
  return zipSync({ "Export-7924cf52-a241-4057-9051-aa097952462f.zip": part });
}
