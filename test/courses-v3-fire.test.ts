import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { coursesFor, type CourseV3Manifest } from "../src/core/courses.ts";
import { areExpressionsEquivalent } from "../src/shared/math-expr.ts";
import {
  autoChunkLessonToBeats,
  deriveCourseSkillGraph,
  flattenLessonBlocks,
  splitMarkdownIntoChunks,
} from "../web/src/pages/course/v3/auto-chunk.ts";
import { parseCourseState } from "../web/src/pages/course/v3/course-state.ts";
import {
  gradeDiagnosticInput,
  normalizeDiagnosticQuestion,
} from "../web/src/pages/course/v3/diagnostic-logic.ts";
import {
  DEFAULT_FIRE_WEIGHT,
  FIRE_DEPTH2_DECAY,
  FIRE_IMPLICIT_CREDIT_CAP,
  applyFireKnockdown,
  applyFireMasteryCredit,
  computeSkillStates,
  getPrerequisiteClosure,
  getPrioritizedFsrsDueSkills,
  recommendNextBestStep,
} from "../web/src/pages/course/v3/fire-engine.ts";
import type {
  CourseDiagnosticItem,
  CourseLessonLike,
  CourseManifestLike,
  CourseSkillNode,
  CourseV3ProgressState,
  RecommendableCourse,
} from "../web/src/pages/course/v3/v3-types.ts";

function makeWords(count: number, prefix = "word"): string {
  return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`).join(" ");
}

function emptyProgress(overrides: Partial<CourseV3ProgressState> = {}): CourseV3ProgressState {
  return {
    completedLessons: {},
    exercises: {},
    games: {},
    currentLessonId: null,
    ...overrides,
  };
}

// ------------------------------------------------------------------ 1. auto-chunk.ts

describe("courses-v3 auto-chunk adapter", () => {
  it("preserves natively authored course/3 beats without re-chunking", () => {
    const lesson: CourseLessonLike = {
      id: "l3-1",
      title: "Tangent Slope",
      beats: [
        {
          id: "b1-hook",
          kind: "hook",
          title: "Speedometer paradox",
          blocks: [{ type: "markdown", body: "Short hook prompt." }],
          reveal: [{ type: "markdown", body: "Punchline reveal." }],
          gate: "attempt",
        },
        {
          id: "b2-drill",
          kind: "drill",
          title: "Slope drill",
          skillIds: ["calc.slope"],
          blocks: [{ type: "drill", id: "d1", templates: [] }],
          gate: "master",
        },
      ],
    };

    const beats = autoChunkLessonToBeats(lesson);
    assert.equal(beats.length, 2);
    assert.equal(beats[0].id, "b1-hook");
    assert.equal(beats[0].reveal?.length, 1);
    assert.equal(beats[1].id, "b2-drill");
    assert.equal(beats[1].gate, "master");
    assert.notEqual(beats, lesson.beats);
  });

  it("splits long course/2 markdown at headings and 180-240w paragraph boundaries while keeping fences intact", () => {
    const p1 = makeWords(130, "alpha");
    const p2 = makeWords(130, "beta");
    const codeFence = "```ts\nconst x = 1;\n\nconst y = 2;\n```";
    const displayMath = "$$\nf'(x) = \\lim_{h \\to 0} \\frac{f(x+h) - f(x)}{h}\n$$";
    const md = [
      "## First Idea",
      p1,
      p2,
      "### Code and Math",
      codeFence,
      displayMath,
      makeWords(80, "gamma"),
    ].join("\n\n");

    const chunks = splitMarkdownIntoChunks(md);
    assert.ok(chunks.length >= 3, `expected >= 3 chunks, got ${chunks.length}`);
    assert.equal(chunks[0].heading, "First Idea");
    assert.ok(chunks.some((c) => c.heading === "Code and Math"));
    const codeChunk = chunks.find((c) => c.text.includes("const x = 1;"));
    assert.ok(codeChunk?.text.includes("const y = 2;"), "must not split inside fenced code block");
    const mathChunk = chunks.find((c) => c.text.includes("f'(x)"));
    assert.ok(mathChunk?.text.includes("$$"), "must preserve display math block intact");
  });

  it("gives every interactive, media, assessment, and deck block its own focused beat", () => {
    const lesson: CourseLessonLike = {
      id: "l-mixed",
      title: "Mixed Lesson",
      skillIds: ["s1"],
      blocks: [
        { type: "figure", id: "f1", src: "media/fig1.png", caption: "Opening figure" },
        { type: "markdown", id: "m1", body: "Opening hook prose.", content: "Opening hook prose." },
        { type: "video", id: "v1", title: "Video Clip", src: "media/v1.mp4" },
        { type: "widget", id: "w1", title: "Slope Explorer", widget: "derivative-tangent" },
        {
          type: "interactive-challenge",
          id: "ic1",
          widget: "limit-zoom",
          prompt: "Lock delta",
          config: {},
          goal: { mode: "epsilon-delta", label: "Stay inside band" },
        },
        { type: "exercise", id: "ex1", prompt: "What is 2+2?", answer: 4 },
        { type: "drill", id: "dr1", title: "Power Rule Drill", templates: [] },
        { type: "worked-example", id: "we1", title: "Worked Example", statement: "Compute", steps: [] },
        { type: "proof-builder", id: "pb1", title: "Proof", theorem: "Theorem", mode: "order", steps: [] },
        { type: "game", id: "g1", title: "Slope Slicer", game: "slope-slicer" },
        { type: "mnemonic", id: "mn1", cardType: "basic", prompt: "Def?", answer: "Limit" },
        { type: "deck", id: "dk1", title: "Unit 1 Deck", deckId: "u1-deck" },
      ],
    };

    const beats = autoChunkLessonToBeats(lesson);
    // Opening figure pairs with opening markdown (beat 0), then 10 dedicated beats = 11 total.
    assert.equal(beats.length, 11);
    assert.equal(beats[0].kind, "hook");
    assert.deepEqual(
      beats[0].blocks.map((b) => b.type),
      ["figure", "markdown"],
    );
    assert.equal("content" in beats[0].blocks[1], false, "derived prose chunk strips duplicated content");

    const dedicatedTypes = beats.slice(1).map((b) => b.blocks[0].type);
    assert.deepEqual(dedicatedTypes, [
      "video",
      "widget",
      "interactive-challenge",
      "exercise",
      "drill",
      "worked-example",
      "proof-builder",
      "game",
      "mnemonic",
      "deck",
    ]);
    assert.equal(beats[3].kind, "challenge");
    assert.equal(beats[3].gate, "master");
    assert.equal(beats[9].kind, "mnemonic");
    assert.equal(beats[10].kind, "synthesis");
  });

  it("derives explicit manifest.skills when present and synthesizes a unit/lesson chain for course/2", () => {
    const v3Manifest: CourseManifestLike = {
      etude: "course/3",
      id: "c-v3",
      name: "Calc v3",
      skills: [
        { id: "s1", title: "Limits", unitId: "u1", lessonId: "l1" },
        { id: "s2", title: "Derivatives", unitId: "u2", lessonId: "l2", prerequisites: ["s1"] },
      ],
    };
    const explicit = deriveCourseSkillGraph(v3Manifest);
    assert.equal(explicit.length, 2);
    assert.deepEqual(explicit[0].prerequisites, []);
    assert.deepEqual(explicit[1].prerequisites, ["s1"]);

    const v2Manifest: CourseManifestLike = {
      etude: "course/2",
      id: "c-v2",
      name: "Legacy Course",
      units: [
        {
          id: "u1",
          number: 1,
          title: "Foundations",
          lessons: [
            { id: "l1-1", title: "Real Line", blocks: [] },
            { id: "l1-2", title: "Functions", blocks: [] },
          ],
        },
        {
          id: "u2",
          number: 2,
          title: "Limits",
          lessons: [{ id: "l2-1", title: "Limits", blocks: [] }],
        },
      ],
    };

    const synthesized = deriveCourseSkillGraph(v2Manifest);
    assert.equal(synthesized.length, 3);
    assert.deepEqual(synthesized[0].prerequisites, []);
    assert.deepEqual(synthesized[1].prerequisites, ["l1-1"]);
    assert.deepEqual(synthesized[2].prerequisites, ["l1-2"]);
    assert.equal(synthesized[2].unitId, "u2");
  });

  it("flattens both beats-based and blocks-based lessons for Reference View", () => {
    const beatLesson: CourseLessonLike = {
      id: "l-beats",
      title: "Beats Lesson",
      beats: [
        {
          id: "b1",
          blocks: [{ type: "markdown", body: "Intro" }],
          reveal: [{ type: "callout", body: "Punchline" }],
        },
        {
          id: "b2",
          blocks: [{ type: "exercise", prompt: "Q1" }],
        },
      ],
    };
    const flatBeats = flattenLessonBlocks(beatLesson);
    assert.deepEqual(
      flatBeats.map((b) => b.type),
      ["markdown", "callout", "exercise"],
    );

    const blockLesson: CourseLessonLike = {
      id: "l-blocks",
      title: "Blocks Lesson",
      blocks: [
        { type: "markdown", body: "A" },
        { type: "widget", widget: "limit-zoom" },
      ],
    };
    const flatBlocks = flattenLessonBlocks(blockLesson);
    assert.equal(flatBlocks.length, 2);
    assert.notEqual(flatBlocks, blockLesson.blocks);
  });

  it("lifts real bundled course/2 calculus-1 manifest cleanly into beats and a skill DAG", () => {
    const calcPath = resolve(process.cwd(), "examples/courses/calculus-1/course.json");
    const manifest = JSON.parse(readFileSync(calcPath, "utf8")) as CourseManifestLike;
    const graph = deriveCourseSkillGraph(manifest);
    const totalLessons = (manifest.units ?? []).reduce((n, u) => n + u.lessons.length, 0);
    assert.equal(graph.length, totalLessons);
    assert.ok(graph.length >= 10);

    const firstLesson = manifest.units![0].lessons[0];
    const beats = autoChunkLessonToBeats(firstLesson);
    assert.ok(beats.length >= 6, `expected calculus-1 Lesson 1.1 to chunk into >= 6 beats, got ${beats.length}`);
  });
});

// ------------------------------------------------------------------ 2. fire-engine.ts

const CALC_SKILLS: CourseSkillNode[] = [
  { id: "algebra", title: "Algebraic Manipulation", unitId: "u1", lessonId: "l1", prerequisites: [] },
  {
    id: "limits",
    title: "Limit Laws",
    unitId: "u1",
    lessonId: "l2",
    prerequisites: ["algebra"],
    fireWeight: 0.4,
  },
  {
    id: "power-rule",
    title: "Power Rule",
    unitId: "u2",
    lessonId: "l3",
    prerequisites: ["limits"],
    fireWeight: 0.35,
  },
  {
    id: "chain-rule",
    title: "Chain Rule",
    unitId: "u2",
    lessonId: "l4",
    prerequisites: ["power-rule"],
    fireEncompassings: [{ skillId: "power-rule", weight: 0.5 }],
  },
  {
    id: "integration",
    title: "Substitution Integrals",
    unitId: "u3",
    lessonId: "l5",
    prerequisites: ["chain-rule"],
    fireWeight: 0.4,
  },
];

describe("courses-v3 FIRe & mastery engine", () => {
  it("computes transitive prerequisite closure safely (including cycle guard)", () => {
    const closure = getPrerequisiteClosure(CALC_SKILLS, "chain-rule");
    assert.deepEqual(closure, ["power-rule", "limits", "algebra"]);
    assert.deepEqual(getPrerequisiteClosure(CALC_SKILLS, "algebra"), []);

    const cyclic: CourseSkillNode[] = [
      { id: "a", title: "A", unitId: "u1", lessonId: "la", prerequisites: ["b"] },
      { id: "b", title: "B", unitId: "u1", lessonId: "lb", prerequisites: ["a"] },
    ];
    assert.deepEqual(getPrerequisiteClosure(cyclic, "a"), ["b"]);
  });

  it("propagates FIRe credit with depth-2 decay (0.5), stops at depth 3, and caps at 0.85", () => {
    const now = "2026-12-25T10:00:00.000Z";
    const initial = {
      "power-rule": {
        status: "mastered" as const,
        masteryScore: 1,
        lastPracticedAt: "2026-12-01T00:00:00.000Z",
        implicitCredit: 0.1,
        mnemonicCardIds: [],
      },
      limits: {
        status: "mastered" as const,
        masteryScore: 1,
        lastPracticedAt: "2026-12-01T00:00:00.000Z",
        implicitCredit: 0,
        mnemonicCardIds: [],
      },
      algebra: {
        status: "mastered" as const,
        masteryScore: 1,
        lastPracticedAt: "2026-12-01T00:00:00.000Z",
        implicitCredit: 0,
        mnemonicCardIds: [],
      },
    };

    const updated = applyFireMasteryCredit(CALC_SKILLS, initial, "chain-rule", now);

    // Mastered skill reaches 1.0 and refreshes timestamp.
    assert.equal(updated["chain-rule"].status, "mastered");
    assert.equal(updated["chain-rule"].masteryScore, 1.0);
    assert.equal(updated["chain-rule"].lastPracticedAt, now);

    // Depth 1 (power-rule): +0.5 on top of existing 0.1 = 0.6.
    assert.equal(updated["power-rule"].implicitCredit, 0.6);
    assert.equal(updated["power-rule"].lastPracticedAt, now);

    // Depth 2 (limits): min(0.5, 0.35) * 0.5 = 0.175.
    assert.equal(updated.limits.implicitCredit, Number((DEFAULT_FIRE_WEIGHT * FIRE_DEPTH2_DECAY).toFixed(4)));
    assert.equal(updated.limits.lastPracticedAt, now);

    // Depth 3 (algebra): strictly bounded at depth 2 -> zero implicit credit & unchanged timestamp.
    assert.equal(updated.algebra.implicitCredit, 0);
    assert.equal(updated.algebra.lastPracticedAt, "2026-12-01T00:00:00.000Z");

    // Repeated mastery credit caps strictly at 0.85.
    const twice = applyFireMasteryCredit(CALC_SKILLS, updated, "chain-rule", "2026-12-26T10:00:00.000Z");
    assert.equal(twice["power-rule"].implicitCredit, FIRE_IMPLICIT_CREDIT_CAP);

    // Purity check: original object was not mutated.
    assert.equal(initial["power-rule"].implicitCredit, 0.1);
  });

  it("applies surgical FIRe knockdown without punitive negative XP or zeroing earned mastery", () => {
    const skillsProgress = {
      "power-rule": {
        status: "mastered" as const,
        masteryScore: 1,
        lastPracticedAt: "2026-12-10T00:00:00.000Z",
        implicitCredit: 0.6,
        mnemonicCardIds: [],
      },
      "chain-rule": {
        status: "in-progress" as const,
        masteryScore: 0.4,
        lastPracticedAt: "2026-12-24T00:00:00.000Z",
        implicitCredit: 0,
        mnemonicCardIds: [],
      },
    };

    const knocked = applyFireKnockdown(CALC_SKILLS, skillsProgress, "chain-rule", "power-rule");
    assert.equal(knocked["power-rule"].needsRefresh, true);
    assert.equal(knocked["power-rule"].status, "in-progress");
    assert.ok(knocked["power-rule"].masteryScore >= 0.55 && knocked["power-rule"].masteryScore <= 0.65);
    assert.equal(knocked["power-rule"].implicitCredit, 0.3);

    // Compute states picks up surgical refresh as fsrs-due.
    const states = computeSkillStates(CALC_SKILLS, emptyProgress({ skills: knocked }));
    assert.equal(states["power-rule"].status, "fsrs-due");
  });

  it("classifies all 6 skill states, flags FSRS due/decayed, and prioritizes explicit-FSRS (0 incoming FIRe)", () => {
    const progress = emptyProgress({
      currentLessonId: "l4",
      diagnostic: {
        completedAt: "2026-12-20T00:00:00.000Z",
        placedOutSkills: ["algebra"],
        recommendedLessonId: "l2",
      },
      skills: {
        limits: {
          status: "mastered",
          masteryScore: 1,
          lastPracticedAt: "2026-12-21T00:00:00.000Z",
          implicitCredit: 0.3,
          mnemonicCardIds: [],
        },
        "power-rule": {
          status: "mastered",
          masteryScore: 1,
          lastPracticedAt: "2026-12-22T00:00:00.000Z",
          implicitCredit: 0.2,
          mnemonicCardIds: [],
        },
        "chain-rule": {
          status: "in-progress",
          masteryScore: 0.5,
          lastPracticedAt: "2026-12-24T00:00:00.000Z",
          implicitCredit: 0,
          mnemonicCardIds: [],
        },
      },
    });

    // Both `power-rule` (1 incoming FIRe from chain-rule) and `integration` (0 incoming FIRe = explicit FSRS!) are due.
    const fsrsStatus = {
      dueCount: 2,
      skills: {
        "power-rule": { skillId: "power-rule", dueCount: 1, retrievability: 0.72 },
        integration: { skillId: "integration", dueCount: 0, retrievability: 0.8 },
      },
    };

    const states = computeSkillStates(CALC_SKILLS, progress, fsrsStatus);
    assert.equal(states.algebra.status, "placed-out");
    assert.equal(states.limits.status, "mastered");
    assert.equal(states["power-rule"].status, "fsrs-due");
    assert.equal(states["chain-rule"].status, "in-progress");
    assert.equal(states.integration.status, "fsrs-due"); // retrievability 0.80 < 0.85 threshold
    assert.equal(states.integration.isExplicitFsrs, true);
    assert.equal(states["power-rule"].isExplicitFsrs, false);

    // Explicit-FSRS skill (`integration`, 0 incoming FIRe) surfaces BEFORE `power-rule`.
    const dueOrdered = getPrioritizedFsrsDueSkills(CALC_SKILLS, states);
    assert.equal(dueOrdered[0].skillId, "integration");
    assert.equal(dueOrdered[1].skillId, "power-rule");

    // Verify available vs prereq-recommended on fresh progress.
    const freshStates = computeSkillStates(CALC_SKILLS, emptyProgress());
    assert.equal(freshStates.algebra.status, "available");
    assert.equal(freshStates.limits.status, "prereq-recommended");
    assert.deepEqual(freshStates.limits.unmetPrerequisites, ["algebra"]);
  });

  it("orders recommendNextBestStep strictly: (1) FSRS refresh -> (2) Resume -> (3) Diagnostic -> (4) Frontier", () => {
    const courseA: RecommendableCourse = {
      id: "calc-1",
      lastOpened: "2026-12-25T08:00:00.000Z",
      manifest: {
        etude: "course/3",
        id: "calc-1",
        name: "Calculus I",
        units: [
          {
            id: "u1",
            number: 1,
            title: "Foundations",
            lessons: [
              { id: "l1", title: "Algebra", minutes: 8, blocks: [] },
              { id: "l2", title: "Limits", minutes: 12, blocks: [] },
            ],
          },
        ],
        skills: [
          { id: "algebra", title: "Algebra", unitId: "u1", lessonId: "l1" },
          { id: "limits", title: "Limits", unitId: "u1", lessonId: "l2", prerequisites: ["algebra"] },
        ],
        diagnostic: {
          enabled: true,
          estimatedMinutes: 5,
          items: [
            {
              id: "diag-1",
              skillId: "limits",
              tier: 2,
              block: { type: "exercise", id: "d-ex-1", prompt: "Find limit", answer: 2 },
            },
          ],
        },
      },
    };

    const courseB: RecommendableCourse = {
      id: "lin-alg",
      lastOpened: "2026-12-24T08:00:00.000Z",
      manifest: {
        etude: "course/2",
        id: "lin-alg",
        name: "Linear Algebra",
        units: [
          {
            id: "u1",
            number: 1,
            title: "Vectors",
            lessons: [{ id: "la-1", title: "Vectors & Span", minutes: 10, blocks: [] }],
          },
        ],
      },
    };

    // Priority 1: FSRS refresh beats active lesson, diagnostic, and frontier.
    const rec1 = recommendNextBestStep(
      [courseA, courseB],
      { "calc-1": emptyProgress({ currentLessonId: "l1" }) },
      { "lin-alg": { dueCount: 3, skills: { "la-1": { skillId: "la-1", dueCount: 3, retrievability: 0.7 } } } },
    );
    assert.equal(rec1?.kind, "fsrs-refresh");
    assert.equal(rec1?.courseId, "lin-alg");
    assert.equal(rec1?.dueCount, 3);

    // Priority 2: Resume active lesson/beat beats untouched diagnostic & frontier.
    const rec2 = recommendNextBestStep(
      [courseA, courseB],
      {
        "calc-1": emptyProgress(),
        "lin-alg": emptyProgress({ currentLessonId: "la-1", currentBeatByLesson: { "la-1": 3 } }),
      },
      {},
    );
    assert.equal(rec2?.kind, "resume-beat");
    assert.equal(rec2?.courseId, "lin-alg");
    assert.equal(rec2?.lessonId, "la-1");
    assert.equal(rec2?.beatIndex, 3);

    // Priority 3: Untouched course/3 with diagnostic beats frontier skill.
    const rec3 = recommendNextBestStep(
      [courseA, courseB],
      { "calc-1": emptyProgress(), "lin-alg": emptyProgress() },
      {},
    );
    assert.equal(rec3?.kind, "diagnostic-placement");
    assert.equal(rec3?.courseId, "calc-1");
    assert.equal(rec3?.estimatedMinutes, 5);

    // Priority 4: Frontier skill when diagnostic already completed (or absent).
    const rec4 = recommendNextBestStep(
      [courseA, courseB],
      {
        "calc-1": emptyProgress({
          completedLessons: { l1: true },
          diagnostic: {
            completedAt: "2026-12-25T07:00:00.000Z",
            placedOutSkills: [],
            recommendedLessonId: "l2",
          },
        }),
        "lin-alg": emptyProgress({ completedLessons: { "la-1": true } }),
      },
      {},
    );
    assert.equal(rec4?.kind, "frontier-skill");
    assert.equal(rec4?.courseId, "calc-1");
    assert.equal(rec4?.skillId, "limits");
    assert.equal(rec4?.lessonId, "l2");

    // All mastered -> null.
    const recNone = recommendNextBestStep(
      [courseB],
      { "lin-alg": emptyProgress({ completedLessons: { "la-1": true } }) },
      {},
    );
    assert.equal(recNone, null);
  });

  it("grades all 3 Calculus-1 symbolic diagnostic items, infers missing variables, and instantiates drill diagnostics", () => {
    const calcPath = resolve(process.cwd(), "examples/courses/calculus-1/course.json");
    const manifest = JSON.parse(readFileSync(calcPath, "utf8")) as CourseV3Manifest;
    const items = manifest.diagnostic?.items ?? [];
    const evalExpr = (u: string, e: string, vars?: string[]) =>
      areExpressionsEquivalent(u, e, vars ?? []).equivalent;

    const byId = new Map(items.map((it) => [it.id, it as unknown as CourseDiagnosticItem]));

    // 1. diag-05-chain-symbolic: d/dx[sin(x^2)] = 2*x*cos(x^2)
    const q5 = normalizeDiagnosticQuestion(byId.get("diag-05-chain-symbolic")!);
    assert.deepEqual(q5.variables, ["x"]);
    assert.equal(gradeDiagnosticInput(q5, "2x cos(x^2)", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q5, "cos(x^2) * 2 * x", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q5, "cos(x^2)", evalExpr), false);

    // 1b. diag-06-lhopital-indet: lim_{x->0} (1 - cos(2x)) / x^2 = 2
    const q6 = normalizeDiagnosticQuestion(byId.get("diag-06-lhopital-indet")!);
    assert.equal(gradeDiagnosticInput(q6, "2", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q6, "4/2", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q6, "0.5", evalExpr), false);

    // 2. diag-07-ftc1-moving-bound: d/dx int_1^{x^2} cos(t) dt = 2*x*cos(x^2)
    const q7 = normalizeDiagnosticQuestion(byId.get("diag-07-ftc1-moving-bound")!);
    assert.deepEqual(q7.variables, ["x"]);
    assert.equal(gradeDiagnosticInput(q7, "2x*cos(x^2)", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q7, "2*x*cos(x*x)", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q7, "sin(x^2)", evalExpr), false);

    // 3. diag-08-log-diff-xx: d/dx[x^x] = x^x*(ln(x)+1)
    const q8 = normalizeDiagnosticQuestion(byId.get("diag-08-log-diff-xx")!);
    assert.deepEqual(q8.variables, ["x"]);
    assert.equal(gradeDiagnosticInput(q8, "x^x * (1 + ln(x))", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q8, "x^x*ln(x) + x^x", evalExpr), true);
    assert.equal(gradeDiagnosticInput(q8, "x*x^(x-1)", evalExpr), false);

    // 4. Expression exercise without explicit `variables` infers identifiers while excluding pi/e/inf
    const inferredItem: CourseDiagnosticItem = {
      id: "diag-infer-vars",
      skillId: "c1.chain-rule",
      tier: 2,
      block: {
        type: "exercise",
        id: "ex-infer",
        kind: "expression",
        prompt: "Simplify",
        answer: "pi * t + e^t",
      },
    };
    const qInferred = normalizeDiagnosticQuestion(inferredItem);
    assert.deepEqual(qInferred.variables, ["t"]);
    assert.equal(gradeDiagnosticInput(qInferred, "e^t + t*pi", evalExpr), true);
    assert.equal(gradeDiagnosticInput(qInferred, "e^t", evalExpr), false);

    // 5. Parameterized drill block in diagnostic instantiates deterministically and grades cleanly
    const drillItem: CourseDiagnosticItem = {
      id: "diag-drill-param",
      skillId: "c1.power-product",
      tier: 2,
      block: {
        type: "drill",
        id: "dd-1",
        templates: [
          {
            id: "dt-1",
            params: [{ name: "k", kind: "int", min: 2, max: 5 }],
            prompt: "Find $\\frac{d}{dx}({{k}}x^2)$.",
            answerKind: "expression",
            variables: ["x"],
            answer: "2*k*x",
          },
        ],
      },
    };
    const qDrill = normalizeDiagnosticQuestion(drillItem);
    assert.ok(!qDrill.prompt.includes("{{k}}"));
    const k = qDrill.drillInstance!.numericParams.k;
    assert.equal(gradeDiagnosticInput(qDrill, `${2 * k}x`, evalExpr), true);
    assert.equal(gradeDiagnosticInput(qDrill, `${k}x`, evalExpr), false);
  });

  it("recommends diagnostic-placement on a newly installed calculus-1 returned by CourseStore.list()", async () => {
    const dir = mkdtempSync(join(tmpdir(), "etude-fire-list-"));
    try {
      const e = await Etude.open(join(dir, "etude.db"), { home: dir });
      const calcPath = resolve(process.cwd(), "examples/courses/calculus-1/course.json");
      const manifest = JSON.parse(readFileSync(calcPath, "utf8")) as CourseV3Manifest;
      const store = coursesFor(e);
      store.install({ manifest, html: "" });

      const listed = store.list();
      const rec = recommendNextBestStep(
        listed as unknown as RecommendableCourse[],
        { "calculus-1": parseCourseState(listed[0].progress.state) },
        {},
      );
      assert.equal(rec?.kind, "diagnostic-placement");
      assert.equal(rec?.courseId, "calculus-1");
      e.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("preserves needsRefresh: true in parseCourseState", () => {
    const parsed = parseCourseState({
      skills: {
        "power-rule": {
          status: "in-progress",
          masteryScore: 0.6,
          lastPracticedAt: "2026-12-25T00:00:00.000Z",
          implicitCredit: 0.3,
          mnemonicCardIds: [],
          needsRefresh: true,
        },
        limits: {
          status: "mastered",
          masteryScore: 1,
          lastPracticedAt: "2026-12-25T00:00:00.000Z",
          implicitCredit: 0.5,
          mnemonicCardIds: [],
          needsRefresh: false,
        },
      },
    });
    assert.equal(parsed.skills?.["power-rule"]?.needsRefresh, true);
    assert.equal(parsed.skills?.limits?.needsRefresh, undefined);
  });
});
