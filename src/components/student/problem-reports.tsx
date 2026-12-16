import { FlagIcon } from "lucide-react"
import type { Route } from "next"
import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { DISPUTE_CATEGORY_META, DISPUTE_STATUS_META, type DisputeCategory } from "@/lib/disputes"
import { formatDateTime } from "@/lib/format"

type Report = {
  id: string
  category: DisputeCategory
  message: string
  status: "OPEN" | "RESOLVED" | "DISMISSED"
  resolution: string | null
  createdAt: Date
  closedAt: Date | null
}

/**
 * A coupon's problem reports and the team's replies, with "Report a problem" when
 * there's no open one. Lives at #problem-reports on the coupon page.
 */
export function ProblemReports({
  reports,
  reportHref,
  className,
}: {
  reports: readonly Report[]
  reportHref: Route
  className?: string
}) {
  const hasOpen = reports.some((report) => report.status === "OPEN")
  return (
    <Card id="problem-reports" className={className}>
      <CardHeader>
        <CardTitle>
          <h2>Problem reports</h2>
        </CardTitle>
        <CardDescription>
          Something wrong with this coupon or admission? Tell the ClassRefer team. The class doesn’t
          see your report, and it doesn’t change the coupon.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-4">
        {reports.length > 0 ? (
          <ul className="grid grid-cols-1 gap-3">
            {reports.map((report) => {
              const meta = DISPUTE_STATUS_META[report.status]
              return (
                <li key={report.id} className="grid gap-3 rounded-lg border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        {DISPUTE_CATEGORY_META[report.category].label}
                      </p>
                      <p className="text-meta text-muted-foreground">
                        Sent {formatDateTime(report.createdAt)}
                      </p>
                    </div>
                    <Badge variant={meta.tone} size="sm">
                      {meta.studentLabel}
                    </Badge>
                  </div>
                  <p className="text-sm leading-relaxed break-words whitespace-pre-line text-foreground/85">
                    {report.message}
                  </p>
                  {report.resolution ? (
                    <div className="rounded-lg bg-muted/60 p-3">
                      <p className="text-meta font-medium">
                        Reply from ClassRefer
                        {report.closedAt ? (
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            · {formatDateTime(report.closedAt)}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed break-words whitespace-pre-line text-foreground/85">
                        {report.resolution}
                      </p>
                    </div>
                  ) : (
                    <p className="text-meta text-muted-foreground">
                      The team is looking into it. We’ll reply here and in your notifications.
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        ) : null}
        {hasOpen ? null : (
          <Button
            variant="outline"
            className="w-fit"
            nativeButton={false}
            render={<Link href={reportHref} />}
          >
            <FlagIcon aria-hidden />
            {reports.length > 0 ? "Report another problem" : "Report a problem"}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
