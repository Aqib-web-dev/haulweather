import { useMemo } from 'react'
import { canAskAgain, errorMessage } from './errorMessage'

const MOST_REFUSALS = 3

type WaitingReply = {
  status: 'waiting'
  wait_seconds: number
  was_refused: boolean
  // Counted here, not sent by the server: the refusals before this reply.
  earlier_refusals?: number
}
type BusyReply = { status: 'busy'; message: string; retry_text: string | null }
export type ReplyOrWait<Done extends { status: 'done' }> = Done | WaitingReply | BusyReply

// `until` is in milliseconds, as from Date.now(). It differs between two waits of the same length.
export type Wait = { seconds: number; until: number }
export type WaitingError = { message: string; canRetry: boolean }

type WaitingQuery<Done> = { done?: Done; wait?: Wait; error?: WaitingError }

type QueryState<Reply> = {
  currentData?: Reply
  error?: unknown
  isError: boolean
  isFetching: boolean
  fulfilledTimeStamp?: number
}

// An endpoint's `merge`. It runs once for each reply after the first, so the count is right even
// when two replies are the same or several parts of the page read them. Forgetting the saved reply
// starts it again.
export const countRefusals =
  (busyMessage: string) =>
  <Done extends { status: 'done' }>(
    last: ReplyOrWait<Done>,
    reply: ReplyOrWait<Done>,
  ): ReplyOrWait<Done> => {
    if (last.status !== 'waiting' || reply.status !== 'waiting') return reply
    const earlierRefusals = (last.earlier_refusals ?? 0) + Number(last.was_refused)
    if (reply.was_refused && earlierRefusals === MOST_REFUSALS) {
      return { status: 'busy', message: busyMessage, retry_text: null }
    }
    return { ...reply, earlier_refusals: earlierRefusals }
  }

type SavedReply = { data?: ReplyOrWait<{ status: 'done' }>; error?: unknown }

// For an endpoint's `initiate`, which starts the requests. A failed request keeps the last reply,
// so the error has to be checked too.
export const askAgainAfterWait = {
  subscriptionOptions: {
    pollingInterval: ({ data: reply, error }: SavedReply) =>
      !error && reply?.status === 'waiting' ? reply.wait_seconds * 1000 : 0,
  },
}

// What to show for an endpoint that can answer "waiting". Give it the endpoint's `useQueryState`.
// It only reads, so any number of components can use it. It gives the same object until there is
// something new.
export function useWaitingQuery<Done extends { status: 'done' }>(
  { currentData: reply, error, isError, isFetching, fulfilledTimeStamp }: QueryState<
    ReplyOrWait<Done>
  >,
  failureText: string,
): WaitingQuery<Done> {
  return useMemo(() => {
    if (isFetching) return {}
    if (isError) {
      return { error: { message: errorMessage(error, failureText), canRetry: canAskAgain(error) } }
    }
    if (!reply) return {}
    if (reply.status === 'waiting') {
      const seconds = reply.wait_seconds
      return { wait: { seconds, until: (fulfilledTimeStamp ?? 0) + seconds * 1000 } }
    }
    if (reply.status === 'busy') {
      const { message, retry_text } = reply
      const text = retry_text ? `${message}. ${retry_text}` : message
      return { error: { message: text, canRetry: true } }
    }
    return { done: reply }
  }, [reply, error, isError, isFetching, fulfilledTimeStamp, failureText])
}
