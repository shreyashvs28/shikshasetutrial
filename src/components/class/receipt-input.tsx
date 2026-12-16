"use client"

import { FileIcon, XIcon } from "lucide-react"
import { useId, useRef, useState } from "react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

const MAX_BYTES = 4 * 1024 * 1024
/** Photos above this are re-saved smaller in the browser before upload. */
const SHRINK_ABOVE = 1.5 * 1024 * 1024
const MAX_SIDE = 2000
const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf"

function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** A phone photo re-saved as a JPEG at most 2000 px on its longer side. */
async function shrinkPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  )
  if (!blob) return file
  const name = file.name.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "receipt"
  return new File([blob], `${name}.jpg`, { type: "image/jpeg" })
}

/**
 * Receipt photo or PDF (up to 4 MB). Large photos are made smaller on the device
 * first, so a phone camera picture uploads quickly. The server checks the file again.
 */
export function ReceiptInput({
  error,
  disabled = false,
  optional = true,
}: {
  error?: string
  disabled?: boolean
  optional?: boolean
}) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<{ name: string; size: number } | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const shown = localError ?? error

  function clear() {
    if (inputRef.current) inputRef.current.value = ""
    setPicked(null)
  }

  async function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    setLocalError(null)
    if (!file) return setPicked(null)
    let chosen = file
    if (file.type.startsWith("image/") && file.size > SHRINK_ABOVE) {
      setWorking(true)
      try {
        chosen = await shrinkPhoto(file)
        const transfer = new DataTransfer()
        transfer.items.add(chosen)
        input.files = transfer.files
      } catch {
        // Couldn't re-encode (e.g. an unsupported format): keep the original.
      } finally {
        setWorking(false)
      }
    }
    if (chosen.size > MAX_BYTES) {
      clear()
      setLocalError(`That file is ${sizeLabel(chosen.size)}. Receipts can be up to 4 MB.`)
      return
    }
    setPicked({ name: chosen.name, size: chosen.size })
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>
        Receipt photo or PDF{" "}
        {optional ? <span className="font-normal text-muted-foreground">(optional)</span> : null}
      </Label>
      <input
        ref={inputRef}
        id={id}
        name="receipt"
        type="file"
        accept={ACCEPT}
        disabled={disabled}
        onChange={onChange}
        aria-invalid={shown ? true : undefined}
        aria-describedby={`${id}-hint${shown ? ` ${id}-error` : ""}`}
        className={cn(
          "block w-full min-w-0 rounded-lg border border-input bg-card text-sm shadow-xs file:mr-3 file:h-10 file:cursor-pointer file:border-0 file:border-r file:border-input file:bg-muted file:px-3 file:text-sm file:font-medium file:text-foreground dark:bg-input/20",
          "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "aria-invalid:border-destructive",
        )}
      />
      {picked ? (
        <p className="flex items-center gap-2 text-meta text-muted-foreground">
          <FileIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">
            {picked.name} · {sizeLabel(picked.size)}
          </span>
          <button
            type="button"
            onClick={clear}
            className="ml-auto inline-flex items-center gap-1 rounded-sm font-medium text-foreground outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <XIcon className="size-3.5" aria-hidden />
            Remove
          </button>
        </p>
      ) : null}
      <p id={`${id}-hint`} className="text-meta leading-snug text-muted-foreground">
        {working ? "Making the photo smaller…" : "JPG, PNG, WebP or PDF, up to 4 MB."}
      </p>
      {shown ? (
        <p id={`${id}-error`} className="text-meta font-medium text-destructive">
          {shown}
        </p>
      ) : null}
    </div>
  )
}
