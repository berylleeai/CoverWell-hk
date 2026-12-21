# CoverWell HK

A preventive health companion for Hong Kong. It shows you one good thing to do for your health today, and what your own medical policy still pays for.

> **A prototype.** The sample policies and claims are fictional. The app, the tests and the results are real.

![CoverWell HK live demo walkthrough](docs/images/demo.gif)

[Watch full-resolution demo video (MP4)](docs/demo.mp4)

## Overview

Many people in Hong Kong miss preventive care that is free, subsidised or already paid for, because nobody shows them what to do next and what they can still use. The sources are in the [proposal](docs/PROPOSAL.md) and the [problem statement](PROJECT_SUMMARY.md#problem-statement).

CoverWell speaks first. It opens with one health step for today, chosen for your age from official sources. If you add your policy and claims record, it also tells you what is covered and what is left, in your policy's own words. It never guesses. When your policy does not say, it tells you so.

## Features

- **One good thing for today**, on a Hong Kong tear-off calendar, in English and Traditional Chinese
- **Your own policies**: add PDFs and check what was read before it is used
- **What you have left**: visits and amounts, after the claims you add
- **Answers you can check**: word-for-word quotes with the section and page, always marked "AI-generated"
- **Reminders from official news**, drafted by AI, edited by you and saved in your calendar
- **Private by design**: data stays in your browser

## Installation

You need [Node.js](https://nodejs.org/) 24 (22.9 or later also works).

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>. The Calendar, PDF policy reader and **My cover** work without any keys. To use the AI chat, configure `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` (see [Configuration](#configuration)).

## Usage

1. Choose **English** or **中文** at the top.
2. Under **My cover**, press **Try it with sample documents**.
3. Ask a question, such as the examples below.
4. Press the **AI** mark on an answer to see how it was made.

To use your own policy, press **Add company policy** or **Add personal policy** and choose a PDF. The file is read in your browser and is not uploaded. Never commit a real policy to a repo.

## Configuration

Copy `.env.example` to `.env.local` (or `.env`), fill in what you need, and restart.

| Setting | What it adds | Without it |
|---|---|---|
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | Conversational AI chat (tool calling + safe opener), smart clause matching, and drafted reminders | Calendar, PDF reader and **My cover** still work; AI chat shows a setup message (`503 AI_NOT_CONFIGURED`) |
| `EMBEDDING_MODEL` | Search by meaning. The app looks for a model by itself if you leave it empty. | Keyword search |
| `ELEVENLABS_API_KEY` and voices | Natural voices (English & HK Cantonese with `eleven_v4`) and speech input | Your browser's voice |

## Examples

These use the sample documents. They are tested in [`tests/cover.test.ts`](tests/cover.test.ts) and [`tests/agent.test.ts`](tests/agent.test.ts).

| | Typical case | Edge case |
|---|---|---|
| Input | "How many physio visits do I have left?" with a claims record | The same question without a claims record |
| Expected | 15 visits a year, minus the 4 paid in this policy year | The limit only. The app must not say how many are left. |
| Actual | "you have 11 of 15 visits left for physiotherapy until 31 March 2027" | "15 visits a year … I do not have your claims record, so I cannot tell what is left" |

More to try: `How do I make a claim?`, `Is a knee MRI covered?`, `Make a plan for my mum, she is 70`, `Any health news?`

## How Bob Helped

Bob helped set up the repo and wrote the first version of the release ZIP script. [`bob_task.md`](bob_task.md) documents that change alongside a second worked example (narrow-table PDF parsing), from problem to test results. Other parts of the app were built and refined outside that recorded Bob chat.

## Guardrail Test

Turn on **Test the guardrails** in **About CoverWell** to swap in an AI model that always lies — every made-up claim and number is blocked before reaching you, and the badge switches to **Fallback rules**.

## Testing

```bash
npm run check   # lint, types, tests and production build
npm run eval    # 98 test questions, without an AI model
```

Results on 2026-12-21, without an AI model: 142 of 142 unit tests pass, 98 of 98 test questions are answered correctly with 0 dangerous answers, and the right passage comes first for 26 of 26 searches. **This does not prove much.** We wrote the questions and the sample policies ourselves, and improved the app until they passed.

## Project Structure

```
├── src/
│   ├── agent/        # The agents. Start with agent.ts.
│   ├── documents/    # Turns a PDF or CSV into clauses, limits and claims
│   ├── news/         # Official health headlines
│   ├── lib/          # Cover and limits, health plan, storage, settings
│   ├── components/   # The screens
│   └── app/          # The page and the API routes
├── data/             # Health steps and guide, benefit names, test questions
├── public/samples/   # Two sample policies and a claims record (fictional)
├── tests/            # Unit tests and the test questions
├── docs/             # Proposal, architecture and demo video
├── config/           # Lint and test settings
└── scripts/          # Builds and checks a release ZIP
```

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains the design and lists each promise with the test that proves it.

## Technologies Used

TypeScript, Next.js and React, IBM Carbon Design System, unpdf, Zod, Vitest. Optional: any OpenAI-compatible AI service, and ElevenLabs voice.

## Known Limits

- Not tested on real insurers' policies. It can miss a benefit, so always check what was read.
- Text PDFs only, not scans or photos. It never diagnoses, and a clinician has not reviewed the health steps.
- A prototype for one computer, with no sign-in or cloud hosting.

## License

MIT License. See [`LICENSE`](LICENSE).
