import { LoadingRegion, Skeleton } from "@/components/ui/skeleton"

/** Same footprint as an auth form, so nothing jumps when the form streams in. */
export function AuthFormSkeleton({
  fields = 2,
  label = "Loading form",
}: {
  fields?: number
  label?: string
}) {
  return (
    <LoadingRegion label={label} className="grid gap-5">
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} className="grid gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full rounded-lg" />
        </div>
      ))}
      <Skeleton className="mt-1 h-11 w-full rounded-xl" />
    </LoadingRegion>
  )
}
