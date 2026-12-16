import type { MetadataRoute } from "next"

import { clientEnv } from "@/env/client"
import { catalogHref, EXAMS, STREAMS, streamForExam } from "@/lib/catalog"
import { listCatalogExams, listPublicClasses } from "@/server/queries/catalog"

/** Public pages only: home, the catalog, one page per stream and exam, every class. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = clientEnv.NEXT_PUBLIC_APP_URL
  const [classes, exams] = await Promise.all([listPublicClasses(), listCatalogExams()])
  const latest = classes.reduce<Date | undefined>(
    (max, item) => (!max || item.updatedAt > max ? item.updatedAt : max),
    undefined,
  )
  const streams = new Set(exams.map((exam) => streamForExam(exam)?.slug).filter(Boolean))

  return [
    { url: `${base}/`, lastModified: latest, changeFrequency: "daily", priority: 1 },
    { url: `${base}/classes`, lastModified: latest, changeFrequency: "daily", priority: 0.9 },
    ...STREAMS.filter((stream) => streams.has(stream.slug)).map((stream) => ({
      url: `${base}${catalogHref({ stream: stream.slug })}`,
      lastModified: latest,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...EXAMS.filter((exam) => exams.includes(exam.id)).map((exam) => ({
      url: `${base}${catalogHref({ exam: exam.slug })}`,
      lastModified: latest,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...classes.map((item) => ({
      url: `${base}/classes/${item.slug}`,
      lastModified: item.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${base}/verify-coupon`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${base}/signup`, changeFrequency: "yearly", priority: 0.3 },
  ]
}
