// Capture only non-secret intent before Supabase consumes the callback URL.
export function recoveryContext(location) {
  if (!location) return { requested: false, error: false }
  const query = new URLSearchParams(location.search || '')
  const hash = new URLSearchParams((location.hash || '').replace(/^#/, ''))
  const recovery = query.get('auth') === 'recovery' || query.get('type') === 'recovery' || hash.get('type') === 'recovery'
  const error = ['error', 'error_code', 'error_description'].some(key => query.has(key) || hash.has(key))
  return { requested: recovery || error, error }
}

export function recoveryRedirectUrl(origin) {
  const url = new URL(origin)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('A secure recovery address is required.')
  }
  return `${url.origin}/?auth=recovery`
}

export function recoveryErrorMessage(error, sending = false) {
  if (['over_email_send_rate_limit', 'over_request_rate_limit'].includes(error?.code) || error?.status === 429) {
    return 'Too many attempts. Please wait a few minutes before trying again.'
  }
  if (error?.code === 'same_password') return 'Choose a new password different from your current password.'
  if (error?.code === 'weak_password') return 'Choose a stronger password that meets the account password requirements.'
  return sending ? 'Could not send the reset email. Please try again shortly.' : 'Could not update your password. Please try again.'
}

export function recoverySessionExpired(error) {
  return ['session_not_found', 'bad_jwt', 'refresh_token_not_found', 'refresh_token_already_used', 'otp_expired'].includes(error?.code) || error?.status === 401
}
