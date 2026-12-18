// server/src/modules/courses/courseService.js
// Layer 3: Course and Enrolment domain service (FR-03, FR-04, ADR-003)

const crypto = require("crypto");
const {
  ValidationError,
  AuthorizationError,
  NotFoundError,
  CourseNotFoundError,
  ConflictError,
} = require("../../models/domainErrors");

const COURSE_CODE_RE = /^[A-Za-z0-9_-]{2,20}$/;

function normalizePrereqList(topic = {}) {
  const raw = Array.isArray(topic.prerequisiteTopicIds)
    ? topic.prerequisiteTopicIds
    : topic.prerequisiteTopicId
    ? [topic.prerequisiteTopicId]
    : [];
  const seen = new Set();
  const out = [];
  for (const id of raw) {
    if (typeof id === "string" && id.trim() && !seen.has(id.trim())) {
      seen.add(id.trim());
      out.push(id.trim());
    }
  }
  return out;
}

function validateCourseTopicGraph(units = []) {
  const topicMap = new Map();
  for (const u of units || []) {
    for (const t of u.topics || []) {
      const tid = t.topicId || t.id;
      if (tid) {
        topicMap.set(tid, normalizePrereqList(t));
      }
    }
  }

  for (const [tid, prereqs] of topicMap.entries()) {
    for (const pid of prereqs) {
      if (pid === tid) {
        throw new ValidationError(`Topic "${tid}" cannot list itself as a prerequisite`);
      }
      if (!topicMap.has(pid)) {
        throw new ValidationError(`Prerequisite topic "${pid}" does not exist in this course`);
      }
    }
  }

  const state = new Map(); // 0=unvisited, 1=visiting, 2=visited
  function dfs(nodeId) {
    const st = state.get(nodeId) || 0;
    if (st === 1) {
      throw new ValidationError(`Circular topic prerequisite detected involving "${nodeId}"`);
    }
    if (st === 2) return;
    state.set(nodeId, 1);
    for (const pid of topicMap.get(nodeId) || []) {
      dfs(pid);
    }
    state.set(nodeId, 2);
  }

  for (const tid of topicMap.keys()) {
    if ((state.get(tid) || 0) === 0) {
      dfs(tid);
    }
  }
}

async function assertCourseAccess(
  courseId,
  user,
  repos,
  { requireTeacherOwnership = false } = {}
) {
  const course = await repos.courses.findById(courseId);
  if (!course) {
    throw new CourseNotFoundError();
  }
  if (!user) {
    throw new AuthorizationError("Please sign in to access this course.");
  }

  // SG-06 / ADR-010 (UNRESOLVED): Admin course-access governance boundary awaits stakeholder sign-off;
  // preserving existing Admin platform access without silently changing policy in Phase 2/3.
  if (user.role === "Admin") {
    if (requireTeacherOwnership && course.teacherId !== user.id) {
      return course;
    }
    return course;
  }

  if (user.role === "Teacher") {
    if (course.teacherId !== user.id) {
      throw new AuthorizationError("You don't have permission to access this course.");
    }
    return course;
  }

  if (user.role === "Student") {
    if (requireTeacherOwnership) {
      throw new AuthorizationError("You don't have permission to perform this action.");
    }
    const enrolled = await repos.enrolments.isEnrolled(courseId, user.id);
    if (!enrolled) {
      throw new AuthorizationError(
        "You are not enrolled in this course.",
        null,
        "NOT_ENROLLED"
      );
    }
    return course;
  }

  throw new AuthorizationError("Unsupported user role");
}

async function listCoursesForUser(user, repos) {
  const allCourses = await repos.courses.listAll();
  if (user.role === "Admin") {
    return allCourses.map((c) => ({ ...c, enrolled: true, isOwner: true }));
  }
  if (user.role === "Teacher") {
    return allCourses
      .filter((c) => c.teacherId === user.id)
      .map((c) => ({ ...c, isOwner: true }));
  }
  const studentEnrolments = await repos.enrolments.listByStudent(user.id);
  const enrolledIds = new Set(studentEnrolments.map((e) => e.courseId));
  return allCourses.map((c) => ({
    ...c,
    enrolled: enrolledIds.has(c.id),
  }));
}

async function getCourseById(courseId, user, repos) {
  const course = await assertCourseAccess(courseId, user, repos);
  const enrolments = await repos.enrolments.listByCourse(courseId);
  return {
    ...course,
    enrolledCount: enrolments.length,
  };
}

async function createCourse({ code, title, description = "", units = [] }, user, repos) {
  if (!user || (user.role !== "Teacher" && user.role !== "Admin")) {
    throw new AuthorizationError("Only teachers or administrators can create courses");
  }
  const normalizedCode = typeof code === "string" ? code.trim() : "";
  if (!normalizedCode || !COURSE_CODE_RE.test(normalizedCode)) {
    throw new ValidationError(
      "Course code must be 2-20 characters using letters, numbers, underscores, or hyphens only"
    );
  }
  if (!title || typeof title !== "string" || title.trim().length < 3) {
    throw new ValidationError("Course title is required");
  }
  const existing = await repos.courses.findByCode(normalizedCode);
  if (existing) {
    throw new ConflictError(`Course with code ${normalizedCode.toUpperCase()} already exists`);
  }

  const normalizedUnits = Array.isArray(units)
    ? units.map((u, uIdx) => ({
        id: u.unitId || u.id || `u-${Date.now()}-${uIdx}`,
        unitId: u.unitId || u.id || `u-${Date.now()}-${uIdx}`,
        title: String(u.title || `Unit ${uIdx + 1}`).trim(),
        order: uIdx + 1,
        topics: Array.isArray(u.topics)
          ? u.topics.map((t, tIdx) => {
              const prereqIds = normalizePrereqList(t);
              return {
                id: t.topicId || t.id || `t-${Date.now()}-${uIdx}-${tIdx}`,
                topicId: t.topicId || t.id || `t-${Date.now()}-${uIdx}-${tIdx}`,
                title: String(t.title || `Topic ${tIdx + 1}`).trim(),
                order: tIdx + 1,
                prerequisiteTopicIds: prereqIds,
                prerequisiteTopicId: prereqIds[0] || null,
              };
            })
          : [],
      }))
    : [];

  validateCourseTopicGraph(normalizedUnits);

  return repos.courses.create({
    ...(repos.driver === "mongo"
      ? {}
      : { id: `c-${normalizedCode.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}` }),
    code: normalizedCode.toUpperCase(),
    title: title.trim(),
    description: String(description || "").trim(),
    teacherId: user.id,
    units: normalizedUnits,
    createdAt: new Date().toISOString(),
  });
}

async function addTopicToCourse(
  courseId,
  { unitId, unitTitle, topicTitle, prerequisiteTopicId = null, prerequisiteTopicIds = null },
  user,
  repos
) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  if (!topicTitle || typeof topicTitle !== "string" || topicTitle.trim().length < 2) {
    throw new ValidationError("Topic title is required");
  }

  const units = Array.isArray(course.units)
    ? course.units.map((u) => ({ ...u, topics: [...(u.topics || [])] }))
    : [];
  let unit = unitId ? units.find((u) => (u.unitId || u.id) === unitId) : null;
  if (!unit) {
    const newUnitId = `u-${Date.now()}`;
    const newUnitTitle =
      unitTitle && unitTitle.trim().length > 0
        ? unitTitle.trim()
        : `Unit ${units.length + 1}`;
    unit = {
      id: newUnitId,
      unitId: newUnitId,
      title: newUnitTitle,
      order: units.length + 1,
      topics: [],
    };
    units.push(unit);
  }

  const newTopicId = `t-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const prereqIds = normalizePrereqList({ prerequisiteTopicId, prerequisiteTopicIds });
  const topic = {
    id: newTopicId,
    topicId: newTopicId,
    title: topicTitle.trim(),
    order: (unit.topics || []).length + 1,
    prerequisiteTopicId: prereqIds[0] || null,
    prerequisiteTopicIds: prereqIds,
  };
  unit.topics.push(topic);
  validateCourseTopicGraph(units);
  const updatedCourse = await repos.courses.update(courseId, { units });
  return { course: updatedCourse || course, topic };
}

async function updateTopicPrerequisites(
  courseId,
  topicId,
  { prerequisiteTopicIds = [], prerequisiteTopicId = null },
  user,
  repos
) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  const units = (course.units || []).map((u) => ({
    ...u,
    topics: (u.topics || []).map((t) => ({ ...t })),
  }));
  let targetTopic = null;
  for (const unit of units) {
    const found = unit.topics.find((t) => (t.topicId || t.id) === topicId);
    if (found) {
      targetTopic = found;
      break;
    }
  }
  if (!targetTopic) {
    throw new NotFoundError("Topic not found in this course");
  }
  const prereqIds = normalizePrereqList({ prerequisiteTopicIds, prerequisiteTopicId });
  targetTopic.prerequisiteTopicIds = prereqIds;
  targetTopic.prerequisiteTopicId = prereqIds[0] || null;
  validateCourseTopicGraph(units);
  const updatedCourse = await repos.courses.update(courseId, { units });
  return { course: updatedCourse || course, topic: targetTopic };
}

async function enrolStudent({ courseCode, courseId }, student, repos) {
  if (!student || student.role !== "Student") {
    throw new AuthorizationError("Only students can enrol in courses");
  }
  let course = null;
  if (courseId) {
    course = await repos.courses.findById(courseId);
  } else if (courseCode) {
    course = await repos.courses.findByCode(courseCode.trim());
  }
  if (!course) {
    throw new CourseNotFoundError();
  }
  if (typeof repos.enrolments.upsertEnrolment === "function") {
    const { enrolment, alreadyEnrolled } = await repos.enrolments.upsertEnrolment({
      courseId: course.id,
      studentId: student.id,
      enrolledAt: new Date().toISOString(),
    });
    return alreadyEnrolled
      ? { alreadyEnrolled: true, course }
      : { alreadyEnrolled: false, enrolment, course };
  }
  const already = await repos.enrolments.isEnrolled(course.id, student.id);
  if (already) {
    return { alreadyEnrolled: true, course };
  }
  const enrolment = await repos.enrolments.create({
    id: `enr-${Date.now()}`,
    courseId: course.id,
    studentId: student.id,
    enrolledAt: new Date().toISOString(),
  });
  return { alreadyEnrolled: false, enrolment, course };
}

function findTopicInCourse(course, topicId) {
  for (const unit of course.units || []) {
    const found = (unit.topics || []).find((t) => (t.topicId || t.id) === topicId);
    if (found) return found;
  }
  return null;
}

module.exports = {
  assertCourseAccess,
  listCoursesForUser,
  getCourseById,
  createCourse,
  addTopicToCourse,
  updateTopicPrerequisites,
  enrolStudent,
  findTopicInCourse,
  validateCourseTopicGraph,
};

