"use client"

import { ArrowRightIcon, SchoolIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"
import { useActionState, useEffect, useRef } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { CouponStatus } from "@/lib/coupon-status"
import { type LeadActionState, updateLeadStatusAction } from "@/server/class/actions"

const INITIAL: LeadActionState = { status: "idle" }

/**
 * The inbox row's next step. Admitting an applied student is one click right here;
 * steps that need more (an ID check, the fee details, a reason) open the lead.
 */
export function LeadRowAction({
  enrollmentId,
  status,
  studentName,
}: {
  enrollmentId: string
  /** The status as shown (a lapsed coupon arrives as EXPIRED). */
  status: CouponStatus
  studentName: string
}) {
  const [state, formAction, pending] = useActionState(updateLeadStatusAction, INITIAL)
  const handled = useRef(0)
  const href = `/class/admissions/${enrollmentId}` as Route

  useEffect(() => {
    if (state.status === "idle" || handled.current === state.submittedAt) return
    handled.current = state.submittedAt
    if (state.status === "success") toast.success(`${studentName}: ${state.message}`)
    else toast.error(state.message ?? "That didn’t work. Open the lead and try again.")
  }, [state, studentName])

  if (status === "APPLIED") {
    return (
      <form action={formAction}>
        <input type="hidden" name="enrollmentId" value={enrollmentId} />
        <input type="hidden" name="from" value="APPLIED" />
        <Button
          type="submit"
          name="to"
          value="ADMITTED"
          size="sm"
          variant="brand"
          loading={pending}
        >
          <SchoolIcon aria-hidden />
          Mark admitted
          <span className="sr-only"> {studentName}</span>
        </Button>
      </form>
    )
  }

  const label = status === "COUPON_ISSUED" ? "Apply" : status === "ADMITTED" ? "Record fee" : "Open"
  return (
    <Button
      size="sm"
      variant={status === "COUPON_ISSUED" || status === "ADMITTED" ? "outline" : "ghost"}
      nativeButton={false}
      render={<Link href={(status === "ADMITTED" ? `${href}#record-fee` : href) as Route} />}
    >
      {label}
      <span className="sr-only"> for {studentName}</span>
      <ArrowRightIcon aria-hidden />
    </Button>
  )
}
