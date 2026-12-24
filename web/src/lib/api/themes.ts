import type { ThemeData } from "./types/app";
import { call, read, invalidateApiCache } from "./client";

export const themesApi = {
  themes: () => read("themes", 2000, "/api/themes"),
  saveTheme: (t: ThemeData) =>
    call<{ theme: ThemeData; removed: string[]; created: boolean }>("PUT", `/api/themes/${encodeURIComponent(t.id)}`, t).then((r) => {
      invalidateApiCache("themes", "settings");
      return r;
    }),
  deleteTheme: (id: string) =>
    call<{ deleted: string; selected: string }>("DELETE", `/api/themes/${encodeURIComponent(id)}`).then((r) => {
      invalidateApiCache("themes", "settings");
      return r;
    }),
  selectTheme: (id: string) =>
    call<ThemeData>("PUT", "/api/theme", { id }).then((r) => {
      invalidateApiCache("themes", "settings");
      return r;
    }),
};
