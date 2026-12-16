import { ChevronDownIcon } from "lucide-react"

export type FaqItem = { question: string; answer: string }

/**
 * Native <details> disclosures: keyboard and screen-reader support come from the
 * browser, it works without JavaScript, and every answer is in the HTML for search.
 */
export function Faq({ items }: { items: FaqItem[] }) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-xs">
      {items.map((item) => (
        <details
          key={item.question}
          className="group px-5 [&_summary::-webkit-details-marker]:hidden"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[0.9375rem] font-medium outline-hidden select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <h3>{item.question}</h3>
            <ChevronDownIcon
              className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
              aria-hidden
            />
          </summary>
          <p className="pb-5 text-sm leading-relaxed text-pretty text-muted-foreground">
            {item.answer}
          </p>
        </details>
      ))}
    </div>
  )
}

/** schema.org FAQPage for the same questions. */
export function faqJsonLd(items: FaqItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  }
}
