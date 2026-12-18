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
  mapWithConcurrency,
  parseFilterDate,
  parseAnalyticsFilters,
  computeStudyConsistency,
  buildActivityTrendSeries,
  buildQuizAnalytics,
  classifySampleConfidence,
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

    const avgQuizScore =
      courseAttempts.length > 0
        ? Math.round(
            courseAttempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) /
              courseAttempts.length
          )
        : 0;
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
        avgQuizScore,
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

  const overallAvgQuizScore =
    allAttempts.length > 0
      ? Math.round(
          allAttempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) /
            allAttempts.length
        )
      : 0;

  return {
    studentId: user.id,
    totalCoursesEnrolled: courses.length,
    overallCompletionPercent:
      totalTopics > 0 ? Math.round((totalCompletedTopics / totalTopics) * 100) : 0,
    totalCompletedTopics,
    totalTopics,
    overallAvgQuizScore,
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
  const overallProgress = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;

  const avgQuizScore =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) / attempts.length
        )
      : 0;

  const weakAreas = topicMastery.filter((t) => t.classification === "weak");
  const strongAreas = topicMastery.filter((t) => t.classification === "strong");

  const scoreTrend = attempts.map((a, idx) => ({
    attemptNumber: idx + 1,
    attemptId: a.id,
    topicId: a.topicId,
    topicTitle: topicTitleMap.get(a.topicId) || a.topicId,
    difficulty: a.difficulty || "medium",
    scorePercent: a.scorePercent,
    submittedAt: a.submittedAt,
  }));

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
    availableTopics: fullTopics.map((t) => ({
      topicId: t.id,
      title: t.title,
      unitTitle: t.unitTitle,
    })),
    totalCoursesEnrolled: studentEnrolments.length,
    overallProgress,
    completedTopics,
    topicsInProgressCount,
    topicsNotStartedCount,
    totalTopics,
    avgQuizScore,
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
    weakAreas,
    strongAreas,
    scoreTrend,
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

  const classAverage =
    attempts.length > 0
      ? Math.round(
          attempts.reduce((sum, a) => sum + (Number(a.scorePercent) || 0), 0) / attempts.length
        )
      : 0;

  const scoreDistribution = {
    "0-39": 0,
    "40-59": 0,
    "60-79": 0,
    "80-100": 0,
  };
  const classTrendMap = new Map();
  const attemptsByTopic = new Map();
  const attemptsByStudent = new Map();
  for (const a of attempts) {
    const sc = Number(a.scorePercent) || 0;
    if (sc < 40) scoreDistribution["0-39"] += 1;
    else if (sc < 60) scoreDistribution["40-59"] += 1;
    else if (sc < 80) scoreDistribution["60-79"] += 1;
    else scoreDistribution["80-100"] += 1;

    if (a.submittedAt) {
      const dateKey = new Date(a.submittedAt).toISOString().slice(0, 10);
      if (!classTrendMap.has(dateKey)) {
        classTrendMap.set(dateKey, { date: dateKey, sum: 0, attemptsCount: 0 });
      }
      const bucket = classTrendMap.get(dateKey);
      bucket.sum += sc;
      bucket.attemptsCount += 1;
    }

    if (a.topicId) {
      if (!attemptsByTopic.has(a.topicId)) attemptsByTopic.set(a.topicId, []);
      attemptsByTopic.get(a.topicId).push(a);
    }
    if (a.studentId) {
      if (!attemptsByStudent.has(a.studentId)) attemptsByStudent.set(a.studentId, []);
      attemptsByStudent.get(a.studentId).push(a);
    }
  }
  const classTrendSeries = [...classTrendMap.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((b) => ({
      date: b.date,
      label: b.date.slice(5),
      averageScore: Math.round(b.sum / b.attemptsCount),
      attemptsCount: b.attemptsCount,
    }));

  const doubtsByTopic = new Map();
  const readsByTopic = new Map();
  const readsByMaterial = new Map();
  const activitiesByStudent = new Map();
  for (const act of activities) {
    if (act.topicId) {
      if (act.type === "AI_DOUBT") {
        doubtsByTopic.set(act.topicId, (doubtsByTopic.get(act.topicId) || 0) + 1);
      } else if (act.type === "MATERIAL_READ") {
        readsByTopic.set(act.topicId, (readsByTopic.get(act.topicId) || 0) + 1);
      }
    }
    if (act.type === "MATERIAL_READ" && act.materialId) {
      if (!readsByMaterial.has(act.materialId)) readsByMaterial.set(act.materialId, []);
      readsByMaterial.get(act.materialId).push(act);
    }
    if (act.studentId) {
      if (!activitiesByStudent.has(act.studentId)) activitiesByStudent.set(act.studentId, []);
      activitiesByStudent.get(act.studentId).push(act);
    }
  }

  const topicPerformance = activeTopics.map((topic) => {
    const topicAttempts = attemptsByTopic.get(topic.id) || [];
    const distinctStudents = new Set();
    let scoreSum = 0;
    let lowCount = 0;
    for (const a of topicAttempts) {
      distinctStudents.add(a.studentId);
      scoreSum += Number(a.scorePercent) || 0;
      if (a.scorePercent < 60) lowCount += 1;
    }
    const avgScore =
      topicAttempts.length > 0 ? Math.round(scoreSum / topicAttempts.length) : null;
    const lowRatio = topicAttempts.length > 0 ? lowCount / topicAttempts.length : 0;
    const doubtCount = doubtsByTopic.get(topic.id) || 0;
    const readCount = readsByTopic.get(topic.id) || 0;
    const sampleConfidence = classifySampleConfidence(
      topicAttempts.length,
      distinctStudents.size
    );

    return {
      topicId: topic.id,
      topicTitle: topic.title,
      unitTitle: topic.unitTitle,
      attemptsCount: topicAttempts.length,
      distinctStudentsCount: distinctStudents.size,
      averageScore: avgScore,
      lowScorePercent: Math.round(lowRatio * 100),
      struggling: topicAttempts.length > 0 && lowRatio >= 0.4,
      sampleConfidence,
      doubtCount,
      readCount,
    };
  });

  const strugglingTopics = topicPerformance.filter((t) => t.struggling);

  const difficultyGaps = topicPerformance.map((t) => {
    let severity = "normal";
    if (t.attemptsCount > 0 && (t.lowScorePercent >= 60 || (t.averageScore !== null && t.averageScore < 45))) {
      severity = "high";
    } else if (t.struggling || (t.averageScore !== null && t.averageScore < 60)) {
      severity = "moderate";
    } else if (t.doubtCount >= 3) {
      severity = "watch";
    }

    const measuredFacts = `${t.attemptsCount} attempt(s) across ${t.distinctStudentsCount} student(s); avg score ${
      t.averageScore === null ? "N/A" : `${t.averageScore}%`
    }; ${t.lowScorePercent}% below 60%; ${t.doubtCount} AI doubt(s); ${t.readCount} read(s).`;

    let inferredInsight = "No performance gaps detected yet in this topic.";
    if (t.attemptsCount === 0 && t.doubtCount > 0) {
      inferredInsight =
        "[Low sample] Students are asking AI doubts without completed quiz attempts; add formative practice.";
    } else if (t.sampleConfidence === "low_sample" && t.struggling) {
      inferredInsight =
        "[Low sample] Below 60% score rate observed, but sample size (< 3 attempts or < 2 students) is too small to generalize class-wide.";
    } else if (severity === "high") {
      inferredInsight =
        "Class-wide difficulty signal: high low-score ratio and doubts suggest reviewing core explanations and prerequisites.";
    } else if (severity === "moderate") {
      inferredInsight =
        "Moderate difficulty signal: consider reinforcing worked examples or targeting weak sub-concepts.";
    } else if (severity === "watch") {
      inferredInsight =
        "Elevated AI doubt volume despite passing scores; clarify common misconceptions in lecture notes.";
    }

    return {
      ...t,
      severity,
      measuredFacts,
      inferredInsight,
    };
  });

  const studentPerformanceTable = scopedEnrolments
    .map((enr) => {
      const student = userMap.get(enr.studentId) || null;
      const studentAttempts = attemptsByStudent.get(enr.studentId) || [];
      const studentActivities = activitiesByStudent.get(enr.studentId) || [];
      const mastery = computeTopicMasteryFromData(activeTopics, studentAttempts, studentActivities);
      const weakTopics = mastery.filter((m) => m.classification === "weak");
      const strongTopics = mastery.filter((m) => m.classification === "strong");
      const completedTopics = mastery.filter((m) => m.completed).length;
      const overallMastery =
        mastery.length > 0
          ? Math.round(mastery.reduce((s, m) => s + m.masteryScore, 0) / mastery.length)
          : 0;
      const avgScore =
        studentAttempts.length > 0
          ? Math.round(
              studentAttempts.reduce((s, a) => s + (Number(a.scorePercent) || 0), 0) /
                studentAttempts.length
            )
          : 0;
      const consistency = computeStudyConsistency(studentAttempts, studentActivities);
      const needsAttention = weakTopics.length > 0 || (avgScore > 0 && avgScore < 60);

      return {
        studentId: enr.studentId,
        studentName: student ? student.name : enr.studentId,
        studentEmail: student ? student.email : "",
        avgScore,
        overallMastery,
        attemptsCount: studentAttempts.length,
        activitiesCount: studentActivities.length,
        completedTopics,
        weakTopicCount: weakTopics.length,
        weakTopicTitles: weakTopics.map((w) => w.topicTitle),
        strongTopicCount: strongTopics.length,
        lastActiveAt: consistency.lastActiveAt,
        needsAttention,
      };
    })
    .sort((a, b) => b.weakTopicCount - a.weakTopicCount || a.avgScore - b.avgScore);

  const studentsNeedingAttention = studentPerformanceTable
    .filter((s) => s.needsAttention)
    .map((s) => ({
      studentId: s.studentId,
      studentName: s.studentName,
      studentEmail: s.studentEmail,
      avgScore: s.avgScore,
      weakTopicCount: s.weakTopicCount,
      weakTopicTitles: s.weakTopicTitles,
    }));

  const activeStudentsCount = studentPerformanceTable.filter(
    (s) => s.attemptsCount > 0 || s.activitiesCount > 0
  ).length;
  const studentsWithQuiz = studentPerformanceTable.filter((s) => s.attemptsCount > 0).length;
  const quizParticipationPercent =
    scopedEnrolments.length > 0
      ? Math.round((studentsWithQuiz / scopedEnrolments.length) * 100)
      : 0;
  const classMasteryAverage =
    studentPerformanceTable.length > 0
      ? Math.round(
          studentPerformanceTable.reduce((sum, s) => sum + s.overallMastery, 0) /
            studentPerformanceTable.length
        )
      : 0;

  const topicPerfMap = new Map(topicPerformance.map((tp) => [tp.topicId, tp]));
  const materialEffectiveness = scopedMaterials.map((mat) => {
    const reads = readsByMaterial.get(mat.id) || [];
    const uniqueReaders = new Set(reads.map((r) => r.studentId));
    const linkedTopic = topicPerfMap.get(mat.topicId) || null;
    return {
      materialId: mat.id,
      title: mat.title,
      topicId: mat.topicId || null,
      topicTitle: linkedTopic ? linkedTopic.topicTitle : mat.topicId || "Unassigned",
      status: mat.status,
      readsCount: reads.length,
      uniqueReadersCount: uniqueReaders.size,
      doubtCountOnTopic: linkedTopic ? linkedTopic.doubtCount : 0,
      topicAverageScore: linkedTopic ? linkedTopic.averageScore : null,
    };
  });

  const mostAskedDoubts = topicPerformance
    .filter((t) => t.doubtCount > 0)
    .sort((a, b) => b.doubtCount - a.doubtCount)
    .map((t) => ({
      topicId: t.topicId,
      topicTitle: t.topicTitle,
      doubtCount: t.doubtCount,
    }));

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    appliedFilters: {
      topicId: filters.topicId,
      studentId: filters.studentId,
      fromDate: filters.fromDate ? filters.fromDate.toISOString() : null,
      toDate: filters.toDate ? filters.toDate.toISOString() : null,
    },
    availableTopics: fullTopics.map((t) => ({
      topicId: t.id,
      title: t.title,
      unitTitle: t.unitTitle,
    })),
    availableStudents: enrolments.map((enr) => {
      const u = userMap.get(enr.studentId);
      return {
        studentId: enr.studentId,
        studentName: u ? u.name : enr.studentId,
        studentEmail: u ? u.email : "",
      };
    }),
    enrolledStudents: enrolments.length,
    activeStudentsCount,
    lowMasteryStudentsCount: studentsNeedingAttention.length,
    quizParticipationPercent,
    classMasteryAverage,
    totalAttempts: attempts.length,
    classAverage,
    scoreDistribution,
    classTrendSeries,
    topicPerformance,
    difficultyGaps,
    strugglingTopics,
    studentsNeedingAttention,
    studentPerformanceTable,
    materialEffectiveness,
    mostAskedDoubts,
  };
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
