import "server-only"

import { cache } from "react"

import { requireClass } from "@/server/auth/session"
import type { ClassActor } from "@/server/coupons/state-machine"

/**
 * Which class a request may see. Every class page, server action, export and file
 * download gets its scope from here, and every class data function in
 * src/server/class takes a scope instead of a class id. The class always comes from
 * the signed-in session (a CLASS user's partnerId, re-read from the database), never
 * from the URL, a form field or a query parameter, so one class can't ask for another
 * class's data. Rows found through another class's ids simply don't exist here.
 */

declare const classScopeBrand: unique symbol

export type ClassScope = {
  readonly partnerId: string
  readonly partnerName: string
  readonly partnerSlug: string
  readonly partnerStatus: "PENDING" | "ACTIVE" | "SUSPENDED"
  readonly partnerLocality: string
  readonly userId: string
  readonly userName: string
  /** Owners also see analytics, the commission statement and CSV exports. */
  readonly isOwner: boolean
  /** Only getClassScope can make one (a type-level guard against hand-built scopes). */
  readonly [classScopeBrand]: true
}

/** The signed-in class member's scope. Redirects anyone else (see requireClass). */
export const getClassScope = cache(async (): Promise<ClassScope> => {
  const { user, partner } = await requireClass()
  return {
    partnerId: partner.id,
    partnerName: partner.name,
    partnerSlug: partner.slug,
    partnerStatus: partner.status,
    partnerLocality: partner.locality,
    userId: user.id,
    userName: user.name,
    isOwner: user.partnerRole === "OWNER",
  } as ClassScope
})

/** The state-machine actor for status changes made by this class member. */
export function classActor(scope: ClassScope): ClassActor {
  return { role: "CLASS", userId: scope.userId, partnerId: scope.partnerId }
}
