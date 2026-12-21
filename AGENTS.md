# AGENTS.md

Lasting project context for Bob and other AI assistants. This file is public, so it must not contain secrets, personal data or absolute local paths. Change it only when a lasting fact changes.

## Project

CoverWell HK, a prototype health companion for Hong Kong. The goal is to transform healthcare from a reactive system to a continuous, preventive, AI-guided life companion. The app is a health companion for the public, in English and Cantonese. It opens with one good thing to do today. Official health news can bring a step forward, and an agent drafts the reminder. People can add their policies and claims record, and ask what is covered and what is left. This repo is a reference for others, so **simple and readable comes first**.

Stack: Next.js 16.5 (App Router), React 19.3, TypeScript 6, IBM Carbon Design System (`@carbon/react`), Sass, unpdf, Zod 4, Vitest 5, Node 24 (`>=22.9.0`).

## Hard rules

- **Health comes first.** The app must be useful with no policy. A new feature should help someone to stay well.
- **The public is the audience.** No employer or insurer views.
- **Never diagnose, and never let a model write health advice from its own knowledge.** Health steps and guide passages are fixed data with an official link and a date. Danger signs go to `get_help` before anything else.
- **Keep it a prototype.** Do not add a layer, setting or dependency until something uses it.
- **For facts and verdicts, the model chooses from a list.** It returns a tool, a benefit id, a clause id or a sentence number. Only two places show words that a model wrote, both checked first:
  1. A short 1-sentence conversational opener in `src/agent/agent.ts` (`isSafeIntro()` blocks HK$/% amounts, banned claims and emojis; skipped on `get_help` turns).
  2. Drafted reminder text in `src/agent/reminder.ts` (public facts only, checked by `checkDraft()` and a second look, shown with the official headline, and edited by the person first).
- **News is a headline, a date and a link.** Never summarise it. A death or avian flu is never a reason for a step.
- **`cover.ts` owns every verdict, HK$ figure and "how many are left".** `null` means that the policy does not say. Never replace it with a default.
- **Policy answers come from the person's own policy only.** Quote it word for word, with the section and page. When it has no answer, say so.
- **People check what was read** before it is used, next to the original words.
- **Everything from AI is marked.** Use `AiLabel`.
- **Save as little as possible.** Only `storage.ts` writes to the browser. Never add a file, message or treatment description to it.
- **Add abilities as tools** in `src/agent/tools.ts`. Do not add special cases to the agent loop.
- **RAG for text, tools for facts and numbers.**
- **Never guess.** Without a bill, show no HK$ split. Without a claims record, never say "left". When a message is unclear, ask.
- **Two languages, always.** Every label and message has English and Traditional Chinese. In components, write `t('Send', '傳送')`.
- **Always show which policy an answer is about.** Every verdict and policy quote card shows a Carbon `<Tag>` (`Company policy` / `公司保單` or `Personal policy` / `個人保單`, plus custom name if set).
- **Offline fallback where safe; AI chat requires an LLM key.** The calendar, PDF policy reader, **My cover**, `npm run check` and `npm run eval` work with no keys. `/api/chat` requires `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` (returns `503 AI_NOT_CONFIGURED` when unset). Embedding and ElevenLabs voice (`eleven_v4`) are optional.
- **Keys stay on the server.** Never use `NEXT_PUBLIC_` for a secret. Never log messages, answers or policy text.
- **Mask before sending.** A document is read and masked in the browser. The file itself is never uploaded.
- **Know which data is real.** The sample policies and claims are fictional. Health steps and the health guide are real. Never commit personal data or a real policy.
- **Carbon only** for the interface. No Tailwind and no second component library.
- If you change a promise in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), change the code and the test together.

## Layout

```
src/agent/            The agent. Start with agent.ts. Each part is one file.
src/documents/        PDF or CSV -> text -> clauses -> limits and claims
src/news/             Official headlines, and which health step they are about
src/lib/              Normal code: cover, health plan, storage, calendar, data, config, services, http, voice
src/components/       Screens: TodayPanel, ChatPanel, CoverPanel, and the windows
src/hooks/            useCompanion, useReminder, useSpeech, useMicrophone
src/app/              Page and API routes: chat, policy, news, reminder, health, voice/speak, voice/transcribe
data/                 Health steps, health guide, benefit names, eval questions
public/samples/       Fictional policies and claims. Also the test data.
tests/                Unit tests, retriever.test.ts for search, eval.test.ts for whole answers
scripts/              Release ZIP
docs/                 Proposal, architecture, demo video (`demo.mp4`, `images/demo.gif`)
config/               Lint and test settings
```

## Commands

| Task | Command |
|---|---|
| Run | `npm ci && npm run dev` |
| Check everything | `npm run check` |
| Eval without a model | `npm run eval` |
| Eval with your model | `npm run eval:llm` |
| Build a release ZIP | `sh scripts/make-zip.sh` |

## Conventions

- Commit messages: `<type>: <summary>`, for example `fix: read narrow benefit tables`.
- Never commit `.env*` files (except `.env.example`), secrets, `node_modules/` or `*.zip`.
- Run `npm run check` before you commit.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
