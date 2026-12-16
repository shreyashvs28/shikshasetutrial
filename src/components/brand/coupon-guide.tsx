import { CheckIcon, MapPinIcon, PhoneIcon } from "lucide-react"
import { type ReactNode } from "react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDateTime, formatINR } from "@/lib/format"
import { cn } from "@/lib/utils"

export type GuideStatus = "COUPON_ISSUED" | "APPLIED" | "ADMITTED"

/** The step the student is on, for each open status. */
const CURRENT_STEP: Record<GuideStatus, number> = { COUPON_ISSUED: 0, APPLIED: 3, ADMITTED: 4 }

const INTRO: Record<GuideStatus, string> = {
  COUPON_ISSUED: "Everything you need for your visit, in order.",
  APPLIED: "The class has verified your coupon. Two steps left.",
  ADMITTED: "You’re admitted. One step left.",
}

type Step = { title: string; body: ReactNode }

/**
 * "What to do next at the class": the student's steps from walking in to paying the
 * fee, with the ones already done ticked off.
 */
export function CouponGuide({
  status,
  studentName,
  code,
  expiresAt,
  finalFeePaise,
  discountPaise,
  courseTitle,
  partner,
}: {
  status: GuideStatus
  studentName: string
  code: string
  expiresAt: Date
  finalFeePaise: number
  discountPaise: number
  courseTitle: string
  partner: { name: string; phone: string; address: string }
}) {
  const mapsHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${partner.name}, ${partner.address}`)}`
  const linkClass =
    "rounded-sm font-medium text-foreground underline-offset-4 outline-hidden hover:underline focus-visible:outline-2 focus-visible:outline-ring"

  const steps: Step[] = [
    {
      title: `Visit ${partner.name} before ${formatDateTime(expiresAt)}`,
      body: (
        <span className="grid gap-1.5">
          <span>Walk in during office hours, or call first to check timings.</span>
          <span className="flex gap-2">
            <MapPinIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <a href={mapsHref} target="_blank" rel="noopener noreferrer" className={linkClass}>
              {partner.address}
            </a>
          </span>
          <span className="flex gap-2">
            <PhoneIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <a href={`tel:${partner.phone.replace(/\s/g, "")}`} className={linkClass}>
              {partner.phone}
            </a>
          </span>
        </span>
      ),
    },
    {
      title: "Bring a photo ID",
      body: `A school or college ID, Aadhaar, PAN or passport. The name on it should match your account: ${studentName}.`,
    },
    {
      title: "Show this coupon at the front desk",
      body: `Staff scan the QR code or type ${code}, check your ID and mark the coupon as applied. This page updates when they do.`,
    },
    {
      title: "Get your admission confirmed",
      body: `${partner.name} confirms your seat in ${courseTitle}. You’ll see “Admitted” here.`,
    },
    {
      title: `Pay ${formatINR(finalFeePaise)} to the class`,
      body: `Pay ${partner.name} directly and ask for a receipt. Your ${formatINR(discountPaise)} discount is already included. ClassRefer never collects fees, so nobody should ask you to pay us.`,
    },
  ]
  const current = CURRENT_STEP[status]

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>What to do next</h2>
        </CardTitle>
        <CardDescription>{INTRO[status]}</CardDescription>
      </CardHeader>
      <CardContent>
        <ol aria-label="Steps for your visit" className="grid">
          {steps.map((step, index) => {
            const state = index < current ? "done" : index === current ? "current" : "upcoming"
            return (
              <li
                key={step.title}
                aria-current={state === "current" ? "step" : undefined}
                className="relative grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 pb-5 last:pb-0"
              >
                {index < steps.length - 1 ? (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-8 bottom-0 left-4 w-px -translate-x-1/2",
                      state === "done" ? "bg-success/50" : "bg-border",
                    )}
                  />
                ) : null}
                <span
                  aria-hidden
                  className={cn(
                    "relative grid size-8 place-items-center rounded-full text-meta font-semibold tabular-nums",
                    state === "done" && "bg-success/12 text-success",
                    state === "current" && "bg-brand text-brand-foreground shadow-sm",
                    state === "upcoming" && "bg-muted text-muted-foreground ring-1 ring-border",
                  )}
                >
                  {state === "done" ? <CheckIcon className="size-4" /> : index + 1}
                </span>
                <div className="min-w-0 pt-1">
                  <p
                    className={cn(
                      "text-sm leading-snug font-medium text-pretty",
                      state === "done" && "text-muted-foreground",
                    )}
                  >
                    <span className="sr-only">
                      {state === "done" ? "Done: " : state === "current" ? "Next: " : ""}
                    </span>
                    {step.title}
                  </p>
                  {state !== "done" ? (
                    <div className="mt-1 text-meta leading-relaxed text-pretty text-muted-foreground">
                      {step.body}
                    </div>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ol>
      </CardContent>
    </Card>
  )
}
