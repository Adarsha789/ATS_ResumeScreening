/** Form parsing helpers. Errors are keyed by field name; "__all__" holds errors for the whole form. */
export type FormErrors = Record<string, string[]>;

export const str = (form: FormData, name: string, max?: number) => {
  const value = String(form.get(name) ?? "").trim();
  return max ? value.slice(0, max) : value;
};

export const checked = (form: FormData, name: string) => {
  const value = form.get(name);
  return value !== null && value !== "" && value !== "off" && value !== "false";
};

export function addError(errors: FormErrors, field: string, message: string) {
  (errors[field] ??= []).push(message);
}

export const hasErrors = (errors: FormErrors) => Object.keys(errors).length > 0;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
