import { Stepper, type StepperHalt } from "@/components/ui/stepper"
import {
  COUPON_JOURNEY,
  COUPON_STATUS_META,
  isJourneyStatus,
  type CouponStatus,
  type JourneyStatus,
} from "@/lib/coupon-status"
import { formatDateTime } from "@/lib/format"

/** What is expected next while a step is in progress. */
const NEXT_STEP_HINT: Record<JourneyStatus, string> = {
  COUPON_ISSUED: "Coupon generated",
  APPLIED: "Class verifies the coupon",
  ADMITTED: "Class confirms admission",
  FEE_PAID: "Fee is paid at the class",
}

/** Where each off-path status usually happens, when the caller doesn't say. */
const DEFAULT_STOPPED_AFTER: Record<Exclude<CouponStatus, JourneyStatus>, JourneyStatus> = {
  REJECTED: "APPLIED",
  EXPIRED: "COUPON_ISSUED",
  CANCELLED: "COUPON_ISSUED",
}

type CouponJourneyProps = {
  status: CouponStatus
  /** For REJECTED / EXPIRED / CANCELLED: the last happy-path status reached before it. */
  stoppedAfter?: JourneyStatus
  /** ISO timestamps keyed by status, taken from the audit log. */
  timestamps?: Partial<Record<CouponStatus, string>>
  orientation?: "horizontal" | "vertical" | "responsive"
  className?: string
}

/** The coupon's path from issue to fee paid, shared by student, class and admin views. */
function CouponJourney({
  status,
  stoppedAfter,
  timestamps = {},
  orientation,
  className,
}: CouponJourneyProps) {
  let current: number
  let halted: StepperHalt | undefined

  if (isJourneyStatus(status)) {
    current = COUPON_JOURNEY.indexOf(status) + 1
  } else {
    const reached = stoppedAfter ?? DEFAULT_STOPPED_AFTER[status]
    // Clamp so a post-payment correction still marks the last step.
    current = Math.min(COUPON_JOURNEY.indexOf(reached) + 1, COUPON_JOURNEY.length - 1)
    const at = timestamps[status]
    halted = {
      label: COUPON_STATUS_META[status].label,
      description: at ? formatDateTime(at) : COUPON_STATUS_META[status].description,
      tone: status === "REJECTED" ? "danger" : "neutral",
    }
  }

  const steps = COUPON_JOURNEY.map((step, index) => {
    const at = timestamps[step]
    return {
      id: step,
      label: COUPON_STATUS_META[step].stepLabel,
      description: index < current && at ? formatDateTime(at) : NEXT_STEP_HINT[step],
    }
  })

  return (
    <Stepper
      aria-label="Coupon progress"
      steps={steps}
      current={current}
      halted={halted}
      orientation={orientation}
      className={className}
    />
  )
}

export { CouponJourney }
