/** The four backend SSE routes that must bypass response compression (ADR-0002). */
export const BACKEND_SSE_ROUTES = [
  '/api/v1/public/queue/display/stream',
  '/api/v1/public/tickets/*/stream',
  '/api/v1/dashboard/overview/stream',
  '/api/v1/central/dashboard/overview/stream',
] as const;

export interface CaddyProfileCheckResult {
  isValid: boolean;
  issues: string[];
  compressionMatcher: string | null;
  excludedRoutes: string[];
  missingExcludedRoutes: string[];
  hasCompressionDirective: boolean;
  hasBackendUpstreamRoute: boolean;
  hasBackendFlushInterval: boolean;
}

function stripComments(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, ''))
    .join('\n');
}

function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

function extractBraceBlock(content: string, openIndex: number): string | null {
  if (content[openIndex] !== '{') {
    return null;
  }

  let depth = 0;
  for (let index = openIndex; index < content.length; index += 1) {
    const char = content[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return content.slice(openIndex + 1, index);
      }
    }
  }

  return null;
}

function findHandleBlock(content: string, matcherName: string): string | null {
  const pattern = new RegExp(`handle\\s+@${matcherName}\\s*\\{`, 'i');
  const match = pattern.exec(content);
  if (!match) {
    return null;
  }

  const openIndex = content.indexOf('{', match.index);
  return extractBraceBlock(content, openIndex);
}

function parseEncodeDirective(content: string): { matcher: string; encodings: string[] } | null {
  for (const line of content.split('\n')) {
    const match = /^encode\s+@(\w+)\s+(.+)$/i.exec(normalizeLine(line));
    if (match?.[1] && match[2]) {
      return {
        matcher: match[1],
        encodings: match[2]
          .split(' ')
          .map((token) => token.toLowerCase())
          .filter((token) => token.length > 0),
      };
    }
  }

  return null;
}

function parseNotPathMatcher(content: string, matcherName: string): string[] | null {
  const pattern = new RegExp(`^@${matcherName}\\s+not\\s+path\\s+(.+)$`, 'i');
  for (const line of content.split('\n')) {
    const match = pattern.exec(normalizeLine(line));
    if (match?.[1]) {
      return match[1]
        .split(' ')
        .map((token) => token.trim())
        .filter((token) => token.length > 0);
    }
  }

  return null;
}

/**
 * Checks the local Caddy acceptance profile for the two SSE invariants from
 * ADR-0002: all four backend SSE routes are excluded from `encode zstd gzip`
 * and the backend reverse proxy flushes every frame with `flush_interval -1`.
 */
export function checkLocalCaddyProfile(content: string): CaddyProfileCheckResult {
  const source = stripComments(content);
  const issues: string[] = [];

  const encodeDirective = parseEncodeDirective(source);
  const hasCompressionDirective =
    encodeDirective !== null &&
    encodeDirective.encodings.includes('zstd') &&
    encodeDirective.encodings.includes('gzip');
  const compressionMatcher =
    hasCompressionDirective && encodeDirective !== null ? encodeDirective.matcher : null;

  if (!hasCompressionDirective) {
    issues.push(
      'Caddy profile must keep `encode @<matcher> zstd gzip` enabled for non-SSE responses.'
    );
  }

  let excludedRoutes: string[] = [];
  if (compressionMatcher === null) {
    issues.push('Caddy profile has no compression exclusion matcher for the four SSE routes.');
    excludedRoutes = [];
  } else {
    const paths = parseNotPathMatcher(source, compressionMatcher);
    if (paths === null) {
      issues.push(
        `Caddy profile matcher @${compressionMatcher} must use \`not path\` to exclude SSE routes from compression.`
      );
    } else {
      excludedRoutes = paths;
    }
  }

  const missingExcludedRoutes = BACKEND_SSE_ROUTES.filter(
    (route) => !excludedRoutes.includes(route)
  );
  if (missingExcludedRoutes.length > 0) {
    issues.push(
      `Caddy compression exclusion is missing SSE routes: ${missingExcludedRoutes.join(', ')}.`
    );
  }

  const backendBlock = findHandleBlock(source, 'backend');
  let hasBackendUpstreamRoute = false;
  let hasBackendFlushInterval = false;

  if (backendBlock === null) {
    issues.push('Caddy profile is missing the `handle @backend { ... }` block.');
  } else {
    const compactBlock = backendBlock.replace(/\s+/g, ' ').trim();
    const proxyMatch = /reverse_proxy\s+\{\$NEXTTURN_BACKEND_UPSTREAM:[^}]+\}/.exec(compactBlock);
    hasBackendUpstreamRoute = proxyMatch !== null;

    if (!hasBackendUpstreamRoute) {
      issues.push('Caddy `handle @backend` must proxy to {$NEXTTURN_BACKEND_UPSTREAM:...}.');
    } else {
      const optionsPattern = /reverse_proxy\s+\{\$NEXTTURN_BACKEND_UPSTREAM:[^}]+\}\s*\{/g;
      const optionsMatch = optionsPattern.exec(compactBlock);
      if (optionsMatch) {
        const openIndex = optionsMatch.index + optionsMatch[0].length - 1;
        const optionsBlock = extractBraceBlock(compactBlock, openIndex);
        hasBackendFlushInterval =
          optionsBlock !== null && /flush_interval\s+-1\b/.test(optionsBlock);
      }
    }

    if (!hasBackendFlushInterval) {
      issues.push('Caddy backend reverse_proxy must set `flush_interval -1` for SSE.');
    }
  }

  return {
    isValid: issues.length === 0,
    issues,
    compressionMatcher,
    excludedRoutes,
    missingExcludedRoutes,
    hasCompressionDirective,
    hasBackendUpstreamRoute,
    hasBackendFlushInterval,
  };
}
