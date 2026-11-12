'use client'

import { useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// Post-game feedback — a one-tap "How was the game?" prompt on the
// end-of-match screen. Answers go to Sentry User Feedback (the same product
// the floating feedback widget uses; see instrumentation-client.ts), so
// there is no new storage, endpoint, or service.
//
// What is sent:
//   - message: "[<rating>] <optional comment>"
//   - source: 'post-game' — filter on this in Sentry → User Feedback
//   - tags: matchId, rating, quote_ok (yes/no)
//   - name: the player's nickname ONLY when they tick "you may quote me".
//     Never their email. sendDefaultPii stays false (SKILL.md § 3.6).
//
// Asked once per match per browser: a localStorage flag hides the prompt
// after a send or skip. localStorage is a convenience only — every access is
// wrapped so a blocked/private-mode store just means the prompt can reappear.

type Rating = 'loved' | 'okay' | 'not-great'

const RATINGS: ReadonlyArray<{ value: Rating; label: string }> = [
  { value: 'loved', label: 'Loved it' },
  { value: 'okay', label: 'It was okay' },
  { value: 'not-great', label: 'Not great' },
]

const COMMENT_MAX = 500

function storageKey(matchId: string): string {
  return `coup:feedback:${matchId}`
}

function alreadyAnswered(matchId: string): boolean {
  try {
    return window.localStorage.getItem(storageKey(matchId)) != null
  } catch {
    return false
  }
}

function markAnswered(matchId: string, value: 'sent' | 'skipped'): void {
  try {
    window.localStorage.setItem(storageKey(matchId), value)
  } catch {
    // storage unavailable — the prompt may show again next visit; harmless
  }
}

export function PostGameFeedback({
  matchId,
  nickname,
}: {
  matchId: string
  nickname: string | null
}) {
  // Lazy initializer runs on the client only (this component mounts inside
  // the client-only room view), so reading localStorage here is safe.
  const [status, setStatus] = useState<'ask' | 'sending' | 'thanks' | 'hidden'>(
    () => (alreadyAnswered(matchId) ? 'hidden' : 'ask'),
  )
  const [rating, setRating] = useState<Rating | null>(null)
  const [comment, setComment] = useState('')
  const [quoteOk, setQuoteOk] = useState(false)

  if (status === 'hidden') return null

  if (status === 'thanks') {
    return (
      <p
        role="status"
        className="text-center text-sm text-muted-foreground"
      >
        Thanks — the court is grateful.
      </p>
    )
  }

  const send = () => {
    if (!rating) return
    setStatus('sending')
    const label = RATINGS.find((r) => r.value === rating)?.label ?? rating
    const trimmed = comment.trim().slice(0, COMMENT_MAX)
    try {
      Sentry.withScope((scope) => {
        scope.setTags({
          matchId,
          rating,
          quote_ok: quoteOk ? 'yes' : 'no',
        })
        Sentry.captureFeedback(
          {
            message: trimmed ? `[${label}] ${trimmed}` : `[${label}]`,
            source: 'post-game',
            // Nickname only with explicit consent to be quoted.
            ...(quoteOk && nickname ? { name: nickname } : {}),
          },
          {},
          scope,
        )
      })
    } catch {
      // Sentry disabled (no DSN) or failed — still thank the player; the
      // feedback is best-effort and must never block the game-over screen.
    }
    markAnswered(matchId, 'sent')
    setStatus('thanks')
  }

  const skip = () => {
    markAnswered(matchId, 'skipped')
    setStatus('hidden')
  }

  const sending = status === 'sending'

  return (
    <section
      aria-labelledby="post-game-feedback-title"
      className="flex flex-col gap-3 rounded-md border border-gold/30 bg-card/60 p-3"
    >
      <h3
        id="post-game-feedback-title"
        className="text-center text-xs font-medium tracking-widest text-muted-foreground uppercase"
      >
        How was the game?
      </h3>

      <div
        role="radiogroup"
        aria-label="Rate this game"
        className="flex flex-wrap justify-center gap-2"
      >
        {RATINGS.map((r) => (
          <Button
            key={r.value}
            type="button"
            size="sm"
            role="radio"
            aria-checked={rating === r.value}
            variant={rating === r.value ? 'default' : 'outline'}
            disabled={sending}
            onClick={() => setRating(r.value)}
          >
            {r.label}
          </Button>
        ))}
      </div>

      {rating && (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">
              Anything to add? (optional)
            </span>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={COMMENT_MAX}
              rows={3}
              disabled={sending}
              placeholder="What did you enjoy? What would you change?"
              className={cn(
                'w-full resize-none rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none',
                'placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                'disabled:opacity-50 md:text-sm dark:bg-input/30',
              )}
            />
          </label>

          {nickname && (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={quoteOk}
                onChange={(e) => setQuoteOk(e.target.checked)}
                disabled={sending}
                className="mt-0.5 size-4 shrink-0 accent-gold"
              />
              <span>
                You may quote my comment on the site, credited to{' '}
                <span className="font-medium text-foreground">{nickname}</span>.
              </span>
            </label>
          )}
        </>
      )}

      <div className="flex items-center justify-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!rating || sending}
          onClick={send}
        >
          {sending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          Send
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={sending}
          onClick={skip}
          className="text-muted-foreground"
        >
          No thanks
        </Button>
      </div>
    </section>
  )
}
