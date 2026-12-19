// server/src/modules/analytics/analyticsService.js
// Layer 3: Learning Analytics Orchestration Facade (FR-16 to FR-23, ADR-005)

const {
  AuthorizationError,
  ValidationError,
  StudentNotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess } = require("../courses/courseService");
const {
  ALLOWED_ACTIVITY_TYPES,
  averageScorePercent,
  formatAvailableTopics,
  mapWithConcurrency,
  parseFilterDate,
  parseAnalyticsFilters,
  computeStudyConsistency,
  buildActivityTrendSeries,
  buildQuizAnalytics,
  buildTeacherCsvExport,
} = require("./analyticsMetrics");
const {
  MASTERY_FORMULA_VERSION,
  DEFAULT_MASTERY_CONFIG,
  flattenCourseTopics,
  computeSingleTopicMastery,
  computeTopicMasteryFromData,
  computeTopicMasteryForStudent,
  syncTopicMastery,
  determineAdaptiveDifficulty,
} = require("./masteryCalculator");
const { buildTeacherDashboardPayload } = require("./teacherAnalytics");

async function listStudentActivities(
  courseId,
  { topicId = null, type = null, fromDate = null, toDate = null, limit = 25, offset = 0, studentId = null } = {},
  user,
  repos
) {
  await assertCourseAccess(courseId, user, repos);
  if (studentId && studentId !== user.id) {
    throw new AuthorizationError("Students can only access their own learning activity records");
  }
  if (type && !ALLOWED_ACTIVITY_TYPES.has(String(type))) {
    throw new ValidationError(
      "type must be MATERIAL_READ, AI_DOUBT, AI_FOLLOW_UP, or QUIZ_ATTEMPT"
    );
  }
  const parsedDates = parseAnalyticsFilters({ fromDate, toDate });
  const safeLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const filter = {
    topicId: topicId ? String(topicId) : null,
    type: type ? String(type) : null,
    fromDate: parsedDates.fromDate,
    toDate: parsedDates.toDate,
    limit: safeLimit,
    offset: safeOffset,
  };

  const activities = await repos.activities.listByStudentAndCourse(user.id, courseId, filter);
  let total;
  if (!parsedDates.fromDate && !parsedDates.toDate && typeof repos.activities.countByStudentAndCourse === "function") {
    total = await repos.activities.countByStudentAndCourse(user.id, courseId, {
      topicId: filter.topicId,
      type: filter.type,
    });
  } else if (parsedDates.fromDate || parsedDates.toDate) {
    const allFiltered = await repos.activities.listByStudentAndCourse(user.id, courseId, {
      topicId: filter.topicId,
      type: filter.type,
      fromDate: filter.fromDate,
      toDate: filter.toDate,
    });
    total = allFiltered.length;
  } else {
    total = activities.length;
  }

  return {
    activities,
    pagination: {
      total,
      limit: safeLimit,
      offset: safeOffset,
      hasMore: safeOffset + activities.length < total,
    },
  };
}

async function getStudentOverview(user, repos) {
  if (!user || user.role !== "Student") {
    throw new AuthorizationError("Student role is required for student overview analytics");
  }
  const enrolments = await repos.enrolments.listByStudent(user.id);
  const perCourse = await mapWithConcurrency(enrolments, 4, async (enr) => {
    const course = await repos.courses.findById(enr.courseId);
    if (!course) return null;
    const flatTopics = flattenCourseTopics(course);
    const [courseAttempts, courseActivities] = await Promise.all([
      repos.attempts.listByStudentAndCourse(user.id, course.id, { includeAnswers: false }),
      repos.activities.listByStudentAndCourse(user.id, course.id),
    ]);

    const mastery = computeTopicMasteryFromData(flatTopics, courseAttempts, courseActivities);
    const completed = mastery.filter((t) => t.completed).length;
    const consistency = computeStudyConsistency(courseAttempts, courseActivities);

    return {
      courseAttempts,
      courseActivities,
      completed,
      topicCount: mastery.length,
      summary: {
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        progressPercent: mastery.length > 0 ? Math.round((completed / mastery.length) * 100) : 0,
        completedTopics: completed,
        totalTopics: mastery.length,
        avgQuizScore: averageScorePercent(courseAttempts),
        attemptsCount: courseAttempts.length,
        weakTopicsCount: mastery.filter((t) => t.classification === "weak").length,
        strongTopicsCount: mastery.filter((t) => t.classification === "strong").length,
        lastActivityAt: consistency.lastActiveAt,
      },
    };
  });

  const allAttempts = [];
  const allActivities = [];
  const courses = [];
  let totalCompletedTopics = 0;
  let totalTopics = 0;
  for (const entry of perCourse) {
    if (!entry) continue;
    allAttempts.push(...entry.courseAttempts);
    allActivities.push(...entry.courseActivities);
    totalCompletedTopics += entry.completed;
    totalTopics += entry.topicCount;
    courses.push(entry.summary);
  }

  return {
    studentId: user.id,
    totalCoursesEnrolled: courses.length,
    overallCompletionPercent:
      totalTopics > 0 ? Math.round((totalCompletedTopics / totalTopics) * 100) : 0,
    totalCompletedTopics,
    totalTopics,
    overallAvgQuizScore: averageScorePercent(allAttempts),
    totalAttempts: allAttempts.length,
    studyConsistency: computeStudyConsistency(allAttempts, allActivities),
    courses,
  };
}

async function getStudentDashboard(courseId, user, repos, rawFilters = {}) {
  const course = await assertCourseAccess(courseId, user, repos);
  const filters = parseAnalyticsFilters(rawFilters);
  if (filters.studentId && filters.studentId !== user.id) {
    throw new AuthorizationError("Students can only access their own learning analytics");
  }

  const fullTopics = flattenCourseTopics(course);
  const activeTopics = filters.topicId
    ? fullTopics.filter((t) => t.id === filters.topicId)
    : fullTopics;
  const topicTitleMap = new Map(fullTopics.map((t) => [t.id, t.title]));

  const queryFilter = {
    topicId: filters.topicId,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };
  const [rawAttempts, activities, studentEnrolments, visibleMaterials] = await Promise.all([
    repos.attempts.listByStudentAndCourse(user.id, courseId, {
      ...queryFilter,
      includeAnswers: false,
    }),
    repos.activities.listByStudentAndCourse(user.id, courseId, queryFilter),
    user.role === "Student" && repos.enrolments && typeof repos.enrolments.listByStudent === "function"
      ? repos.enrolments.listByStudent(user.id)
      : Promise.resolve([]),
    repos.materials && typeof repos.materials.listByCourse === "function"
      ? repos.materials.listByCourse(courseId, { includeHidden: false })
      : Promise.resolve([]),
  ]);
  const attempts = [...rawAttempts].sort(
    (a, b) => new Date(a.submittedAt) - new Date(b.submittedAt)
  );

  const topicMastery = computeTopicMasteryFromData(activeTopics, attempts, activities);
  const completedTopics = topicMastery.filter((t) => t.completed).length;
  const totalTopics = topicMastery.length;
  const topicsInProgressCount = topicMastery.filter(
    (t) => !t.completed && t.classification !== "not_started"
  ).length;
  const topicsNotStartedCount = topicMastery.filter(
    (t) => t.classification === "not_started"
  ).length;

  const scopedMaterials = filters.topicId
    ? visibleMaterials.filter((m) => m.topicId === filters.topicId)
    : visibleMaterials;
  const scopedMatIds = new Set(scopedMaterials.map((m) => m.id));
  const readMaterialIds = new Set(
    activities
      .filter((act) => act.type === "MATERIAL_READ" && act.materialId && scopedMatIds.has(act.materialId))
      .map((act) => act.materialId)
  );

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    appliedFilters: {
      topicId: filters.topicId,
      fromDate: filters.fromDate ? filters.fromDate.toISOString() : null,
      toDate: filters.toDate ? filters.toDate.toISOString() : null,
    },
    availableTopics: formatAvailableTopics(fullTopics),
    totalCoursesEnrolled: studentEnrolments.length,
    overallProgress: totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0,
    completedTopics,
    topicsInProgressCount,
    topicsNotStartedCount,
    totalTopics,
    avgQuizScore: averageScorePercent(attempts),
    totalAttempts: attempts.length,
    studyConsistency: computeStudyConsistency(attempts, activities),
    quizAnalytics: buildQuizAnalytics(attempts),
    activityTrends: buildActivityTrendSeries(activities),
    materialCoverage: {
      readCount: readMaterialIds.size,
      totalMaterials: scopedMaterials.length,
      coveragePercent:
        scopedMaterials.length > 0
          ? Math.round((readMaterialIds.size / scopedMaterials.length) * 100)
          : 0,
    },
    topicMastery,
    weakAreas: topicMastery.filter((t) => t.classification === "weak"),
    strongAreas: topicMastery.filter((t) => t.classification === "strong"),
    scoreTrend: attempts.map((a, idx) => ({
      attemptNumber: idx + 1,
      attemptId: a.id,
      topicId: a.topicId,
      topicTitle: topicTitleMap.get(a.topicId) || a.topicId,
      difficulty: a.difficulty || "medium",
      scorePercent: a.scorePercent,
      submittedAt: a.submittedAt,
    })),
  };
}

async function getTeacherDashboard(courseId, user, repos, rawFilters = {}) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  const filters = parseAnalyticsFilters(rawFilters);
  const enrolments = await repos.enrolments.listByCourse(courseId);
  if (filters.studentId && !enrolments.some((e) => e.studentId === filters.studentId)) {
    throw new StudentNotFoundError("Student not found. Please check the student details.");
  }

  const queryFilter = {
    topicId: filters.topicId,
    studentId: filters.studentId,
    fromDate: filters.fromDate,
    toDate: filters.toDate,
  };

  const fullTopics = flattenCourseTopics(course);
  const activeTopics = filters.topicId
    ? fullTopics.filter((t) => t.id === filters.topicId)
    : fullTopics;
  const scopedEnrolments = filters.studentId
    ? enrolments.filter((e) => e.studentId === filters.studentId)
    : enrolments;

  const enrolledIds = enrolments.map((e) => e.studentId);
  const [usersList, attempts, activities, materials] = await Promise.all([
    typeof repos.users.findByIds === "function"
      ? repos.users.findByIds(enrolledIds)
      : Promise.all(enrolledIds.map((id) => repos.users.findById(id))),
    repos.attempts.listByCourse(courseId, { ...queryFilter, includeAnswers: false }),
    repos.activities.listByCourse(courseId, queryFilter),
    repos.materials && typeof repos.materials.listByCourse === "function"
      ? repos.materials.listByCourse(courseId, { includeHidden: false })
      : Promise.resolve([]),
  ]);
  const userMap = new Map(usersList.filter(Boolean).map((u) => [u.id, u]));
  const scopedMaterials = filters.topicId
    ? materials.filter((m) => m.topicId === filters.topicId)
    : materials;

  return buildTeacherDashboardPayload({
    course,
    filters,
    fullTopics,
    activeTopics,
    enrolments,
    scopedEnrolments,
    userMap,
    attempts,
    activities,
    scopedMaterials,
  });
}

module.exports = {
  MASTERY_FORMULA_VERSION,
  DEFAULT_MASTERY_CONFIG,
  mapWithConcurrency,
  parseFilterDate,
  parseAnalyticsFilters,
  computeStudyConsistency,
  buildActivityTrendSeries,
  buildQuizAnalytics,
  flattenCourseTopics,
  computeSingleTopicMastery,
  computeTopicMasteryFromData,
  computeTopicMasteryForStudent,
  syncTopicMastery,
  determineAdaptiveDifficulty,
  listStudentActivities,
  getStudentOverview,
  getStudentDashboard,
  getTeacherDashboard,
  buildTeacherCsvExport,
};
