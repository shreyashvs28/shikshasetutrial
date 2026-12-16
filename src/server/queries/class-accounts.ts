import "server-only"

import { db } from "@/server/db"

/** Class logins (newest first) and the classes an admin can add people to. */
export async function getClassAccounts() {
  const [members, partners] = await Promise.all([
    db.user.findMany({
      where: { role: "CLASS" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        partnerRole: true,
        createdAt: true,
        partner: { select: { name: true, status: true } },
        // A password login exists once the invite has been accepted.
        accounts: { where: { providerId: "credential" }, select: { id: true } },
      },
    }),
    db.classPartner.findMany({
      where: { status: { not: "SUSPENDED" } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, locality: true, status: true },
    }),
  ])

  return {
    members: members.map(({ accounts, ...member }) => ({
      ...member,
      invitePending: accounts.length === 0,
    })),
    partners,
  }
}

export type ClassAccountRow = Awaited<ReturnType<typeof getClassAccounts>>["members"][number]
export type PartnerOption = Awaited<ReturnType<typeof getClassAccounts>>["partners"][number]
