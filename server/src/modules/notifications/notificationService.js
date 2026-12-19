// server/src/modules/notifications/notificationService.js
// Layer 3: Reminder and Alert domain service (FR-20, FR-23, SG-12)

const crypto = require("crypto");
const { NotFoundError } = require("../../models/domainErrors");

const DEFAULT_REMINDER_COOLDOWN_HOURS =
  Math.max(1, Number(process.env.REMINDER_COOLDOWN_HOURS) || 24);
const DEFAULT_STALE_TOPIC_DAYS =
  Math.max(1, Number(process.env.REMINDER_STALE_DAYS) || 7);
const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function buildReminderWindowKey(cooldownHours = DEFAULT_REMINDER_COOLDOWN_HOURS, nowMs = Date.now()) {
  const effectiveHours = Math.max(1, Number(cooldownHours) || DEFAULT_REMINDER_COOLDOWN_HOURS);
  const bucket = Math.floor(nowMs / (effectiveHours * MS_PER_HOUR));
  return `w${bucket}-${effectiveHours}h`;
}

function buildRevisionDedupKey({
  studentId,
  courseId,
  topicId,
  cooldownHours = DEFAULT_REMINDER_COOLDOWN_HOURS,
  nowMs = Date.now(),
}) {
  return `REVISION:${studentId}:${courseId}:${topicId}:${buildReminderWindowKey(
    cooldownHours,
    nowMs
  )}`;
}

async function listNotificationsForUser(user, repos) {
  const items = await repos.notifications.listByUser(user.id);
  return [...items].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

async function markAsRead(notificationId, user, repos) {
  const updated = await repos.notifications.markRead(notificationId, user.id);
  if (!updated) {
    throw new NotFoundError("Notification not found");
  }
  return updated;
}

async function markAllAsRead(user, repos) {
  if (typeof repos.notifications.markAllRead === "function") {
    return repos.notifications.markAllRead(user.id);
  }
  const items = await repos.notifications.listByUser(user.id);
  let updatedCount = 0;
  for (const item of items) {
    if (!item.read) {
      await repos.notifications.markRead(item.id, user.id);
      updatedCount += 1;
    }
  }
  return { updatedCount };
}

function buildNotificationPayload(
  {
    userId,
    courseId,
    topicId = null,
    type = "REVISION_REMINDER",
    title,
    message,
    dedupKey = null,
    actionTarget = null,
    cooldownUntil = null,
    createdAt = new Date().toISOString(),
  },
  repos
) {
  return {
    ...(repos.driver === "mongo" ? {} : { id: `notif-${crypto.randomUUID()}` }),
    userId,
    courseId,
    ...(topicId ? { topicId: String(topicId) } : {}),
    type,
    title,
    message,
    read: false,
    ...(dedupKey ? { dedupKey: String(dedupKey) } : {}),
    ...(actionTarget ? { actionTarget } : {}),
    ...(cooldownUntil ? { cooldownUntil } : {}),
    createdAt,
  };
}

async function createNotification(input, repos) {
  const payload = buildNotificationPayload(input, repos);
  if (input.dedupKey && typeof repos.notifications.createIdempotent === "function") {
    const res = await repos.notifications.createIdempotent(payload);
    return res.notification;
  }
  return repos.notifications.create(payload);
}

async function createRevisionReminder(
  {
    studentId,
    courseId,
    courseTitle = "",
    topicId,
    topicTitle = "",
    masteryScore = 0,
    recommendedDifficulty = "easy",
    materialId = null,
    reason = null,
    cooldownHours = DEFAULT_REMINDER_COOLDOWN_HOURS,
    nowMs = Date.now(),
    preverifiedStudent = false,
    preverifiedEnrolled = false,
  },
  repos
) {
  if (!studentId || !courseId || !topicId) {
    return { created: false, skippedReason: "MISSING_IDENTIFIERS", notification: null };
  }

  // Verify user is an active Student enrolled in this course
  if (!preverifiedStudent && repos.users && typeof repos.users.findById === "function") {
    const targetUser = await repos.users.findById(studentId);
    if (!targetUser || targetUser.role !== "Student" || targetUser.active === false) {
      return { created: false, skippedReason: "NOT_ACTIVE_STUDENT", notification: null };
    }
  }

  if (!preverifiedEnrolled && repos.enrolments && typeof repos.enrolments.isEnrolled === "function") {
    const enrolled = await repos.enrolments.isEnrolled(courseId, studentId);
    if (!enrolled) {
      return { created: false, skippedReason: "NOT_ENROLLED", notification: null };
    }
  }

  const effectiveHours = Math.max(1, Number(cooldownHours) || DEFAULT_REMINDER_COOLDOWN_HOURS);
  const dedupKey = buildRevisionDedupKey({
    studentId,
    courseId,
    topicId,
    cooldownHours: effectiveHours,
    nowMs,
  });
  const cooldownUntil = new Date(nowMs + effectiveHours * MS_PER_HOUR).toISOString();
  const displayTopic = topicTitle || topicId;
  const labelCourse = courseTitle ? ` (${courseTitle})` : "";

  const actionTarget = {
    tab: materialId ? "materials" : "quizzes",
    courseId,
    topicId,
    ...(materialId ? { materialId } : {}),
    difficulty: recommendedDifficulty,
    retryMissedOnly: true,
    suggestedPrompt: `Explain key concepts of ${displayTopic} with a simple example.`,
  };

  const payload = buildNotificationPayload(
    {
      userId: studentId,
      courseId,
      topicId,
      type: "REVISION_REMINDER",
      title: `Revision Reminder: ${displayTopic}${labelCourse}`,
      message:
        reason ||
        `Your mastery in ${displayTopic} is ${masteryScore}%. Review the topic material or take a ${recommendedDifficulty} practice quiz.`,
      dedupKey,
      actionTarget,
      cooldownUntil,
      createdAt: new Date(nowMs).toISOString(),
    },
    repos
  );

  if (typeof repos.notifications.createIdempotent === "function") {
    return repos.notifications.createIdempotent(payload);
  }
  const created = await repos.notifications.create(payload);
  return { created: true, notification: created };
}

async function generateOverdueRevisionRemindersForCourse(
  courseId,
  repos,
  {
    staleDays = DEFAULT_STALE_TOPIC_DAYS,
    cooldownHours = DEFAULT_REMINDER_COOLDOWN_HOURS,
    nowMs = Date.now(),
    concurrency = 5,
  } = {}
) {
  const analyticsService = require("../analytics/analyticsService");
  const course = await repos.courses.findById(courseId);
  if (!course) return { checkedStudents: 0, createdCount: 0 };

  const enrolments = await repos.enrolments.listByCourse(courseId);
  if (enrolments.length === 0) {
    return { checkedStudents: 0, createdCount: 0 };
  }

  const studentIds = [...new Set(enrolments.map((e) => e.studentId).filter(Boolean))];
  const hasBatchUsers = repos.users && typeof repos.users.findByIds === "function";
  const hasBatchAttempts = repos.attempts && typeof repos.attempts.listByCourse === "function";
  const hasBatchActivities = repos.activities && typeof repos.activities.listByCourse === "function";

  const [materials, batchUsers, batchAttempts, batchActivities] = await Promise.all([
    repos.materials && typeof repos.materials.listByCourse === "function"
      ? repos.materials.listByCourse(courseId, { includeHidden: false })
      : Promise.resolve([]),
    hasBatchUsers ? repos.users.findByIds(studentIds) : Promise.resolve(null),
    hasBatchAttempts
      ? repos.attempts.listByCourse(courseId, { includeAnswers: false })
      : Promise.resolve(null),
    hasBatchActivities ? repos.activities.listByCourse(courseId) : Promise.resolve(null),
  ]);

  const userMap = Array.isArray(batchUsers)
    ? new Map(batchUsers.filter(Boolean).map((u) => [u.id, u]))
    : null;
  const attemptsByStudent = new Map();
  if (Array.isArray(batchAttempts)) {
    for (const a of batchAttempts) {
      if (!attemptsByStudent.has(a.studentId)) attemptsByStudent.set(a.studentId, []);
      attemptsByStudent.get(a.studentId).push(a);
    }
  }
  const activitiesByStudent = new Map();
  if (Array.isArray(batchActivities)) {
    for (const act of batchActivities) {
      if (!activitiesByStudent.has(act.studentId)) activitiesByStudent.set(act.studentId, []);
      activitiesByStudent.get(act.studentId).push(act);
    }
  }

  const indexedMatByTopic = new Map();
  for (const m of materials) {
    if (m.topicId && m.status === "INDEXED" && !indexedMatByTopic.has(m.topicId)) {
      indexedMatByTopic.set(m.topicId, m);
    }
  }

  const flatTopics = analyticsService.flattenCourseTopics(course);
  const staleCutoffMs = nowMs - Math.max(1, Number(staleDays) || DEFAULT_STALE_TOPIC_DAYS) * MS_PER_DAY;
  let createdCount = 0;

  await analyticsService.mapWithConcurrency(enrolments, concurrency, async (enr) => {
    let studentPreverified = false;
    if (userMap) {
      const targetUser = userMap.get(enr.studentId);
      if (!targetUser || targetUser.role !== "Student" || targetUser.active === false) {
        return;
      }
      studentPreverified = true;
    }

    const studentAttempts = Array.isArray(batchAttempts)
      ? attemptsByStudent.get(enr.studentId) || []
      : await repos.attempts.listByStudentAndCourse(enr.studentId, courseId, {
          includeAnswers: false,
        });
    const studentActivities = Array.isArray(batchActivities)
      ? activitiesByStudent.get(enr.studentId) || []
      : await repos.activities.listByStudentAndCourse(enr.studentId, courseId);

    const masteryList = analyticsService.computeTopicMasteryFromData(
      flatTopics,
      studentAttempts,
      studentActivities,
      { now: nowMs }
    );

    for (const item of masteryList) {
      if (item.classification !== "weak") continue;
      const lastMs = item.lastActivityAt ? new Date(item.lastActivityAt).getTime() : 0;
      const isOverdue = !lastMs || lastMs <= staleCutoffMs;
      if (!isOverdue) continue;

      const mat = indexedMatByTopic.get(item.topicId) || null;
      const adaptive = await analyticsService.determineAdaptiveDifficulty(
        {
          courseId,
          topicId: item.topicId,
          studentId: enr.studentId,
          preloadedAttempts: studentAttempts,
        },
        repos
      );
      const res = await createRevisionReminder(
        {
          studentId: enr.studentId,
          courseId,
          courseTitle: course.code || course.title,
          topicId: item.topicId,
          topicTitle: item.topicTitle,
          masteryScore: item.masteryScore,
          recommendedDifficulty: adaptive.difficulty,
          materialId: mat ? mat.id : null,
          reason: `Weak mastery (${item.masteryScore}%) in ${item.topicTitle} needs scheduled revision.`,
          cooldownHours,
          nowMs,
          preverifiedStudent: studentPreverified,
          preverifiedEnrolled: true,
        },
        repos
      );
      if (res && res.created) createdCount += 1;
    }
  });

  return { checkedStudents: enrolments.length, createdCount };
}

async function runRevisionReminderSweep(reposOrAdapters, options = {}) {
  const repos =
    reposOrAdapters && reposOrAdapters.repos ? reposOrAdapters.repos : reposOrAdapters;
  const courses = await repos.courses.listAll();
  let totalChecked = 0;
  let totalCreated = 0;
  for (const course of courses) {
    const res = await generateOverdueRevisionRemindersForCourse(course.id, repos, options);
    totalChecked += res.checkedStudents;
    totalCreated += res.createdCount;
  }
  return { coursesScanned: courses.length, checkedStudents: totalChecked, createdCount: totalCreated };
}

module.exports = {
  DEFAULT_REMINDER_COOLDOWN_HOURS,
  DEFAULT_STALE_TOPIC_DAYS,
  buildReminderWindowKey,
  buildRevisionDedupKey,
  listNotificationsForUser,
  markAsRead,
  markAllAsRead,
  createNotification,
  createRevisionReminder,
  generateOverdueRevisionRemindersForCourse,
  runRevisionReminderSweep,
};

