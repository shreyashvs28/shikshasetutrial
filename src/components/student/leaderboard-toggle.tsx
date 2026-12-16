"use client"

import { EyeIcon, EyeOffIcon } from "lucide-react"
import { useRef } from "react"

import { FormAlert } from "@/components/forms/form-alert"
import { useFormFeedback, useToastAction } from "@/components/forms/use-form-feedback"
import { Button } from "@/components/ui/button"
import { setLeaderboardOptInAction } from "@/server/referrals/actions"

/** Shows or hides the student on the leaderboard (off until they turn it on). */
export function LeaderboardToggle({ optIn }: { optIn: boolean }) {
  const [state, formAction, pending] = useToastAction(setLeaderboardOptInAction)
  const formRef = useRef<HTMLFormElement>(null)
  const { message, formKey } = useFormFeedback(state, formRef)
  return (
    <form key={formKey} ref={formRef} action={formAction} className="grid gap-2">
      {message ? <FormAlert>{message}</FormAlert> : null}
      <input type="hidden" name="show" value={optIn ? "off" : "on"} />
      <Button
        type="submit"
        variant={optIn ? "outline" : "brand"}
        size="sm"
        loading={pending}
        className="w-fit"
      >
        {optIn ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
        {optIn ? "Hide me from the leaderboard" : "Show me on the leaderboard"}
      </Button>
    </form>
  )
}
