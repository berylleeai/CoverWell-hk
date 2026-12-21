'use client';

import { useEffect, useState } from 'react';
import { ContentSwitcher, GlobalTheme, Header, HeaderGlobalAction, HeaderGlobalBar, HeaderName, Switch } from '@carbon/react';
import { Asleep, Calendar, Chat, Information, Light, Umbrella } from '@carbon/icons-react';
import { sampleFile, claimsFromFile, policyFromFile } from '@/documents/add';
import { useCompanion } from '@/hooks/useCompanion';
import { useNews } from '@/hooks/useReminder';
import { buildHealthPlan } from '@/lib/health-plan';
import { translator } from '@/lib/language';
import { newsFor, stepForToday } from '@/news/match';
import type { HealthStep, Language } from '@/lib/schemas';
import { AboutDialog } from './AboutDialog';
import { AddDocument } from './AddDocument';
import { ChatPanel } from './ChatPanel';
import { CoverPanel, newPolicy } from './CoverPanel';
import { ReminderDialog } from './ReminderDialog';
import { TodayPanel } from './TodayPanel';

interface Props {
  healthSteps: HealthStep[];
  /** YYYY-MM-DD in Hong Kong. */
  today: string;
  voiceConfigured: boolean;
}

type Section = 'today' | 'ask' | 'cover';
export interface DocumentRequest {
  what: 'policy' | 'claims';
  policyId: string;
}

/** The page. A wide screen shows all three sections side by side. A phone shows one, with a bar to switch. */
export function CoverWellApp({ healthSteps, today, voiceConfigured }: Props) {
  const [theme, setTheme] = useState<'g10' | 'g100'>('g10');
  const [language, setLanguage] = useState<Language>('en');
  const [section, setSection] = useState<Section>('today');
  const [adding, setAdding] = useState<DocumentRequest | null>(null);
  const [reminding, setReminding] = useState<string | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [testGuardrails, setTestGuardrails] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const companion = useCompanion(healthSteps);
  const t = translator(language);
  const plan = buildHealthPlan(healthSteps, { ...companion.state.profile, policies: companion.policies }, today);
  const news = useNews(language);
  const todaysStep = stepForToday(plan, news ?? []);
  // The greeting and the calendar page name the same step.
  const planForToday = { ...plan, next: todaysStep?.step ?? null };
  // A finished step can still get a reminder, for example from the chat.
  const stepToRemind = plan.steps.find((step) => step.id === reminding);

  useEffect(() => {
    document.documentElement.dataset.carbonTheme = theme;
    document.documentElement.lang = language;
  }, [theme, language]);

  /** The sample files go through the same steps as a real document. */
  const loadSamples = async () => {
    setLoadingSamples(true);
    try {
      const company = await policyFromFile(await sampleFile('company-policy.pdf'), 'company');
      const claims = await claimsFromFile(await sampleFile('claims.csv'));
      const personal = await policyFromFile(await sampleFile('personal-policy.pdf'), 'personal');
      companion.savePolicy({ ...company, claims });
      companion.savePolicy(personal);
    } finally {
      setLoadingSamples(false);
    }
  };

  const sections = [
    { id: 'today', label: t('Today', '今日'), icon: Calendar },
    { id: 'ask', label: t('Ask', '問吓'), icon: Chat },
    { id: 'cover', label: t('My cover', '我嘅保障'), icon: Umbrella },
  ] as const;

  return (
    <GlobalTheme theme={theme}>
      <Header aria-label="CoverWell HK">
        <HeaderName href="#" prefix="">
          CoverWell
        </HeaderName>
        <HeaderGlobalBar>
          {/* Each option is written in its own language, so people can always find theirs. */}
          <ContentSwitcher
            className="cw-language"
            size="sm"
            aria-label="Language / 語言"
            selectedIndex={language === 'en' ? 0 : 1}
            onChange={({ name }) => setLanguage(name === 'zh-HK' ? 'zh-HK' : 'en')}
          >
            <Switch name="en" text="English" />
            <Switch name="zh-HK" text="中文" />
          </ContentSwitcher>
          <HeaderGlobalAction
            aria-label={theme === 'g10' ? t('Dark theme', '深色主題') : t('Light theme', '淺色主題')}
            onClick={() => setTheme(theme === 'g10' ? 'g100' : 'g10')}
          >
            {theme === 'g10' ? <Asleep size={20} /> : <Light size={20} />}
          </HeaderGlobalAction>
          <HeaderGlobalAction aria-label={t('About and privacy', '關於及私隱')} tooltipAlignment="end" onClick={() => setAboutOpen(true)}>
            <Information size={20} />
          </HeaderGlobalAction>
        </HeaderGlobalBar>
      </Header>

      <main className="cw-main" data-section={section}>
        <TodayPanel companion={companion} plan={plan} todaysStep={todaysStep} news={news} today={today} language={language} onRemind={setReminding} />
        <ChatPanel
          companion={companion}
          plan={planForToday}
          language={language}
          voiceConfigured={voiceConfigured}
          testGuardrails={testGuardrails}
          visible={section === 'ask'}
          onAdd={(kind) => setAdding(newPolicy(kind, companion.policies))}
          onRemind={setReminding}
        />
        <CoverPanel
          companion={companion}
          today={today}
          language={language}
          loadingSamples={loadingSamples}
          onAdd={setAdding}
          onSamples={() => void loadSamples()}
        />
      </main>

      <nav className="cw-tabs" aria-label={t('Sections', '分頁')}>
        {sections.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}>
            <Icon size={20} />
            {label}
          </button>
        ))}
      </nav>

      {adding && <AddDocument key={`${adding.what}-${adding.policyId}`} request={adding} companion={companion} language={language} onClose={() => setAdding(null)} />}
      {stepToRemind && (
        <ReminderDialog
          key={`${stepToRemind.id}-${language}`}
          step={stepToRemind}
          because={newsFor(stepToRemind, news ?? [])}
          today={today}
          language={language}
          testGuardrails={testGuardrails}
          onClose={() => setReminding(null)}
        />
      )}
      <AboutDialog
        open={aboutOpen}
        language={language}
        testGuardrails={testGuardrails}
        onTestGuardrails={setTestGuardrails}
        onDelete={companion.deleteEverything}
        onClose={() => setAboutOpen(false)}
      />
    </GlobalTheme>
  );
}
