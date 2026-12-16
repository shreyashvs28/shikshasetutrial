import { SchoolIcon } from "lucide-react"
import Link from "next/link"

import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"

/** A class that isn't listed: never approved, suspended, or the link is wrong. */
export default function ClassNotFound() {
  return (
    <div className="page-container grid min-h-[60dvh] place-items-center py-16">
      <EmptyState
        icon={SchoolIcon}
        titleAs="h1"
        title="This class isn’t listed on ClassRefer"
        description="It may not be accepting coupons right now, or the link is mistyped. Every class that is listed is on the classes page."
        action={
          <Button variant="brand" nativeButton={false} render={<Link href="/classes" />}>
            Browse classes
          </Button>
        }
      />
    </div>
  )
}
