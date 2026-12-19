// server/src/modules/analytics/teacherAnalytics.js
// Layer 3: Pure Teacher Class Analytics & Performance Gap Aggregations (FR-21 to FR-23, SG-12, SG-13)

const {
  averageScorePercent,
  formatAvailableTopics,
  computeStudyConsistency,
  classifySampleConfidence,
} = require("./analyticsMetrics");
const { computeTopicMasteryFromData } = require("./masteryCalculator");

function bucketAttemptsAndTrends(attempts = []) {
  const scoreDistribution = { "0-39": 0, "40-59": 0, "60-79": 0, "80-100": 0 };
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

  return { scoreDistribution, classTrendSeries, attemptsByTopic, attemptsByStudent };
}

function groupActivitiesForClass(activities = []) {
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

  return { doubtsByTopic, readsByTopic, readsByMaterial, activitiesByStudent };
}

function buildTopicPerformanceAndGaps(activeTopics, attemptsByTopic, doubtsByTopic, readsByTopic) {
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
    const averageScore =
      topicAttempts.length > 0 ? Math.round(scoreSum / topicAttempts.length) : null;
    const lowRatio = topicAttempts.length > 0 ? lowCount / topicAttempts.length : 0;
    const doubtCount = doubtsByTopic.get(topic.id) || 0;
    const readCount = readsByTopic.get(topic.id) || 0;

    return {
      topicId: topic.id,
      topicTitle: topic.title,
      unitTitle: topic.unitTitle,
      attemptsCount: topicAttempts.length,
      distinctStudentsCount: distinctStudents.size,
      averageScore,
      lowScorePercent: Math.round(lowRatio * 100),
      struggling: topicAttempts.length > 0 && lowRatio >= 0.4,
      sampleConfidence: classifySampleConfidence(topicAttempts.length, distinctStudents.size),
      doubtCount,
      readCount,
    };
  });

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

    return { ...t, severity, measuredFacts, inferredInsight };
  });

  return {
    topicPerformance,
    strugglingTopics: topicPerformance.filter((t) => t.struggling),
    difficultyGaps,
  };
}

function buildStudentPerformanceTable(
  scopedEnrolments,
  userMap,
  activeTopics,
  attemptsByStudent,
  activitiesByStudent
) {
  return scopedEnrolments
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
      const avgScore = averageScorePercent(studentAttempts);
      const consistency = computeStudyConsistency(studentAttempts, studentActivities);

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
        needsAttention: weakTopics.length > 0 || (avgScore > 0 && avgScore < 60),
      };
    })
    .sort((a, b) => b.weakTopicCount - a.weakTopicCount || a.avgScore - b.avgScore);
}

function buildTeacherDashboardPayload({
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
}) {
  const { scoreDistribution, classTrendSeries, attemptsByTopic, attemptsByStudent } =
    bucketAttemptsAndTrends(attempts);
  const { doubtsByTopic, readsByTopic, readsByMaterial, activitiesByStudent } =
    groupActivitiesForClass(activities);
  const { topicPerformance, strugglingTopics, difficultyGaps } = buildTopicPerformanceAndGaps(
    activeTopics,
    attemptsByTopic,
    doubtsByTopic,
    readsByTopic
  );

  const studentPerformanceTable = buildStudentPerformanceTable(
    scopedEnrolments,
    userMap,
    activeTopics,
    attemptsByStudent,
    activitiesByStudent
  );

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
    availableTopics: formatAvailableTopics(fullTopics),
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
    classAverage: averageScorePercent(attempts),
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

module.exports = { buildTeacherDashboardPayload };
