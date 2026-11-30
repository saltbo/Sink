import type { H3Event } from 'h3'
import { ofetch } from 'ofetch'

export interface SafeUrlCheckOptions {
  /** Abort each provider lookup after this many milliseconds. Lookups fail open. */
  timeout?: number
  /** Query Google Safe Browsing when an API key is configured. */
  googleSafeBrowsing?: boolean
}

const GOOGLE_SAFE_BROWSING_ENDPOINT = 'https://safebrowsing.googleapis.com/v4/threatMatches:find'

export async function isSafeUrl(event: H3Event, url: string, options: SafeUrlCheckOptions = {}): Promise<boolean> {
  const { safeBrowsingDoh, safeBrowsingApiKey } = useRuntimeConfig(event)
  const timeout = options.timeout ?? 5000

  if (safeBrowsingDoh && await isBlockedByDoh(String(safeBrowsingDoh), url, timeout))
    return false

  if (options.googleSafeBrowsing !== false && safeBrowsingApiKey && await isFlaggedByGoogleSafeBrowsing(String(safeBrowsingApiKey), url, timeout))
    return false

  return true
}

async function isBlockedByDoh(doh: string, url: string, timeout: number): Promise<boolean> {
  try {
    const { hostname } = new URL(url)
    const dohUrl = new URL(doh)
    dohUrl.searchParams.set('type', 'A')
    dohUrl.searchParams.set('name', hostname)

    const dnsResult = await ofetch<{ Answer?: Array<{ data: string }> }>(dohUrl.toString(), {
      headers: { accept: 'application/dns-json' },
      timeout,
      responseType: 'json',
      cf: {
        cacheEverything: true,
        cacheTtlByStatus: { '200-299': 3600 },
      },
    } as RequestInit)
    // Cloudflare's filtering resolvers answer 0.0.0.0 for blocked hostnames.
    return Array.isArray(dnsResult?.Answer) && dnsResult.Answer.some(answer => answer.data === '0.0.0.0')
  }
  catch (e) {
    console.warn('isSafeUrl DoH check failed:', safeHostname(url), e)
    return false
  }
}

async function isFlaggedByGoogleSafeBrowsing(apiKey: string, url: string, timeout: number): Promise<boolean> {
  try {
    const result = await ofetch<{ matches?: unknown[] }>(`${GOOGLE_SAFE_BROWSING_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      timeout,
      body: {
        client: { clientId: 'sink', clientVersion: '1' },
        threatInfo: {
          threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
          platformTypes: ['ANY_PLATFORM'],
          threatEntryTypes: ['URL'],
          threatEntries: [{ url }],
        },
      },
    })
    return Array.isArray(result?.matches) && result.matches.length > 0
  }
  catch (e) {
    console.warn('isSafeUrl Google Safe Browsing check failed:', safeHostname(url), e)
    return false
  }
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname
  }
  catch {
    return ''
  }
}
