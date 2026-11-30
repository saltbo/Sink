import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BLOCKED_DESTINATION_HOSTS,
  findDestinationPolicyViolation,
  linkDestinationUrls,
} from '../../server/utils/destination-policy'

const policy = {
  blockedHosts: [...DEFAULT_BLOCKED_DESTINATION_HOSTS, 'evil.example'],
  shortLinkHosts: ['tftt.cc'],
}

describe('destination policy', () => {
  it('allows ordinary https and http destinations', () => {
    expect(findDestinationPolicyViolation('https://github.com/ccbikai/Sink', policy)).toBeNull()
    expect(findDestinationPolicyViolation('http://example.com/path?q=1', policy)).toBeNull()
  })

  it('rejects free dynamic DNS and tunnel hosts, including subdomains', () => {
    expect(findDestinationPolicyViolation('https://billxfnty.twilightparadox.com/?verify', policy)).toBe('Destination host is not allowed')
    expect(findDestinationPolicyViolation('https://a.b.duckdns.org/', policy)).toBe('Destination host is not allowed')
    expect(findDestinationPolicyViolation('https://random.trycloudflare.com/', policy)).toBe('Destination host is not allowed')
    expect(findDestinationPolicyViolation('https://TWILIGHTPARADOX.COM./', policy)).toBe('Destination host is not allowed')
  })

  it('does not treat lookalike suffixes as blocked hosts', () => {
    expect(findDestinationPolicyViolation('https://notduckdns.org/', policy)).toBeNull()
  })

  it('rejects runtime-configured hosts', () => {
    expect(findDestinationPolicyViolation('https://login.evil.example/', policy)).toBe('Destination host is not allowed')
  })

  it('rejects non-http schemes', () => {
    expect(findDestinationPolicyViolation('javascript:alert(1)', policy)).toBe('Destination URL must use http or https')
    expect(findDestinationPolicyViolation('data:text/html,hi', policy)).toBe('Destination URL must use http or https')
    expect(findDestinationPolicyViolation('ftp://example.com/', policy)).toBe('Destination URL must use http or https')
  })

  it('rejects IP literals, including obfuscated IPv4 forms, and local hosts', () => {
    expect(findDestinationPolicyViolation('http://203.0.113.5/login', policy)).toBe('Destination URL must use a domain name, not an IP address')
    expect(findDestinationPolicyViolation('http://0xcb.0.113.5/', policy)).toBe('Destination URL must use a domain name, not an IP address')
    expect(findDestinationPolicyViolation('http://[2001:db8::1]/', policy)).toBe('Destination URL must use a domain name, not an IP address')
    expect(findDestinationPolicyViolation('http://localhost:3000/', policy)).toBe('Destination host is not allowed')
    expect(findDestinationPolicyViolation('http://intranet/', policy)).toBe('Destination host is not allowed')
  })

  it('rejects links that chain through the short link service', () => {
    expect(findDestinationPolicyViolation('https://tftt.cc/abc', policy)).toBe('Destination URL cannot point to this short link service')
    expect(findDestinationPolicyViolation('https://ama.tftt.cc/', policy)).toBeNull()
  })

  it('collects every destination a link can redirect to', () => {
    expect(linkDestinationUrls({
      url: 'https://a.example/',
      apple: 'https://apps.apple.com/app',
      google: 'https://play.google.com/app',
      geo: { US: 'https://us.example/', CA: 'https://a.example/' },
    })).toEqual([
      'https://a.example/',
      'https://apps.apple.com/app',
      'https://play.google.com/app',
      'https://us.example/',
    ])
  })
})
