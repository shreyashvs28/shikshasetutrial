"use client"

import { useActionState, useEffect } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { IDLE } from "@/lib/form-state"
import { setCourseOpenAction } from "@/server/admin/class-actions"

/** Opens a course for new coupons, or closes it. */
export function CourseToggle({
  partnerId,
  courseId,
  isActive,
  title,
}: {
  partnerId: string
  courseId: string
  isActive: boolean
  title: string
}) {
  const [state, formAction, pending] = useActionState(setCourseOpenAction, IDLE)
  useEffect(() => {
    if (state.status === "success") toast.success(state.message)
    if (state.status === "error") toast.error(state.message ?? "That didn't save.")
  }, [state])

  return (
    <form action={formAction}>
      <input type="hidden" name="partnerId" value={partnerId} />
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="open" value={isActive ? "false" : "true"} />
      <Button type="submit" size="sm" variant="outline" loading={pending}>
        {isActive ? "Close" : "Open"}
        <span className="sr-only"> {title} for coupons</span>
      </Button>
    </form>
  )
}
