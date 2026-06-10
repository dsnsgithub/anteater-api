import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildPrereqTree,
  prereqTreeHasRequirement,
  prereqTreeToList,
  prereqTreeToString,
} from "./prereq";

describe("buildPrereqTree", () => {
  test("parses a single course", () => {
    assert.deepEqual(buildPrereqTree("COMPSCI 184A"), {
      AND: [{ prereqType: "course", coreq: false, courseId: "COMPSCI 184A" }],
    });
  });

  test("parses a course with a minimum grade", () => {
    assert.deepEqual(buildPrereqTree("COMPSCI 184A ( min grade = C )"), {
      AND: [{ prereqType: "course", coreq: false, courseId: "COMPSCI 184A", minGrade: "C" }],
    });
  });

  test("parses a corequisite with a minimum grade", () => {
    assert.deepEqual(buildPrereqTree("ECON 122A ( coreq ) ( min grade = D- )"), {
      AND: [{ prereqType: "course", coreq: true, courseId: "ECON 122A" }],
    });
  });

  test("parses mixed course and requirement clauses (COMPSCI 184A)", () => {
    // https://www.reg.uci.edu/cob/prrqcgi?dept=COMPSCI&action=view_all#184A
    const tree = buildPrereqTree(
      "( I&C SCI 6N ( min grade = D- ) OR MATH 3A ( min grade = D- ) ) AND UPPER DIVISION STANDING ONLY AND ( SCHOOL OF I&C SCI ONLY OR COMPUTER SCI & ENGR MAJORS ONLY )",
    );
    assert.deepEqual(tree, {
      AND: [
        {
          OR: [
            { prereqType: "course", coreq: false, courseId: "I&C SCI 6N", minGrade: "D-" },
            { prereqType: "course", coreq: false, courseId: "MATH 3A", minGrade: "D-" },
          ],
        },
        { prereqType: "requirement", requirement: "UPPER DIVISION STANDING ONLY" },
        {
          OR: [
            { prereqType: "requirement", requirement: "SCHOOL OF I&C SCI ONLY" },
            { prereqType: "requirement", requirement: "COMPUTER SCI & ENGR MAJORS ONLY" },
          ],
        },
      ],
    });
    assert(prereqTreeHasRequirement(tree));
    assert.equal(
      prereqTreeToString(tree),
      "(I&C SCI 6N or MATH 3A) and UPPER DIVISION STANDING ONLY and (SCHOOL OF I&C SCI ONLY or COMPUTER SCI & ENGR MAJORS ONLY)",
    );
    assert.deepEqual(prereqTreeToList(tree), ["I&CSCI6N", "MATH3A"]);
  });

  test("does not split words containing a connective, such as STANDING", () => {
    assert.deepEqual(buildPrereqTree("UPPER DIVISION STANDING ONLY"), {
      AND: [{ prereqType: "requirement", requirement: "UPPER DIVISION STANDING ONLY" }],
    });
  });

  test("gathers antirequisites into a single NOT node (WRITING 40)", () => {
    const tree = buildPrereqTree(
      "AC ENG 20C ( min grade = C- ) AND AC ENG 22A ( min grade = D- ) AND ( PLACEMENT EXAM OR AUTHORIZATION (see SOC comments for authorization policy/instructions) ) AND NO WRITING 45 AND NO WRITING 40A",
    );
    assert.deepEqual(tree, {
      AND: [
        { prereqType: "course", coreq: false, courseId: "AC ENG 20C", minGrade: "C-" },
        { prereqType: "course", coreq: false, courseId: "AC ENG 22A", minGrade: "D-" },
        {
          OR: [
            { prereqType: "requirement", requirement: "PLACEMENT EXAM" },
            {
              prereqType: "requirement",
              requirement: "AUTHORIZATION (see SOC comments for authorization policy/instructions)",
            },
          ],
        },
        {
          NOT: [
            { prereqType: "course", coreq: false, courseId: "WRITING 45" },
            { prereqType: "course", coreq: false, courseId: "WRITING 40A" },
          ],
        },
      ],
    });
    assert.equal(
      prereqTreeToString(tree),
      "AC ENG 20C and AC ENG 22A and (PLACEMENT EXAM or AUTHORIZATION (see SOC comments for authorization policy/instructions)) and (no WRITING 45 and no WRITING 40A)",
    );
  });

  test("parses negated requirements and antirequisite exams (PSYCH 7A)", () => {
    assert.deepEqual(
      buildPrereqTree(
        "NO AP PSYCHOLOGY score of 4 or greater AND NO PSYCHOLOGY MAJORS ONLY AND NO COGNITIVE SCIENCES MAJORS ONLY",
      ),
      {
        AND: [
          {
            NOT: [
              { prereqType: "exam", examName: "AP PSYCHOLOGY", minGrade: "4" },
              { prereqType: "requirement", requirement: "PSYCHOLOGY MAJORS ONLY" },
              { prereqType: "requirement", requirement: "COGNITIVE SCIENCES MAJORS ONLY" },
            ],
          },
        ],
      },
    );
  });

  test("preserves nested OR groups without flattening (WRITING 50)", () => {
    const tree = buildPrereqTree(
      "( ENTRY LEVEL WRITING OR ( PLACEMENT EXAM OR AUTHORIZATION (see SOC comments for authorization policy/instructions) ) OR WRITING 39A ( min grade = C ) ) AND NO WRITING 45",
    );
    assert.deepEqual(tree, {
      AND: [
        {
          OR: [
            { prereqType: "requirement", requirement: "ENTRY LEVEL WRITING" },
            {
              OR: [
                { prereqType: "requirement", requirement: "PLACEMENT EXAM" },
                {
                  prereqType: "requirement",
                  requirement:
                    "AUTHORIZATION (see SOC comments for authorization policy/instructions)",
                },
              ],
            },
            { prereqType: "course", coreq: false, courseId: "WRITING 39A", minGrade: "C" },
          ],
        },
        { NOT: [{ prereqType: "course", coreq: false, courseId: "WRITING 45" }] },
      ],
    });
  });

  test("parses antirequisites with a minimum grade", () => {
    assert.deepEqual(buildPrereqTree("MATH 2B AND NO MATH H2D ( min grade = C )"), {
      AND: [
        { prereqType: "course", coreq: false, courseId: "MATH 2B" },
        { NOT: [{ prereqType: "course", coreq: false, courseId: "MATH H2D", minGrade: "C" }] },
      ],
    });
  });

  test("treats standalone policy clauses as requirements", () => {
    assert.deepEqual(buildPrereqTree("NO REPEATS ALLOWED (see SOC comments for repeat policy)"), {
      AND: [
        {
          prereqType: "requirement",
          requirement: "NO REPEATS ALLOWED (see SOC comments for repeat policy)",
        },
      ],
    });
  });

  test("parses score-based requirements", () => {
    assert.deepEqual(buildPrereqTree("( SAT MATH >= 650 OR ACT MATH >= 29 OR MATH 12 )"), {
      AND: [
        {
          OR: [
            { prereqType: "requirement", requirement: "SAT MATH >= 650" },
            { prereqType: "requirement", requirement: "ACT MATH >= 29" },
            { prereqType: "course", coreq: false, courseId: "MATH 12" },
          ],
        },
      ],
    });
  });

  test("ignores recommended preparation", () => {
    assert.deepEqual(buildPrereqTree("COMPSCI 178 ( recommended )"), {});
    assert.deepEqual(buildPrereqTree("I&C SCI 6B ( recommended ) AND I&C SCI 6D"), {
      AND: [{ prereqType: "course", coreq: false, courseId: "I&C SCI 6D" }],
    });
  });

  test("parses AP exams with minimum scores", () => {
    assert.deepEqual(buildPrereqTree("( MATH 2B OR AP CALCULUS BC ( min score = 4 ) )"), {
      AND: [
        {
          OR: [
            { prereqType: "course", coreq: false, courseId: "MATH 2B" },
            { prereqType: "exam", examName: "AP CALCULUS BC", minGrade: "4" },
          ],
        },
      ],
    });
  });
});

describe("prereqTreeHasRequirement", () => {
  test("returns false for course-only trees", () => {
    assert(!prereqTreeHasRequirement(buildPrereqTree("( I&C SCI 6N OR MATH 3A ) AND MATH 2A")));
    assert(!prereqTreeHasRequirement({}));
  });

  test("finds requirements nested under NOT", () => {
    assert(prereqTreeHasRequirement(buildPrereqTree("MATH 2A AND NO PSYCHOLOGY MAJORS ONLY")));
  });
});

describe("prereqTreeToList", () => {
  test("excludes requirements and antirequisites", () => {
    const tree = buildPrereqTree(
      "( I&C SCI 6N ( min grade = D- ) OR AP CALCULUS BC ( min score = 4 ) ) AND UPPER DIVISION STANDING ONLY AND NO MATH 3A",
    );
    assert.deepEqual(prereqTreeToList(tree), ["I&CSCI6N", "AP CALCULUS BC"]);
  });
});
