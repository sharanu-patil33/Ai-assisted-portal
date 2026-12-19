import React from "react";

const VARIANT_CLASSES = {
  primary: "btn-primary",
  outline: "btn-outline",
  secondary: "btn-outline",
  ghost: "btn-ghost",
  danger: "btn-danger",
};

export default function Button({
  variant = "primary",
  size = "md",
  type = "button",
  className = "",
  children,
  ...props
}) {
  const variantCls = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
  const sizeCls = size === "sm" ? "btn-sm" : "";
  return (
    <button
      type={type}
      className={`btn ${variantCls} ${sizeCls} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
