// server/src/modules/auth/authService.js
// Layer 3: Identity, Access & Session Revocation Domain Service (FR-01, FR-02, SEC-01, SEC-02, SEC-08, ADR-015)

const crypto = require("crypto");
const { hashPassword, verifyPassword } = require("../../config/cryptoUtil");
const {
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
  StudentNotFoundError,
  TeacherNotFoundError,
} = require("../../models/domainErrors");

const ALLOWED_ROLES = new Set(["Student", "Teacher", "Admin"]);
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MIN_AUTH_SECRET_LENGTH = 32;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let ephemeralTestSecret = null;

function resolveTokenSecret(env = process.env) {
  const configured = env.AUTH_SECRET;
  if (typeof configured === "string" && configured.length > 0) {
    if (configured.length < MIN_AUTH_SECRET_LENGTH) {
      throw new Error(
        `AUTH_SECRET must be at least ${MIN_AUTH_SECRET_LENGTH} characters long`
      );
    }
    return configured;
  }

  const isTestRuntime =
    env.NODE_ENV === "test" || Boolean(env.NODE_TEST_CONTEXT);
  if (isTestRuntime) {
    if (!ephemeralTestSecret) {
      ephemeralTestSecret = crypto.randomBytes(32).toString("hex");
    }
    return ephemeralTestSecret;
  }

  throw new Error(
    `AUTH_SECRET environment variable (minimum ${MIN_AUTH_SECRET_LENGTH} characters) is required`
  );
}

function validateAuthConfig(env = process.env) {
  resolveTokenSecret(env);
  return true;
}

function validatePasswordStrength(password) {
  if (typeof password !== "string" || password.length < 8) {
    throw new ValidationError("Password must be at least 8 characters long");
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new ValidationError(
      "Password must include at least one letter and one number"
    );
  }
}

async function createAuditEntry(repos, { action, actorId = null, targetId = null, details = {} }) {
  if (!repos || !repos.auditLogs) return;
  await repos.auditLogs.create({
    ...(repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
    action,
    actorId,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
}

function signToken(user, secretOverride = null) {
  const secret = secretOverride || resolveTokenSecret();
  const payload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    ver: Number(user.tokenVersion) || 1,
    jti: crypto.randomUUID(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyToken(token, secretOverride = null) {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    throw new AuthenticationError(
      "Please sign in to continue.",
      null,
      "AUTHENTICATION_REQUIRED"
    );
  }
  const secret = secretOverride || resolveTokenSecret();
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) {
    throw new AuthenticationError(
      "Please sign in to continue.",
      null,
      "AUTHENTICATION_REQUIRED"
    );
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new AuthenticationError(
      "Your session is invalid. Please log in again.",
      null,
      "SESSION_INVALID"
    );
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch (_err) {
    throw new AuthenticationError(
      "Your session is invalid. Please log in again.",
      null,
      "SESSION_INVALID"
    );
  }

  if (!payload || typeof payload.exp !== "number" || Date.now() > payload.exp) {
    throw new AuthenticationError(
      "Your session has expired. Please log in again.",
      null,
      "SESSION_EXPIRED"
    );
  }
  return payload;
}

function sanitizeUser(user) {
  const { passwordHash, ...safe } = user;
  return safe;
}

async function authenticateSession(token, repos, secretOverride = null) {
  const payload = verifyToken(token, secretOverride);
  const user = await repos.users.findById(payload.sub);
  if (!user || user.active === false) {
    throw new AuthenticationError(
      "Your account is currently unavailable. Please contact an administrator.",
      null,
      "ACCOUNT_UNAVAILABLE"
    );
  }
  const currentVersion = Number(user.tokenVersion) || 1;
  const tokenVer = Number(payload.ver) || 1;
  if (tokenVer !== currentVersion) {
    throw new AuthenticationError(
      "Your session has expired. Please log in again.",
      null,
      "SESSION_EXPIRED"
    );
  }
  return sanitizeUser(user);
}

async function registerUser({ name, email, password, role = "Student" }, repos) {
  const requestedRole = role === undefined || role === null ? "Student" : String(role).trim();
  if (requestedRole !== "Student") {
    await createAuditEntry(repos, {
      action: "ROLE_ESCALATION_BLOCKED",
      actorId: null,
      targetId: typeof email === "string" ? email.trim().toLowerCase() : null,
      details: { requestedRole },
    });
    throw new AuthorizationError(
      "Public self-registration is restricted to Student accounts"
    );
  }

  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new ValidationError("Name must be at least 2 characters");
  }
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
    throw new ValidationError("A valid email address is required");
  }
  validatePasswordStrength(password);

  const existing = await repos.users.findByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const user = await repos.users.create({
    ...(repos.driver === "mongo" ? {} : { id: `u-student-${crypto.randomUUID()}` }),
    name: name.trim(),
    email: normalizedEmail,
    role: "Student",
    passwordHash: hashPassword(password),
    active: true,
    tokenVersion: 1,
    createdAt: new Date().toISOString(),
  });

  await createAuditEntry(repos, {
    action: "USER_REGISTERED",
    actorId: user.id,
    targetId: user.id,
    details: { role: user.role },
  });

  const token = signToken(user);
  return { user: sanitizeUser(user), token };
}

async function createUserByAdmin({ name, email, password, role = "Teacher" }, actor, repos) {
  if (!actor || actor.role !== "Admin") {
    throw new AuthorizationError("Only administrators can provision user accounts");
  }
  if (!name || typeof name !== "string" || name.trim().length < 2) {
    throw new ValidationError("Name must be at least 2 characters");
  }
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail || !EMAIL_RE.test(normalizedEmail)) {
    throw new ValidationError("A valid email address is required");
  }
  validatePasswordStrength(password);
  if (!ALLOWED_ROLES.has(role)) {
    throw new ValidationError('Role must be "Student", "Teacher", or "Admin"');
  }

  const existing = await repos.users.findByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const user = await repos.users.create({
    ...(repos.driver === "mongo" ? {} : { id: `u-${role.toLowerCase()}-${crypto.randomUUID()}` }),
    name: name.trim(),
    email: normalizedEmail,
    role,
    passwordHash: hashPassword(password),
    active: true,
    tokenVersion: 1,
    createdAt: new Date().toISOString(),
  });

  await createAuditEntry(repos, {
    action: "USER_PROVISIONED_BY_ADMIN",
    actorId: actor.id,
    targetId: user.id,
    details: { role: user.role, email: user.email },
  });

  return sanitizeUser(user);
}

async function loginUser({ email, password }, repos) {
  if (!email || !password) {
    throw new ValidationError("Email and password are required");
  }
  const normalizedEmail = String(email).trim().toLowerCase();
  const user =
    typeof repos.users.findForAuthenticationByEmail === "function"
      ? await repos.users.findForAuthenticationByEmail(normalizedEmail)
      : await repos.users.findByEmail(normalizedEmail);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    await createAuditEntry(repos, {
      action: "LOGIN_FAILED",
      actorId: user ? user.id : null,
      targetId: normalizedEmail,
      details: { reason: "INVALID_CREDENTIALS" },
    });
    throw new AuthenticationError("Invalid email or password.", null, "INVALID_CREDENTIALS");
  }
  if (user.active === false) {
    await createAuditEntry(repos, {
      action: "LOGIN_DENIED_INACTIVE",
      actorId: user.id,
      targetId: user.id,
      details: { role: user.role },
    });
    throw new AuthorizationError(
      "Your account is currently unavailable. Please contact an administrator.",
      null,
      "ACCOUNT_UNAVAILABLE"
    );
  }
  await createAuditEntry(repos, {
    action: "LOGIN_SUCCEEDED",
    actorId: user.id,
    targetId: user.id,
    details: { role: user.role },
  });
  const token = signToken(user);
  return { user: sanitizeUser(user), token };
}

async function logoutUser(actor, repos) {
  if (!actor || !actor.id) {
    throw new AuthenticationError("Authentication required");
  }
  const user = await repos.users.findById(actor.id);
  if (!user) {
    throw new NotFoundError("User not found");
  }
  const nextVersion = (Number(user.tokenVersion) || 1) + 1;
  await repos.users.update(user.id, { tokenVersion: nextVersion });
  await createAuditEntry(repos, {
    action: "USER_LOGGED_OUT",
    actorId: user.id,
    targetId: user.id,
    details: { tokenVersion: nextVersion },
  });
  return { loggedOut: true };
}

async function listUsers(actor, repos) {
  if (!actor || actor.role !== "Admin") {
    throw new AuthorizationError("Only administrators can list platform users");
  }
  return repos.users.listAll();
}

async function updateUserAdmin(userId, { role, active }, actor, repos) {
  if (!actor || actor.role !== "Admin") {
    throw new AuthorizationError("Only administrators can modify user accounts");
  }
  const target = await repos.users.findById(userId);
  if (!target) {
    if (role === "Student") throw new StudentNotFoundError();
    if (role === "Teacher") throw new TeacherNotFoundError();
    throw new NotFoundError("User account not found.", null, "USER_NOT_FOUND");
  }

  if (target.id === actor.id) {
    if (active === false) {
      throw new AuthorizationError("Administrators cannot deactivate their own account");
    }
    if (role !== undefined && role !== actor.role) {
      throw new AuthorizationError("Administrators cannot demote their own role");
    }
  }

  const patch = {};
  let revokeTokens = false;

  if (role !== undefined) {
    if (!ALLOWED_ROLES.has(role)) {
      throw new ValidationError('Role must be "Student", "Teacher", or "Admin"');
    }
    if (role !== target.role) {
      patch.role = role;
      revokeTokens = true;
    }
  }
  if (active !== undefined) {
    const nextActive = Boolean(active);
    if (nextActive !== target.active) {
      patch.active = nextActive;
      if (!nextActive) revokeTokens = true;
    }
  }
  if (revokeTokens) {
    patch.tokenVersion = (Number(target.tokenVersion) || 1) + 1;
  }

  const updated =
    Object.keys(patch).length > 0 ? await repos.users.update(userId, patch) : target;
  await createAuditEntry(repos, {
    action: "USER_UPDATED_BY_ADMIN",
    actorId: actor.id,
    targetId: userId,
    details: patch,
  });
  return sanitizeUser(updated);
}

async function listAuditLogs(actor, repos) {
  if (!actor || actor.role !== "Admin") {
    throw new AuthorizationError("Only administrators can inspect audit logs");
  }
  return repos.auditLogs.list(100);
}

async function recordAuthorizationDenial({ actor, path, method, requiredRoles }, repos) {
  await createAuditEntry(repos, {
    action: "ACCESS_DENIED_403",
    actorId: actor ? actor.id : null,
    targetId: path || null,
    details: {
      role: actor ? actor.role : null,
      method: method || null,
      requiredRoles: requiredRoles || [],
    },
  });
}

module.exports = {
  registerUser,
  createUserByAdmin,
  loginUser,
  logoutUser,
  signToken,
  verifyToken,
  authenticateSession,
  resolveTokenSecret,
  validateAuthConfig,
  listUsers,
  updateUserAdmin,
  listAuditLogs,
  sanitizeUser,
  recordAuthorizationDenial,
};
