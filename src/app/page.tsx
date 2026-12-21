import { CoverWellApp } from '@/components/CoverWellApp';
import { getConfig } from '@/lib/config';
import { hongKongDate } from '@/lib/cover';
import { healthSteps } from '@/lib/data';

// Read the settings and the date when the page is requested, not when the app is built.
export const dynamic = 'force-dynamic';

export default function HomePage() {
  // Only whether voice is set up. The keys themselves stay on the server.
  return <CoverWellApp healthSteps={healthSteps} today={hongKongDate(new Date())} voiceConfigured={getConfig().voice !== null} />;
}
