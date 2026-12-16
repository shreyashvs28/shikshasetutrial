import type { Metadata, Route } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { BackLink } from "@/components/admin/link-tabs"
import { PageHeader } from "@/components/layout/app-shell"
import { Card, CardContent } from "@/components/ui/card"
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"
import { requireAdmin } from "@/server/auth/session"
import { db } from "@/server/db"

import { ClassForm } from "../../_components/class-form"

export const metadata: Metadata = { title: "Edit class" }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function EditClassPage(props: PageProps<"/admin/classes/[id]/edit">) {
  return (
    <Suspense
      fallback={
        <LoadingRegion label="Loading class">
          <Skeleton className="h-[40rem] max-w-3xl rounded-xl" />
        </LoadingRegion>
      }
    >
      <EditClass {...props} />
    </Suspense>
  )
}

async function EditClass({ params }: PageProps<"/admin/classes/[id]/edit">) {
  await requireAdmin()
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const partner = await db.classPartner.findUnique({ where: { id } })
  if (!partner) notFound()

  return (
    <div className="page-narrow stack-6">
      <BackLink href={`/admin/classes/${partner.id}` as Route}>{partner.name}</BackLink>
      <PageHeader
        title="Edit details"
        description="Shown on the class's public page. Terms change on the class page, with a reason."
      />
      <Card>
        <CardContent>
          <ClassForm
            mode="edit"
            partnerId={partner.id}
            slugLocked={partner.status !== "PENDING"}
            initial={{
              name: partner.name,
              slug: partner.slug,
              tagline: partner.tagline ?? "",
              description: partner.description ?? "",
              addressLine: partner.addressLine,
              locality: partner.locality,
              city: partner.city,
              pincode: partner.pincode,
              phone: partner.phone,
              email: partner.email,
              website: partner.website ?? "",
              establishedYear: partner.establishedYear ? String(partner.establishedYear) : "",
            }}
          />
        </CardContent>
      </Card>
    </div>
  )
}
