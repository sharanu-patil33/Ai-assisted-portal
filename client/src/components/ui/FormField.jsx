import React from "react";

export default function FormField({
  label,
  htmlFor,
  required = false,
  optional = false,
  hint = "",
  error = "",
  children,
  className = "",
}) {
  return (
    <div className={`form-field ${className}`.trim()}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {required && <span className="label-required" aria-hidden="true">*</span>}
          {optional && !required && <span className="label-optional">(Optional)</span>}
        </label>
      )}
      {children}
      {hint && !error && <div className="field-hint">{hint}</div>}
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
