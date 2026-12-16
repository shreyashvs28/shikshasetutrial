"use client"

import { DownloadIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { siteConfig } from "@/config/site"

/** One-time backup codes, with copy and download. Shown once; never stored in the browser. */
export function BackupCodes({ codes, account }: { codes: string[]; account: string }) {
  const text = [
    `${siteConfig.name} backup codes for ${account}`,
    `Generated ${new Date().toISOString()}`,
    "Each code works once. Keep them somewhere safe and private.",
    "",
    ...codes,
  ].join("\n")

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }))
    const link = document.createElement("a")
    link.href = url
    link.download = `${siteConfig.name.toLowerCase()}-backup-codes.txt`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="grid gap-4">
      <ol className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/50 p-4 font-mono text-sm tracking-wide">
        {codes.map((code) => (
          <li key={code} className="rounded-md bg-card px-3 py-2 text-center shadow-xs">
            {code}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <CopyButton
          value={codes.join("\n")}
          label="Copy codes"
          copiedMessage="Backup codes copied"
        />
        <Button type="button" variant="outline" size="sm" onClick={download}>
          <DownloadIcon aria-hidden />
          Download .txt
        </Button>
      </div>
    </div>
  )
}
