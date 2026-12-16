import { examLabel } from "@/lib/catalog"
import { formatINR, formatPercentFromBps } from "@/lib/format"
import { getPublicClass, listPublicClasses } from "@/server/queries/catalog"
import { OG_CONTENT_TYPE, OG_SIZE, OgDiscountTicket, renderOgImage } from "@/server/og/image"

export const alt = "Class fees with the ClassRefer discount"
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

export async function generateStaticParams() {
  const classes = await listPublicClasses()
  return classes.length > 0 ? classes.map(({ slug }) => ({ slug })) : [{ slug: "none" }]
}

/** Social image for a class page: name, area, discount and starting fee. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const partner = await getPublicClass(slug)
  if (!partner) {
    return renderOgImage({
      eyebrow: "Coaching classes in Pune",
      title: "Class not found",
      footer: "Browse every partner class on ClassRefer",
    })
  }
  const exams = [...new Set(partner.courses.map((course) => examLabel(course.examTrack)))]
  const from = Math.min(...partner.courses.map((course) => course.finalFeePaise))
  return renderOgImage({
    eyebrow: `${partner.locality}, ${partner.city}`,
    title: partner.name,
    body: `${exams.join(" · ")}. Courses from ${formatINR(from)} with a coupon.`,
    aside: (
      <OgDiscountTicket
        percent={formatPercentFromBps(partner.discountBps)}
        caption="off every course"
      />
    ),
    footer: `Get a free coupon on ClassRefer · valid ${partner.couponValidityDays} days · pay the class directly`,
  })
}
