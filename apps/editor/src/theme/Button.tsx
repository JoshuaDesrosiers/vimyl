import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Props of {@link Button}. */
export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  /** `inv` is the white primary button, `sm` the small one. */
  variant?: "default" | "inv";
  small?: boolean;
  children: ReactNode;
}

/**
 * The 1-bit button: white 1px border, hard 2px offset shadow, Silkscreen label.
 *
 * @example
 * <Button variant="inv" onClick={save}>Save</Button>
 */
export function Button({ variant = "default", small = false, type = "button", children, ...rest }: ButtonProps) {
  const cls = ["btn", variant === "inv" ? "inv" : "", small ? "sm" : ""].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} {...rest}>
      {children}
    </button>
  );
}
