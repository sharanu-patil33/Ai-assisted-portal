import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function Input({ className = "", ...props }) {
  return <input className={`input ${className}`.trim()} {...props} />;
}

export function PasswordInput({ className = "", ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="password-wrap">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`input ${className}`.trim()}
      />
      <button
        type="button"
        className="password-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        title={visible ? "Hide password" : "Show password"}
      >
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

export function Select({ className = "", children, ...props }) {
  return (
    <select className={`select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function Textarea({ className = "", ...props }) {
  return <textarea className={`textarea ${className}`.trim()} {...props} />;
}
