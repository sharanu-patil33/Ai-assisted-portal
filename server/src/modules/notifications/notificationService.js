// server/src/modules/notifications/notificationService.js
// Layer 3: Reminder and Alert domain service (FR-20, FR-23, SG-12)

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

async function createNotification(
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
  },
  repos
) {
  const payload = {
    ...(repos.driver === "mongo"
      ? {}
      : { id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}` }),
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
    createdAt: new Date().toISOString(),
  };

  if (dedupKey && typeof repos.notifications.createIdempotent === "function") {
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
  },
  repos
) {
  if (!studentId || !courseId || !topicId) {
    return { created: false, skippedReason: "MISSING_IDENTIFIERS", notification: null };
  }

  // Verify user is an active Student enrolled in this course
  if (repos.users && typeof repos.users.findById === "function") {
    const targetUser = await repos.users.findById(studentId);
    if (!targetUser || targetUser.role !== "Student" || targetUser.active === false) {
      return { created: false, skippedReason: "NOT_ACTIVE_STUDENT", notification: null };
    }
  }

  if (repos.enrolments && typeof repos.enrolments.isEnrolled === "function") {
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

  const payload = {
    ...(repos.driver === "mongo"
      ? {}
      : { id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}` }),
    userId: studentId,
    courseId,
    topicId: String(topicId),
    type: "REVISION_REMINDER",
    title: `Revision Reminder: ${displayTopic}${labelCourse}`,
    message:
      reason ||
      `Your mastery in ${displayTopic} is ${masteryScore}%. Review the topic material or take a ${recommendedDifficulty} practice quiz.`,
    read: false,
    dedupKey,
    actionTarget,
    cooldownUntil,
    createdAt: new Date(nowMs).toISOString(),
  };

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
  } = {}
) {
  const analyticsService = require("../analytics/analyticsService");
  const course = await repos.courses.findById(courseId);
  if (!course) return { checkedStudents: 0, createdCount: 0 };

  const enrolments = await repos.enrolments.listByCourse(courseId);
  const materials = await repos.materials.listByCourse(courseId, { includeHidden: false });
  const staleCutoffMs = nowMs - Math.max(1, Number(staleDays) || DEFAULT_STALE_TOPIC_DAYS) * MS_PER_DAY;
  let createdCount = 0;

  for (const enr of enrolments) {
    const masteryList = await analyticsService.computeTopicMasteryForStudent(
      course,
      enr.studentId,
      repos,
      { now: nowMs }
    );
    for (const item of masteryList) {
      if (item.classification !== "weak") continue;
      const lastMs = item.lastActivityAt ? new Date(item.lastActivityAt).getTime() : 0;
      const isOverdue = !lastMs || lastMs <= staleCutoffMs;
      if (!isOverdue) continue;

      const mat =
        materials.find((m) => m.topicId === item.topicId && m.status === "INDEXED") || null;
      const adaptive = await analyticsService.determineAdaptiveDifficulty(
        { courseId, topicId: item.topicId, studentId: enr.studentId },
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
        },
        repos
      );
      if (res && res.created) createdCount += 1;
    }
  }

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

