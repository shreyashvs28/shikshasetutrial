"use client"

import { MessageCircleIcon, Share2Icon } from "lucide-react"
import { useSyncExternalStore } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { referralMessage } from "@/lib/referrals"
import { cn } from "@/lib/utils"

const subscribe = () => () => {}
/** True in browsers with a share sheet (most phones). False on the server. */
const useCanShare = () =>
  useSyncExternalStore(
    subscribe,
    () => typeof navigator.share === "function",
    () => false,
  )

/**
 * The student's code and link, with WhatsApp, copy and (where the browser has one) the
 * phone's share sheet. WhatsApp opens with the message filled in; nothing is sent until
 * the student presses send.
 */
export function ShareReferral({
  code,
  link,
  compact = false,
  className,
}: {
  code: string
  link: string
  /** Dashboard card: the code and the buttons, without the link row. */
  compact?: boolean
  className?: string
}) {
  const canShare = useCanShare()
  const message = referralMessage({ code, link })
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(message)}`

  async function share() {
    try {
      await navigator.share({ title: "Join me on ClassRefer", text: message })
    } catch (error) {
      // Closing the share sheet isn't an error.
      if ((error as DOMException)?.name !== "AbortError") {
        toast.error("Couldn't open sharing. Copy the link instead.")
      }
    }
  }

  return (
    <div className={cn("grid grid-cols-1 gap-3", className)}>
      <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-brand/40 bg-brand/6 px-4 py-3">
        <span className="grid gap-0.5">
          <span className="text-xs text-muted-foreground">Your code</span>
          <span className="font-mono text-lg font-semibold tracking-[0.12em]">{code}</span>
        </span>
        <CopyButton value={code} label="Copy code" copiedMessage="Referral code copied" />
      </div>
      {compact ? null : (
        <div className="flex items-center gap-2">
          <p
            className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-xs text-muted-foreground"
            title={link}
          >
            {link}
          </p>
          <CopyButton value={link} label="Copy link" copiedMessage="Referral link copied" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="brand"
          size="sm"
          nativeButton={false}
          render={<a href={whatsapp} target="_blank" rel="noopener noreferrer" />}
        >
          <MessageCircleIcon aria-hidden />
          Share on WhatsApp
        </Button>
        {compact ? (
          <CopyButton value={link} label="Copy link" copiedMessage="Referral link copied" />
        ) : null}
        {canShare ? (
          <Button type="button" variant="outline" size="sm" onClick={share}>
            <Share2Icon aria-hidden />
            More ways to share
          </Button>
        ) : null}
      </div>
    </div>
  )
}
