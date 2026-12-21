# Architecture

CoverWell HK is a preventive health companion that also reads your own medical policy. It is built as one small chat agent. This page describes it as it is built. One rule shapes it: **for answers, the model only chooses from a list. It never writes one.** The single place where it writes is a [reminder](#the-reminder-agent), which a person checks.

## One turn of the conversation

Every message goes through one function, `runTurn()` in [`src/agent/agent.ts`](../src/agent/agent.ts).

```mermaid
flowchart TD
    M[Message + state + policies] --> G[Input guardrail]
    G -->|looks like personal data| X[Blocked]
    G --> U{Danger signs?}
    U -->|yes| H[get_help]
    U -->|no| P[Planner: choose tools]
    P --> T1[make_health_plan, mark_done]
    P --> T2[search_documents<br/>RAG]
    P --> T3[check_benefit, check_remaining<br/>calculator]
    P --> T4[get_help, introduce, ask_to_clarify,<br/>set_reminder, show_health_news]
    T2 --> Q[Choose sentences by number]
    Q -->|found| W[Quote, word for word]
    Q -->|nothing answers it| N[Say that it is not there]
    T1 & T3 & T4 --> F[Fixed wording + numbers from code]
    H & W & N & F --> A[Answer marked AI-generated + new state]
    L[(Language model, optional)] -.-> P
    L -.-> Q
```

| Part | File in `src/agent/` | What it does | Without a language model |
|---|---|---|---|
| State | `state.ts` | What the conversation remembers | The same |
| Instructions | `instructions.ts` | Every prompt, in one place | Not used |
| Tools | `tools.ts` | What the agent can do | The same |
| Planner | `planner.ts` | Turns a message into tool calls, and checks them | `rules.ts` |
| Retriever | `retriever.ts` | Finds passages in the policy or the health guide | Keyword search |
| Quotes | `quotes.ts` | Chooses the sentences that answer, and copies them | The best section, only when it is a clear match |
| Wording | `wording.ts` | Every sentence the app says itself, in both languages | The same |
| Reminder agent | `reminder.ts` | Drafts a reminder, and checks it | The step and its official reason |
| Guardrail | `guard.ts` | Blocks or masks personal details | The same |
| Model | `llm.ts` | The only file that calls a model | Not used |

## How it avoids false information

Many apps let a model write an answer and then check it. A checker can compare numbers, but it cannot tell whether "you do not need a referral" is true. So this app takes away the chance to write.

1. **The model gets a numbered list and returns numbers.** `S3` means the third sentence. The app shows the real sentence from the document. A number that does not exist is dropped and counted in the trace.
2. **Whole sentences only.** A "not" is never cut off.
3. **An empty list is a good answer.** Then the app says that it could not find this, and suggests asking the insurer.
4. **Policy questions use the policy only.** With no policy, the app asks for one. It has no general insurance knowledge to fall back on.
5. **Verdicts, amounts and "how many are left" come from code** ([`cover.ts`](../src/lib/cover.ts)). When the policy does not state a value, it stays `null` and the app does not work with it.
6. **The source is always shown:** which policy, section and page.

**The cost:** answers are less chatty, and an English policy is quoted in English even when the question is in Chinese. **What it cannot fix:** the model can still choose a true sentence that does not answer the question, or the reader can misread a layout. That is why people check what was read, and why each answer is marked AI-generated.

## The reminder agent

Official news can bring a health step forward. The app then drafts a reminder for it.

```mermaid
flowchart LR
    N[Official headline] --> M{Is it about a step<br/>that is not done?}
    M -->|yes, by keyword| D[Agent drafts]
    D --> C{Check with code}
    C -->|pass| R{Second AI look:<br/>is it in the facts?}
    R -->|pass| P[Person reads, edits<br/>and chooses a day]
    C & R -->|fail| D
    C & R -->|fail twice| F[Fixed wording] --> P
    P --> I[Calendar file]
```

1. **Get the news.** [`feeds.ts`](../src/news/feeds.ts) reads the public feeds of the [Centre for Health Protection](https://www.chp.gov.hk/) every three hours, in both languages. It uses headlines from the last 14 days only, because the feed also holds old ones.
2. **Match it to a step.** [`match.ts`](../src/news/match.ts) uses fixed words, not AI. Avian flu never matches the seasonal vaccine, and a death is never used as a reason.
3. **Draft.** The agent sees the step, its official reason and the headline. It never sees a policy, a claim or a message.
4. **Check.** Code refuses new numbers, links, promises, diagnosis, talk of cost or insurance, frightening words and the wrong language. Then a second model call lists anything that the facts do not say. After two failed drafts, the app uses fixed wording.
5. **A person decides.** The draft is marked "Drafted by AI", next to the official headline. They can change it before it goes into a calendar.

**Why AI may write here, and not in an answer.** A reminder says "do this", and its facts are few and public. A wrong policy answer could cost someone money. **The checks are not proof.** The second look is also done by a model, so it can miss something. That is why the headline is always shown and the person has the last word.

**Alerts.** The app makes a calendar file, and the phone or computer gives the alert. Push notifications would need a server that is always on.

## Reading a document

| Step | Where | File |
|---|---|---|
| 1. Take the text out of the PDF, and mask names, HKID, phone and policy numbers | Browser | `file-to-text.ts`, `guard.ts` |
| 2. Split it into clauses at section numbers and table rows. Keep the page and both languages. | Browser | `clauses.ts` |
| 3. Find the clause for each of 15 benefits by keyword. The model may point to a clause that the keywords missed. | Server | `read-policy.ts`, `point-to-clauses.ts` |
| 4. Read limits, visits, dates and rules from those clauses with code | Server | `read-policy.ts`, `numbers.ts` |
| 5. The person checks the values next to the original words, and corrects them | Browser | `CheckDocument.tsx` |

In step 3, the model returns only a benefit id and a clause id. The same code reads the numbers either way, so the model cannot supply one.

Claims records are read in the browser only ([`read-claims.ts`](../src/documents/read-claims.ts)). **What is left** is the limit minus the claims that were *paid* in *this policy year*. Without a claims record, the app shows the limit and says that it cannot tell what is left.

If a policy gives a limit in one clause and excludes the same thing in another, the app does not choose. It says "ask your insurer" and shows both clauses.

## RAG: answers from trusted text

RAG means retrieval-augmented generation: find the right text first, then answer from it.

1. **Prepare.** A policy is split where its sections begin. [`data/health-guide.json`](../data/health-guide.json) holds short summaries of official pages, with links.
2. **Search.** Keyword search (BM25) finds exact words. Vector search finds similar meanings: "reimburse me" finds "When you get paid". The two rankings are merged, and the best four passages are used.
3. **Choose.** The model picks up to four sentences, or none.
4. **Quote.** The app shows them, highlighted. Each policy is searched by itself, because two policies can have different deadlines.

**Embeddings turn on by themselves.** On first use, the app asks the AI service for its models, prefers a multilingual embedding model and tries it. If there is none, search uses keywords only. Set `EMBEDDING_MODEL` to choose one yourself.

Vectors are kept in memory, by the text of the clause, so each clause is embedded once.

**RAG or a tool?** Use RAG when the answer is written down somewhere. Use a tool when the answer must be worked out.

[`tests/retriever.test.ts`](../tests/retriever.test.ts) tests the search on its own. If the right passage is not found, nobody can quote the right answer.

## Why it is built this way

The parts follow published advice on agents. These sources are worth reading before you design your own:

| Advice | Source | Here |
|---|---|---|
| Start with the simplest thing that works, and write it in plain code before using a framework | [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | One agent, no agent framework |
| An agent is a model, tools and instructions | [OpenAI, A practical guide to building agents](https://cdn.openai.com/business-guides-and-resources/a-practical-guide-to-building-agents.pdf) | `llm.ts`, `tools.ts`, `instructions.ts` |
| Add guardrails, sessions and tracing | [OpenAI Agents SDK](https://openai.github.io/openai-agents-python/) | `guard.ts`, `state.ts`, `Trace` in `agent.ts` |
| Turn language into tool calls, own your control flow, keep the agent stateless | [12-Factor Agents](https://github.com/humanlayer/12-factor-agents) | `planner.ts`, `runTurn()`, state in and state out |

**Is it a workflow or an agent?** It sits between the two. The model freely chooses up to three tools, but it does not see their results and choose again. No tool here needs the result of another one. If yours do, for example "find a clinic, then book it", put the planning step in a loop with a maximum number of rounds.

**When to use a framework.** Consider one when you need several agents, long-running jobs or approval steps. You will still need every part in the first table.

## State

The browser keeps everything and sends it with each message. The server returns the parts that changed and stores nothing.

- `profile`: age, and the date of each finished health step. Saved in the browser.
- `policies`: up to six, with the clauses, limits and claims from each document. Saved in the browser.
- `topic`: the last treatment and bill, so "What if I have no referral?" makes sense.
- `history`: the last 10 messages, for the model to read. Never saved.

When the agent cannot tell what a message means, it asks. It does not guess.

**Less is saved than is read.** [`storage.ts`](../src/lib/storage.ts) keeps the text and limits of each policy. For each paid claim of this policy year it keeps only the date, benefit and amount. It does not keep files, treatment descriptions, billed amounts, refused or old claims, messages, news or drafts. The three sample policies take about 15 KB.

## Health first

[`src/lib/health-plan.ts`](../src/lib/health-plan.ts) builds the year from [`data/health-steps.json`](../data/health-steps.json). It picks the steps for the person's age, marks what is done, and shows which policy pays.

- **The companion speaks first.** Prevention should not depend on somebody thinking of a question.
- **It works without a policy.** Insurance only adds "who pays?".
- **A model never adds a step.** Each one comes from an official Hong Kong source or from the policy.
- **A paid claim ticks off its step**, with the date of the claim.
- **A finished step comes back.** Flu returns each September, blood pressure and bowel screening after two years, and check-ups after one. `dueAgain` in the data file sets this.
- **Family plans are separate.** A parent's plan uses public programmes only.

**Safety.** Known danger signs, such as chest pain or thoughts of suicide, are checked before anything else, with or without a model. The answer is written by people and gives the 999 or 18111 number. The model can also choose `get_help` for wording we did not think of. Then no other tool runs.

## Promises, and what keeps them

| Promise | Enforced by | Proved by |
|---|---|---|
| A quote is always in the document, word for word | `chooseSentences()` returns sentences from its own list | `agent.test.ts`, and the eval checks every quote |
| The model never supplies an amount or a limit | `cover.ts` and `read-policy.ts` | `cover.test.ts`, `documents.test.ts` |
| Nothing is said about cover without a policy | `check_benefit`, `check_remaining` and `search_documents` | `agent.test.ts` |
| Without a claims record, nothing is called "left" | `whatIsLeft()` and `remainingMessage()` | `cover.test.ts`, `agent.test.ts` |
| The model cannot invent a bill | `planner.ts` drops a bill that the person never mentioned | `agent.test.ts` |
| A message cannot talk its way past an exclusion | `planner.ts` corrects the benefit when a keyword finds an exclusion | `agent.test.ts` |
| Known danger signs always reach real help | `planTurn()` checks them first | `agent.test.ts`, and the eval checks for the phone number |
| A drafted reminder has no number, promise or diagnosis that is not in its facts | `checkDraft()`, then fixed wording | `news.test.ts` |
| Headlines are official and never changed | `parseFeed()` accepts links to chp.gov.hk only | `news.test.ts` |
| Only what is needed is saved | `onlyWhatIsNeeded()` | `storage.test.ts` |
| Every answer is marked AI-generated | `AiLabel.tsx`, in `ChatPanel.tsx` | Browser walkthrough |
| A message with an identifier goes no further | Checked in the browser, then on the server | `agent.test.ts` |
| Logs hold no messages, answers or policy text | `logRequest()` accepts only the route, status, time and trace | Browser walkthrough |
| A half-set configuration stops at start-up | `check-config.ts` | `config.test.ts` |

## When something fails

| Problem | What the person gets |
|---|---|
| No model, the model is down, or it picks an unknown tool | Keyword rules |
| The model picks a sentence that does not exist | The best section, when it is a clear keyword match |
| No embedding model, or it fails | Keyword search |
| The news cannot be loaded | The next step of the year, and a note that the news is missing |
| Both drafts of a reminder are refused | Fixed wording |
| No ElevenLabs key, or it fails | The browser's voice, then highlighted text |
| The file is a scan, locked or too large | What is wrong, and what to do |
| The policy does not state a value | "Not found" on the check screen, and no sums that need it |
| The policy year has ended | "Add your new policy, or ask your insurer" |

## What leaves the computer

| Sent to | What | Not sent |
|---|---|---|
| Your own server | The masked text of the policy, claims, the last 10 messages, age, finished steps | The file |
| Language model, reading a policy | Up to 80 masked clauses | Claims |
| Language model, planner | The message and the last 10 messages, benefit names, which policies you added | Claims, age, finished steps |
| Language model, choosing sentences | The question and the passages found | The rest of the policy |
| Language model, drafting a reminder | One health step, its reason and one headline | Everything about the person |
| Centre for Health Protection | A request for its public feed | Everything about the person |
| Embedding model | The question, and the text that is searched | Claims |
| ElevenLabs | Recordings, and the sentences of an answer that is read aloud | Everything else |

With no keys, the only request to the outside is for the public news feed. Masking matches patterns only, so a name or a diagnosis can reach the AI service. Choose a service that does not keep prompts.

## Use this agent in your own project

Copy `src/agent/`, then:

| Keep | Replace with your own |
|---|---|
| `agent.ts`, `planner.ts`, `quotes.ts`, `retriever.ts` | `tools.ts`: what your agent can do |
| `llm.ts` | `instructions.ts`: what you tell the model |
| `guard.ts`, `reminder.ts` (change what `checkDraft()` refuses) | `rules.ts`: how it chooses without a model |
| `state.ts` (change the remembered fields) | `wording.ts`: what your app says |

To add an ability: write a tool in `tools.ts`, add a rule for it in `rules.ts`, then add a test to `agent.test.ts`. The agent loop does not change.

## Not built

Scans and photos (OCR), a database, sign-in, cloud hosting, push notifications, links to eHealth or to insurers. The request limit, the vectors and the spoken sentences are kept in memory, so the app must run as a single process.
