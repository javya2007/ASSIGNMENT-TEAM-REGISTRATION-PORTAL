function isLocalHostname(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url)
}

function normalizeBaseUrl(rawValue) {
  let trimmed = (rawValue || '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (!/^https?:\/\//i.test(trimmed)) {
    const scheme = isLocalHostname(`http://${trimmed}`) ? 'http://' : 'https://'
    trimmed = `${scheme}${trimmed}`
  }
  return trimmed.replace(/\/api$/i, '').replace(/\/+$/, '')
}

const rawConfiguredUrl =
  import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || ''
const normalizedConfigured = normalizeBaseUrl(rawConfiguredUrl)

// Never allow a localhost or missing API URL to silently target an unintended host in production
let resolvedBaseUrl = normalizedConfigured
if (import.meta.env.PROD && (!normalizedConfigured || isLocalHostname(normalizedConfigured))) {
  console.error(
    '[API CONFIG ERROR] VITE_API_BASE_URL is missing or points to localhost in a production build. ' +
      'Set VITE_API_BASE_URL to your deployed Railway backend URL (e.g. https://your-backend.up.railway.app) and rebuild the frontend.'
  )
  resolvedBaseUrl = ''
}

export const API_BASE_URL = resolvedBaseUrl
export const API_REQUEST_TIMEOUT_MS = Number(
  import.meta.env.VITE_API_TIMEOUT_MS || 30000
)
export const PORTAL_CONTACT_EMAIL = (
  import.meta.env.VITE_CONTACT_EMAIL || ''
).trim()

export function buildApiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE_URL}${normalizedPath}`
}
