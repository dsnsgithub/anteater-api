import type { Prerequisite, PrerequisiteTree } from "@packages/db/schema";

export const isPrereq = (x: Prerequisite | PrerequisiteTree): x is Prerequisite =>
  "prereqType" in x;

/**
 * Splits a Registrar prerequisite listing into its clauses on the given boolean connective,
 * ignoring connectives that appear inside parenthesized groups.
 *
 * The connective must stand alone as a word, since it can also appear inside a clause
 * (e.g. "UPPER DIVISION STANDING ONLY" contains "AND").
 */
function splitClauses(text: string, connective: "AND" | "OR"): string[] {
  const clauses: string[] = [];
  let depth = 0;
  let clauseStart = 0;
  for (let i = 0; i < text.length; ++i) {
    switch (text[i]) {
      case "(":
        ++depth;
        break;
      case ")":
        depth = Math.max(0, depth - 1);
        break;
      default:
        if (
          depth === 0 &&
          text.startsWith(connective, i) &&
          (i === 0 || text[i - 1] === " ") &&
          (i + connective.length === text.length || text[i + connective.length] === " ")
        ) {
          clauses.push(text.slice(clauseStart, i).trim());
          i += connective.length;
          clauseStart = i;
        }
    }
  }
  clauses.push(text.slice(clauseStart).trim());
  return clauses.filter((clause) => clause.length);
}

function stripOuterParens(clause: string): string {
  let s = clause.trim();
  while (s.startsWith("(")) {
    let depth = 0;
    let matchIndex = -1;
    for (let i = 0; i < s.length; ++i) {
      if (s[i] === "(") {
        ++depth;
      } else if (s[i] === ")" && !--depth) {
        matchIndex = i;
        break;
      }
    }
    if (matchIndex === -1) {
      // the Registrar truncates very long listings, which can leave a group unclosed
      s = s.slice(1).trim();
    } else if (matchIndex === s.length - 1) {
      s = s.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return s;
}

export function parsePrerequisite(prereq: string): Prerequisite | undefined {
  const reqWithGradeMatch = prereq.match(/^([^()]+)\s+\( min (\S+) = (\S{1,2}) \)$/);
  if (reqWithGradeMatch) {
    return reqWithGradeMatch[2].trim() === "grade"
      ? {
          prereqType: "course",
          coreq: false,
          courseId: reqWithGradeMatch[1].trim(),
          minGrade: reqWithGradeMatch[3].trim(),
        }
      : {
          prereqType: "exam",
          examName: reqWithGradeMatch[1].trim(),
          minGrade: reqWithGradeMatch[3].trim(),
        };
  }
  const courseCoreqMatch = prereq.match(/^([^()]+)\s+\( coreq \)(?: \( min grade = \S{1,2} \))?$/);
  if (courseCoreqMatch) {
    return { prereqType: "course", coreq: true, courseId: courseCoreqMatch[1].trim() };
  }
  // recommended preparation is not a requirement
  if (prereq.match(/\( recommended \)/)) return undefined;
  if (prereq.match(/^AP.*|^[A-Z0-9&/\s]+\d\S*$/)) {
    return prereq.startsWith("AP")
      ? { prereqType: "exam", examName: prereq }
      : { prereqType: "course", coreq: false, courseId: prereq };
  }
  // anything else is a non-course requirement, e.g. "UPPER DIVISION STANDING ONLY";
  // clauses that look like unparseable boolean groups (malformed Registrar rows) are dropped
  if (!prereq.startsWith("(") && prereq.match(/[A-Za-z]/)) {
    return { prereqType: "requirement", requirement: prereq };
  }
}

export function parseAntirequisite(prereq: string): Prerequisite | undefined {
  const antiAPReqMatch = prereq.match(/^NO\s(AP\s.+?)\sscore\sof\s(\d)\sor\sgreater$/);
  if (antiAPReqMatch) {
    return {
      prereqType: "exam",
      examName: antiAPReqMatch[1].trim(),
      minGrade: antiAPReqMatch[2].trim(),
    };
  }
  const antiCourseMatch = prereq.match(
    /^NO\s([A-Z0-9&/\s]+\d\S*)(?: \( min grade = (\S{1,2}) \))?$/,
  );
  if (antiCourseMatch) {
    return {
      prereqType: "course",
      coreq: false,
      courseId: antiCourseMatch[1].trim(),
      ...(antiCourseMatch[2] && { minGrade: antiCourseMatch[2].trim() }),
    };
  }
  const antiRequirementMatch = prereq.match(/^NO\s(.+\sONLY)$/);
  if (antiRequirementMatch) {
    return { prereqType: "requirement", requirement: antiRequirementMatch[1].trim() };
  }
}

function parseClause(clause: string): Prerequisite | PrerequisiteTree | undefined {
  const s = stripOuterParens(clause);
  const andClauses = splitClauses(s, "AND");
  if (andClauses.length > 1) {
    const children = andClauses.map(parseClause).filter((x) => !!x);
    return children.length ? { AND: children } : undefined;
  }
  const orClauses = splitClauses(s, "OR");
  if (orClauses.length > 1) {
    const children = orClauses.map(parseClause).filter((x) => !!x);
    return children.length ? { OR: children } : undefined;
  }
  if (s.startsWith("NO ")) {
    const antiReq = parseAntirequisite(s);
    if (antiReq) return { NOT: [antiReq] };
    // a standalone policy clause, e.g. "NO REPEATS ALLOWED (see SOC comments for repeat policy)"
  }
  return parsePrerequisite(s);
}

export function buildPrereqTree(prereqList: string): PrerequisiteTree {
  const and: Array<Prerequisite | PrerequisiteTree> = [];
  const not: Array<Prerequisite | PrerequisiteTree> = [];
  for (const clause of splitClauses(prereqList.trim(), "AND")) {
    const node = parseClause(clause);
    if (!node) continue;
    // top-level antirequisites are gathered into a single NOT node at the end of the tree
    if (!isPrereq(node) && node.NOT?.length === 1 && !node.AND && !node.OR) {
      not.push(node.NOT[0]);
    } else {
      and.push(node);
    }
  }
  if (not.length) {
    and.push({ NOT: not });
  }
  return and.length ? { AND: and } : {};
}

export function prereqTreeToList(tree: PrerequisiteTree): string[] {
  return (tree.AND ?? tree.OR ?? []).flatMap((node) =>
    isPrereq(node)
      ? node.prereqType === "course"
        ? [node.courseId.replaceAll(/ /g, "")]
        : node.prereqType === "exam"
          ? [node.examName]
          : []
      : prereqTreeToList(node),
  );
}

const prereqToText = (prereq: Prerequisite): string =>
  prereq.prereqType === "course"
    ? prereq.courseId
    : prereq.prereqType === "exam"
      ? prereq.examName
      : prereq.requirement;

export function prereqTreeToString(tree: PrerequisiteTree, isRoot = true): string {
  if (tree.AND?.length) {
    const text = tree.AND.map((node) =>
      isPrereq(node) ? prereqToText(node) : prereqTreeToString(node, false),
    ).join(" and ");
    return isRoot || tree.AND.length === 1 ? text : `(${text})`;
  }
  if (tree.OR?.length) {
    const text = tree.OR.map((node) =>
      isPrereq(node) ? prereqToText(node) : prereqTreeToString(node, false),
    ).join(" or ");
    return isRoot || tree.OR.length === 1 ? text : `(${text})`;
  }
  if (tree.NOT?.length) {
    const text = tree.NOT.map(
      (node) => `no ${isPrereq(node) ? prereqToText(node) : prereqTreeToString(node, false)}`,
    ).join(" and ");
    return isRoot || tree.NOT.length === 1 ? text : `(${text})`;
  }
  return "";
}

export function prereqTreeHasRequirement(tree: PrerequisiteTree): boolean {
  return [tree.AND, tree.OR, tree.NOT].some((nodes) =>
    nodes?.some((node) =>
      isPrereq(node) ? node.prereqType === "requirement" : prereqTreeHasRequirement(node),
    ),
  );
}
