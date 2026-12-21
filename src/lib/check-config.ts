// Imported once at start-up by src/instrumentation.ts.
import { getConfig } from '@/lib/config';

try {
  getConfig();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
