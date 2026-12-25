import i18n from './i18n'
import { ApiError } from './api/client'

/** Text to show for a failed request. The server's own message is used unless we can say it better. */
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return i18n.t('common.somethingWrong')
  if (err.status === 0) return i18n.t('common.offline')
  if (err.status !== 429) return err.message
  // The wait is unknown when the header is missing or hidden from cross-origin requests.
  return err.retryAfter
    ? i18n.t('common.rateLimited', { minutes: Math.ceil(err.retryAfter / 60) })
    : i18n.t('common.rateLimitedLater')
}
