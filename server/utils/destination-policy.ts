import type { H3Event } from 'h3'
import type { Link } from '#shared/schemas/link'

/**
 * Hostname suffixes that anyone can claim for free and that are routinely
 * abused for phishing: dynamic DNS zones, shared FreeDNS zones, and public
 * tunnels. Non-administrators cannot point short links at them.
 * Extend the list at runtime with NUXT_BLOCKED_DESTINATION_HOSTS.
 */
export const DEFAULT_BLOCKED_DESTINATION_HOSTS = [
  // FreeDNS (afraid.org) shared zones
  'chickenkiller.com',
  'crabdance.com',
  'ignorelist.com',
  'jumpingcrab.com',
  'mooo.com',
  'strangled.net',
  'twilightparadox.com',
  'us.to',
  // Dynamic DNS providers
  'ddns.net',
  'duckdns.org',
  'dynu.net',
  'hopto.org',
  'myftp.org',
  'no-ip.biz',
  'no-ip.org',
  'serveftp.com',
  'servehttp.com',
  'sytes.net',
  'zapto.org',
  // Public tunnels
  'loca.lt',
  'localhost.run',
  'ngrok-free.app',
  'ngrok.app',
  'ngrok.io',
  'serveo.net',
  'trycloudflare.com',
] as const

export interface DestinationPolicy {
  blockedHosts: readonly string[]
  /** Hostnames that serve short links, so links cannot chain through them. */
  shortLinkHosts: readonly string[]
}

export function linkDestinationUrls(link: Pick<Link, 'url' | 'apple' | 'google' | 'geo'>): string[] {
  const urls = [link.url, link.apple, link.google, ...Object.values(link.geo ?? {})]
  return [...new Set(urls.filter((url): url is string => typeof url === 'string' && url.length > 0))]
}

/** Returns a rejection reason, or null when the URL passes the static policy. */
export function findDestinationPolicyViolation(url: string, policy: DestinationPolicy): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  }
  catch {
    return 'Destination URL is invalid'
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    return 'Destination URL must use http or https'

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (isIpLiteral(hostname))
    return 'Destination URL must use a domain name, not an IP address'

  if (!hostname.includes('.') || hostname === 'localhost' || hostname.endsWith('.localhost'))
    return 'Destination host is not allowed'

  if (policy.shortLinkHosts.includes(hostname))
    return 'Destination URL cannot point to this short link service'

  if (policy.blockedHosts.some(host => matchesHost(hostname, host)))
    return 'Destination host is not allowed'

  return null
}

/**
 * Rejects unsafe destinations for non-administrators. Administrators keep the
 * original behavior, where detected links are only marked unsafe.
 */
export async function assertLinkDestinationsAllowed(event: H3Event, link: Pick<Link, 'url' | 'apple' | 'google' | 'geo'>): Promise<void> {
  if (isSiteAdministrator(event))
    return

  const policy = destinationPolicy(event)
  const urls = linkDestinationUrls(link)
  for (const url of urls) {
    const violation = findDestinationPolicyViolation(url, policy)
    if (violation)
      throw destinationRejected(event, url, violation)
  }

  const verdicts = await Promise.all(urls.map(url => isSafeUrl(event, url)))
  const flagged = urls.find((_, index) => !verdicts[index])
  if (flagged)
    throw destinationRejected(event, flagged, 'Destination URL is flagged as unsafe')
}

function destinationPolicy(event: H3Event): DestinationPolicy {
  const configured = String(useRuntimeConfig(event).blockedDestinationHosts || '')
    .split(',')
    .map(host => normalizeHost(host))
    .filter(Boolean)
  return {
    blockedHosts: [...DEFAULT_BLOCKED_DESTINATION_HOSTS, ...configured],
    shortLinkHosts: [normalizeHost(getRequestURL(event).hostname)].filter(Boolean),
  }
}

function destinationRejected(event: H3Event, url: string, reason: string) {
  console.warn({
    event: 'link.destination.rejected',
    ownerId: event.context.userID,
    host: safeHostname(url),
    reason,
  })
  return createError({ status: 403, statusText: reason })
}

function matchesHost(hostname: string, blocked: string): boolean {
  return hostname === blocked || hostname.endsWith(`.${blocked}`)
}

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/^\*?\./, '').replace(/\.$/, '')
}

function isIpLiteral(hostname: string): boolean {
  return hostname.startsWith('[') || /^\d+(?:\.\d+){3}$/.test(hostname)
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname
  }
  catch {
    return ''
  }
}
