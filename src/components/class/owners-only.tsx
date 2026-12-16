import { LockIcon } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"

/** Shown to staff who open an owner-only page (analytics, commission). */
export function OwnersOnly({ what }: { what: string }) {
  return (
    <EmptyState
      icon={LockIcon}
      variant="dashed"
      titleAs="h1"
      title={`Only the class owner can see ${what}`}
      description="Ask your class owner if you need these numbers. You can still check coupons and update leads."
      action={
        <Button variant="outline" nativeButton={false} render={<Link href="/class" />}>
          Back to leads
        </Button>
      }
    />
  )
}
