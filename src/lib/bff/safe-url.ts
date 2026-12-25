const IPV4_LITERAL_PATTERN = /^(\d{1,3}\.){3}\d{1,3}$/;
const NUMERIC_OR_HEX_LABEL_PATTERN = /^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i;
const PUBLIC_HOSTNAME_PATTERN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

const DISALLOWED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.lan',
  '.corp',
  '.intranet',
  '.svc',
  '.cluster.local',
  '.docker',
  '.invalid',
];

/**
 * Validates that a URL uses http: or https: only.
 */
export function isSafeHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates that a URL uses https: on standard port 443 with a public FQDN
 * (rejecting userinfo, literal IP addresses, single-label hosts, and internal/local suffixes).
 * Backend validation remains authoritative for DNS resolution checks.
 */
export function isSafePublicHttpsUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    if (parsed.port !== '' && parsed.port !== '443') {
      return false;
    }

    const host = parsed.hostname.trim().toLowerCase().replace(/\.+$/, '');
    if (!host || !host.includes('.')) {
      return false;
    }
    if (host.includes(':') || host.startsWith('[') || host.endsWith(']')) {
      return false;
    }
    if (IPV4_LITERAL_PATTERN.test(host)) {
      return false;
    }

    const labels = host.split('.');
    if (labels.every((label) => NUMERIC_OR_HEX_LABEL_PATTERN.test(label))) {
      return false;
    }
    if (host === 'localhost' || DISALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
      return false;
    }

    return PUBLIC_HOSTNAME_PATTERN.test(host);
  } catch {
    return false;
  }
}
