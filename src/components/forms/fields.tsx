"use client"

import { EyeIcon, EyeOffIcon } from "lucide-react"
import { type ComponentProps, type ReactNode, useId, useState } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { NativeSelect } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

type TextFieldProps = Omit<ComponentProps<"input">, "id"> & {
  label: ReactNode
  /** Always visible guidance, e.g. password rules. */
  hint?: ReactNode
  error?: string | undefined
  /** Shown on the label row, at the end (e.g. a "Forgot password?" link). */
  labelAside?: ReactNode
  /** Rendered inside the input box, at the end (e.g. a show-password toggle). */
  trailing?: ReactNode
  inputClassName?: string
}

/** Label, input, hint and error, wired together for screen readers. */
export function TextField({
  label,
  hint,
  error,
  labelAside,
  trailing,
  className,
  inputClassName,
  ...inputProps
}: TextFieldProps) {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ")

  return (
    <div className={cn("grid content-start gap-2", className)}>
      <div className="flex min-h-5 items-end justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {labelAside}
      </div>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(trailing ? "pr-11" : null, inputClassName)}
          {...inputProps}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>
        ) : null}
      </div>
      {hint ? (
        <p id={hintId} className="text-meta leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-meta leading-snug font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Password input with a show/hide toggle. */
export function PasswordField(props: Omit<TextFieldProps, "type" | "trailing">) {
  const [visible, setVisible] = useState(false)
  return (
    <TextField
      {...props}
      type={visible ? "text" : "password"}
      // Browsers shouldn't capitalise or "correct" a visible password.
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          // A fixed label plus aria-pressed: screen readers announce "Show password, pressed".
          aria-label="Show password"
          aria-pressed={visible}
          title={visible ? "Hide password" : "Show password"}
          className="touch-target relative grid size-8 place-items-center rounded-md text-muted-foreground outline-hidden transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {visible ? (
            <EyeOffIcon className="size-4" aria-hidden />
          ) : (
            <EyeIcon className="size-4" aria-hidden />
          )}
        </button>
      }
    />
  )
}

type TextareaFieldProps = Omit<ComponentProps<"textarea">, "id"> & {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
}

/** Label, textarea, hint and error, wired together for screen readers. */
export function TextareaField({ label, hint, error, className, ...props }: TextareaFieldProps) {
  const id = useId()
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ")
  return (
    <div className={cn("grid content-start gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-meta leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-meta leading-snug font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

type SelectFieldProps = Omit<ComponentProps<"select">, "id"> & {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
}

/** Label, native select, hint and error. */
export function SelectField({
  label,
  hint,
  error,
  className,
  children,
  ...props
}: SelectFieldProps) {
  const id = useId()
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ")
  return (
    <div className={cn("grid content-start gap-2", className)}>
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...props}
      >
        {children}
      </NativeSelect>
      {hint ? (
        <p id={`${id}-hint`} className="text-meta leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-meta leading-snug font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** A checkbox with its label and an optional error. */
export function CheckboxField({
  label,
  error,
  className,
  ...props
}: Omit<ComponentProps<"input">, "id" | "type"> & { label: ReactNode; error?: string }) {
  const id = useId()
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-start gap-3 rounded-lg border border-border bg-background p-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-4 shrink-0 accent-(--brand)"
          {...props}
        />
        <label htmlFor={id} className="text-sm leading-snug">
          {label}
        </label>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-meta font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** Moves focus to the first invalid input after a failed submit. */
export function focusFirstInvalid(form: HTMLFormElement | null) {
  requestAnimationFrame(() => {
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  })
}
