import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Reads a repository-relative file for source-contract tests.
 */
export function readProjectSource(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), 'utf8');
}
