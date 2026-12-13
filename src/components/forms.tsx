/** Form fields rendered like Django's as_field_group: label, help text, errors, control. */
import type { ReactNode } from "react";

import type { Choices } from "@/lib/choices";
import type { FormErrors } from "@/lib/forms";

export function Errors({ errors }: { errors?: string[] }) {
  if (!errors?.length) return null;
  return <ul className="errorlist">{errors.map((e) => <li key={e}>{e}</li>)}</ul>;
}

export function NonFieldErrors({ errors }: { errors?: FormErrors }) {
  return <Errors errors={errors?.__all__} />;
}

interface FieldProps {
  name: string;
  label: ReactNode;
  errors?: FormErrors;
  help?: ReactNode;
  value?: string | number | null;
  required?: boolean;
}

function Group({ name, label, errors, help, children }: FieldProps & { children: ReactNode }) {
  return (
    <>
      <label htmlFor={`id_${name}`}>{label}:</label>
      {help ? <div className="helptext">{help}</div> : null}
      <Errors errors={errors?.[name]} />
      {children}
    </>
  );
}

export function TextField(props: FieldProps & { type?: string; maxLength?: number; placeholder?: string;
  autoComplete?: string; min?: number; max?: number; step?: string }) {
  const { name, value, required, type = "text", maxLength, placeholder, autoComplete, min, max, step } = props;
  return (
    <Group {...props}>
      <input id={`id_${name}`} name={name} type={type} defaultValue={value ?? ""} required={required}
        maxLength={maxLength} placeholder={placeholder} autoComplete={autoComplete} min={min} max={max} step={step} />
    </Group>
  );
}

export function TextArea(props: FieldProps & { rows?: number; placeholder?: string; maxLength?: number }) {
  const { name, value, required, rows = 4, placeholder, maxLength } = props;
  return (
    <Group {...props}>
      <textarea id={`id_${name}`} name={name} rows={rows} defaultValue={value ?? ""} required={required}
        placeholder={placeholder} maxLength={maxLength} />
    </Group>
  );
}

export function SelectField(props: FieldProps & { choices: Choices; blank?: string }) {
  const { name, value, required, choices, blank } = props;
  return (
    <Group {...props}>
      <select id={`id_${name}`} name={name} defaultValue={value === null || value === undefined ? "" : String(value)}
        required={required}>
        {blank !== undefined ? <option value="">{blank}</option> : null}
        {choices.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </Group>
  );
}

export function Checkbox({ name, label, checked, errors, help }: { name: string; label: ReactNode; checked?: boolean;
  errors?: FormErrors; help?: ReactNode }) {
  return (
    <>
      <Errors errors={errors?.[name]} />
      <label><input type="checkbox" name={name} id={`id_${name}`} defaultChecked={checked} /> {label}</label>
      {help ? <span className="helptext">{help}</span> : null}
    </>
  );
}
