import { UsersIcon } from "lucide-react"
import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/layout/app-shell"
import { EmptyState } from "@/components/states/empty-state"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatDate } from "@/lib/format"
import { requireAdmin } from "@/server/auth/session"
import { getClassAccounts } from "@/server/queries/class-accounts"

import { CreateClassAccountForm } from "./_components/create-class-account-form"
import { ResendInviteButton } from "./_components/resend-invite-button"

export const metadata: Metadata = { title: "Class accounts" }

export default function ClassAccountsPage() {
  return (
    <>
      <PageHeader
        title="Class accounts"
        description="People at partner classes sign in to verify coupons and record admissions. Only admins can create these logins."
      />
      <Suspense
        fallback={
          <LoadingRegion
            label="Loading class accounts"
            className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]"
          >
            <Skeleton className="h-[34rem] rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </LoadingRegion>
        }
      >
        <ClassAccounts />
      </Suspense>
    </>
  )
}

async function ClassAccounts() {
  await requireAdmin()
  const { members, partners } = await getClassAccounts()

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add a person</h2>
          </CardTitle>
          <CardDescription>
            They get an email with a link to choose a password. The link works for 1 hour.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {partners.length === 0 ? (
            <EmptyState
              size="sm"
              variant="muted"
              illustration="locked"
              title="No classes to add people to"
              description="Every partner class is suspended. Reactivate one first."
            />
          ) : (
            <CreateClassAccountForm partners={partners} />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>All class logins</h2>
          </CardTitle>
          <CardDescription>
            {members.length} account{members.length === 1 ? "" : "s"} ·{" "}
            {members.filter((member) => member.invitePending).length} waiting to accept their invite
          </CardDescription>
        </CardHeader>
        <CardContent>
          {members.length === 0 ? (
            <EmptyState
              icon={UsersIcon}
              size="sm"
              variant="muted"
              title="No class logins yet"
              description="Add the owner or front-desk staff of a partner class to get started."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-0">Person</TableHead>
                  <TableHead>Class and role</TableHead>
                  <TableHead className="pr-0">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="py-2.5 pl-0">
                      <p className="max-w-64 truncate font-medium">{member.name}</p>
                      <p
                        className="max-w-64 truncate text-meta text-muted-foreground"
                        title={member.email}
                      >
                        {member.email}
                      </p>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <p>{member.partner?.name ?? "—"}</p>
                      <p className="text-meta text-muted-foreground">
                        {member.partnerRole === "OWNER" ? "Owner" : "Staff"} · added{" "}
                        {formatDate(member.createdAt)}
                      </p>
                    </TableCell>
                    <TableCell className="py-2.5 pr-0">
                      {member.invitePending ? (
                        <div className="flex flex-col items-start gap-1.5">
                          <Badge variant="warning">Invite sent</Badge>
                          <ResendInviteButton userId={member.id} name={member.name} />
                        </div>
                      ) : (
                        <Badge variant="success">Active</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
