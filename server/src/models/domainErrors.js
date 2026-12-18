// server/src/models/domainErrors.js
// Pure domain and infrastructure error taxonomy (ADR-003, ADR-016; zero HTTP/Express dependencies)

class DomainError extends Error {
  constructor(code, message, details = null, reasonCode = null) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
    this.reasonCode = reasonCode || code;
  }
}

class ValidationError extends DomainError {
  constructor(message, details = null, reasonCode = "VALIDATION_ERROR") {
    super("VALIDATION_ERROR", message, details, reasonCode);
  }
}

class AuthenticationError extends DomainError {
  constructor(message = "Authentication required", details = null, reasonCode = "AUTHENTICATION_ERROR") {
    super("AUTHENTICATION_ERROR", message, details, reasonCode);
  }
}

class AuthorizationError extends DomainError {
  constructor(message = "You don't have permission to perform this action.", details = null, reasonCode = "UNAUTHORIZED_ACCESS") {
    super("AUTHORIZATION_ERROR", message, details, reasonCode);
  }
}

class NotFoundError extends DomainError {
  constructor(message = "The requested resource could not be found.", details = null, reasonCode = "NOT_FOUND") {
    super("NOT_FOUND", message, details, reasonCode);
  }
}

class StudentNotFoundError extends NotFoundError {
  constructor(message = "Student not found. Please check the student details.", details = null) {
    super(message, details, "STUDENT_NOT_FOUND");
  }
}

class TeacherNotFoundError extends NotFoundError {
  constructor(message = "Teacher account not found.", details = null) {
    super(message, details, "TEACHER_NOT_FOUND");
  }
}

class CourseNotFoundError extends NotFoundError {
  constructor(message = "The requested course could not be found.", details = null) {
    super(message, details, "COURSE_NOT_FOUND");
  }
}

class MaterialNotFoundError extends NotFoundError {
  constructor(message = "The requested learning material could not be found.", details = null) {
    super(message, details, "MATERIAL_NOT_FOUND");
  }
}

class ConflictError extends DomainError {
  constructor(message = "This record already exists. Please check for duplicates.", details = null, reasonCode = "DUPLICATE_RECORD") {
    super("CONFLICT", message, details, reasonCode);
  }
}

class OutOfScopeError extends DomainError {
  constructor(message = "No relevant course content was found for this question.", details = null, reasonCode = "OUT_OF_SCOPE") {
    super("OUT_OF_SCOPE", message, details, reasonCode);
  }
}

class InfrastructureError extends DomainError {
  constructor(
    message = "The service is temporarily unavailable. Please try again later.",
    details = null,
    statusCode = 503,
    reasonCode = "SERVICE_UNAVAILABLE"
  ) {
    super("INFRASTRUCTURE_ERROR", message, details, reasonCode);
    this.statusCode = statusCode === 504 ? 504 : 503;
  }
}

module.exports = {
  DomainError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  StudentNotFoundError,
  TeacherNotFoundError,
  CourseNotFoundError,
  MaterialNotFoundError,
  ConflictError,
  OutOfScopeError,
  InfrastructureError,
};
