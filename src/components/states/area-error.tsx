"use client"

import { TriangleAlertIcon } from "lucide-react"
import { useEffect } from "react"

import { EmptyState } from "@/components/states/empty-state"
import { Button } from "@/components/ui/button"
import { reportClientError } from "@/lib/client-errors"

/** Error state inside a role area: the header and navigation stay usable. */
export function AreaError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
    reportClientError(error, "boundary")
  }, [error])

  const digest =
    error instanceof Error && "digest" in error && typeof error.digest === "string"
      ? error.digest
      : undefined

  return (
    <div className="grid min-h-[50dvh] place-items-center">
      <EmptyState
        icon={TriangleAlertIcon}
        titleAs="h1"
        title="This page didn’t load"
        description={
          <>
            <p>Something went wrong on our side. Your data is safe. Try again in a moment.</p>
            {digest ? (
              <p className="mt-2 font-mono text-xs">
                Reference: <span className="select-all">{digest}</span>
              </p>
            ) : null}
          </>
        }
        action={<Button onClick={() => retry()}>Try again</Button>}
      />
    </div>
  )
}
