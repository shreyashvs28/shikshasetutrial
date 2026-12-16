import { siteConfig } from "@/config/site"
import { formatPercentFromBps } from "@/lib/format"
import { getCatalogSummary } from "@/server/queries/catalog"
import { OG_CONTENT_TYPE, OG_SIZE, OgDiscountTicket, renderOgImage } from "@/server/og/image"

export const alt = `${siteConfig.name}: discounted coupons for coaching classes in Pune`
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

/** Default social image for every page without its own. */
export default async function Image() {
  const summary = await getCatalogSummary()
  return renderOgImage({
    eyebrow: "Coaching classes in Pune",
    title: "Better coaching, for less.",
    body: "Free single-use coupons for verified classes. Show it at the front desk and pay the class a lower fee.",
    aside:
      summary.maxDiscountBps > 0 ? (
        <OgDiscountTicket
          percent={formatPercentFromBps(summary.maxDiscountBps)}
          caption="off, at most"
        />
      ) : undefined,
    footer: `${summary.classes} verified classes · ${summary.courses} courses · JEE, NEET, MHT-CET, CA, UPSC and more`,
  })
}
