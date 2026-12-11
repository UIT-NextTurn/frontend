import { readProjectSource } from '@/lib/testing/read-project-source';

const SSE_CLIENT_SOURCES = [
  'src/lib/sse/cursor.ts',
  'src/lib/sse/lifecycle.ts',
  'src/lib/sse/lobby.ts',
  'src/lib/sse/reset-events.ts',
  'src/lib/sse/types.ts',
  'src/features/lobby/use-lobby-stream.ts',
  'src/features/tickets/use-public-ticket-stream.ts',
];

const REST_PROBE_PATTERN = /\bfetch\s*\(|XMLHttpRequest/;
const POLLING_PATTERN = /\bsetInterval\s*\(/;

describe('SSE client transport contract', () => {
  it.each(SSE_CLIENT_SOURCES)('%s never probes HTTP or starts REST polling', (file) => {
    const source = readProjectSource(file);

    expect(source).not.toMatch(REST_PROBE_PATTERN);
    expect(source).not.toMatch(POLLING_PATTERN);
  });

  it('opens the stream with native browser EventSource', () => {
    const source = readProjectSource('src/lib/sse/lifecycle.ts');

    expect(source).toMatch(/new EventSource\(url, \{ withCredentials \}\)/);
  });

  it('permits exactly one REST snapshot in Public Queue Ticket recovery and never polls', () => {
    const source = readProjectSource('src/lib/sse/public-ticket.ts');

    expect(source).not.toMatch(POLLING_PATTERN);
    expect(source.match(REST_PROBE_PATTERN) ?? []).toHaveLength(1);
    expect(source).toMatch(/fetch\(buildPublicTicketSnapshotUrl/);
  });

  it('keeps manual refresh out of the Lobby surface', () => {
    const hookSource = readProjectSource('src/features/lobby/use-lobby-stream.ts');

    expect(hookSource).not.toMatch(/onRefresh/);
    expect(hookSource).not.toMatch(/refreshLabel/);
    expect(hookSource).not.toMatch(/\.refresh\(/);
  });
});
