import { test } from "node:test";
import assert from "node:assert/strict";
import { androidBackAction, routeOf } from "../src/browser/native-shell.ts";

test("Native links keep destinations, query parameters and settings sections", () => {
  for (const prefix of ["etude://", "https://etude.study/app/"]) {
    for (const route of ["archive", "ask", "agents", "etudex", "settings#appearance", "settings?deck=A%20B#study", "study?deck=A%20B", "types/basic"]) {
      assert.equal(routeOf(prefix + route), "/" + route);
    }
    assert.equal(routeOf(prefix + "missing"), "/");
  }
  assert.equal(routeOf("https://etude.study/app"), "/");
  assert.equal(routeOf("https://etude.study/help"), null);
  assert.equal(routeOf("invalid"), null);
});

test("Android Back leaves the archive before leaving the app", () => {
  const archive = { pathname: "/", search: "?library=1&archive=1" };
  assert.equal(androidBackAction(archive, true, 3), "back");
  assert.equal(androidBackAction(archive, false, 1), "home");
  assert.equal(androidBackAction(archive, true, 1), "home");
  for (const search of ["", "?library=1", "?library=1&archive=0"]) {
    assert.equal(androidBackAction({ pathname: "/", search }, true, 3), "exit");
  }
  assert.equal(androidBackAction({ pathname: "/more", search: "" }, true, 2), "back");
});
