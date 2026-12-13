import type { FormErrors } from "./forms";

/** What a form's server action hands back to re-render the form. */
export interface FormState {
  errors?: FormErrors;
  values?: Record<string, string>;
  message?: string;
}

/** Submitted text fields to show again after an error (never passwords or files). */
export function echo(form: FormData, skip: string[] = ["password", "new_password1", "new_password2"]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && !skip.includes(k) && !k.startsWith("$ACTION")) values[k] = v;
  return values;
}
