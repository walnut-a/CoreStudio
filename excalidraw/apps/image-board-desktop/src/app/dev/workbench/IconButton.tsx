import type { ButtonHTMLAttributes, ReactNode } from "react";
export function IconButton({
  icon,
  name,
  active,
  className = "",
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "name"> & {
  icon: ReactNode;
  name: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      className={"lab-icon " + className}
      aria-label={name}
      title={name}
      aria-pressed={active}
      {...props}
    >
      {icon}
    </button>
  );
}
