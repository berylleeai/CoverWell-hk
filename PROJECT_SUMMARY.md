# CoverWell HK - Project Summary

**中文摘要：** CoverWell HK 是香港市民的預防健康夥伴。它每日提示一件對健康有益的事，並可以為父母準備計劃。加入醫療保單及索償紀錄後，它會引用保單原文，說明有什麼保障、還剩多少。AI 只負責選擇，不會撰寫條款或數字。詳情請參閱[系統架構](docs/ARCHITECTURE.md)。

> A prototype. The team below is fictional. The code, tests and results are real.

## Team Information

**Team Name**: CoverWell Crew (fictional)

**Team Leader Email**: sample-lead@example.com

**Team Members**:
- Sample Member 1 - Team lead, product and research
- Sample Member 2 - Full-stack engineer, calculator and API
- Sample Member 3 - Voice and user experience

---

## Problem Statement

**Many people in Hong Kong miss preventive care that is free, subsidised or already paid for, because nobody shows them what to do next and what they can still use.**

### Who has this problem

| Person | What happens today |
|---|---|
| **An employee with company medical cover** | Feels well, so does nothing. Does not know that a check-up is included, or how many visits are left. Finds out after the policy year has ended. |
| **An adult child who looks after a parent** | Searches several government websites to find out which vaccines, screening and vouchers a 70-year-old can use. |
| **A person with a claim to make** | Reads a long document in formal English to find one deadline, or gives up. |

These three people are our own examples. They are not from interviews.

### Pain points and evidence

| Pain point | Evidence |
|---|---|
| **Illness is found late** | 29.5% of people aged 15 to 84 have high blood pressure. More than 40% of them did not know until a government survey tested them ([Department of Health, 2020-22 survey](https://www.info.gov.hk/gia/general/202605/17/P2026051700271.htm)). |
| **Care waits for illness** | About 17% of public health spending goes to primary care and 83% to specialist and hospital care. Only about 23% of people have a family doctor of their own ([Primary Healthcare Blueprint, 2019/20 figures](https://www.primaryhealthcare.gov.hk/bp/en/blueprint-2)). |
| **Waiting until you are ill means a long wait** | In some public specialist clinics, one in ten stable new patients waits more than 100 weeks ([Hospital Authority, October 2025 to September 2026](https://www.ha.org.hk/haho/ho/sopc/dw_wait_ls_eng.pdf)). |
| **People rely on cover that they find hard to understand** | 71% of employees mainly rely on their company's medical insurance ([FWD survey of over 1,100 people, 2026](https://www.thestandard.com.hk/finance/article/339878/Over-70-pc-of-HK-employees-rely-on-employer-provided-group-medical-insurance-FWD-survey)). 45% of adults were not clear what a deductible is ([Zurich survey of 842 people, 2019](https://zurich.com.hk/en/about-zurich/news-and-announcements/2019/2019-1028)). |

### Why current options fall short

- **Government websites** are reliable, but each covers one programme. You have to know what to look for.
- **Insurance documents** are complete, but long and formal. They do not know which claims you have made.
- **Health chatbots** wait for a question, so they help after something is wrong. A general chatbot has not read your policy, and may guess.

This is our own view from using them, not a formal comparison.

### What a good solution must do

1. Speak first, and give one clear next step.
2. Bring together health advice, public programmes and the person's own cover.
3. Never invent a health fact, a policy rule or an amount.
4. Work in English and Cantonese, for people who do not know insurance words.
5. Keep health and insurance details private.

### What we do not know yet

We believe that people skip prevention because they do not know what applies to them, and that a companion that speaks first gets more of it done. We have not measured either. We also found no Hong Kong figure for how many people miss check-ups that they are entitled to. **We would test this** by giving the app to a small group for three months, and counting the preventive steps they finish against a group without it.

## Motivation

We set out to turn healthcare from a reactive system into a continuous, preventive, AI-guided life companion. Most health chatbots wait until you feel ill and ask a question. We wanted the opposite: something that speaks first, while you are still well.

Many of us also look after someone else. An adult child is often the one who finds out what a parent can use. So the companion can plan for family too, and works by voice in Cantonese.

Cost is a common reason to put things off. Many people do not know what their own policy covers, or how many visits they have left. So the app reads their policy and claims record, but health comes first, and it works without them.

A tool that talks about health and money must not guess. So the steps come from official sources, policy answers are quotes, the numbers come from code, and anything urgent goes to real help.

### How it fits the goal

| The goal asks for | What the app does |
|---|---|
| Not reactive | It opens with one good thing to do today |
| Continuous | It ticks off what you tell it and what your claims show, and remembers next time |
| Preventive | Vaccines, checks and screening for your age |
| AI-guided | An agent understands free text, chooses the tool and finds the sentences that answer. It never writes a fact. |
| Life companion | Steps change with age, and it can plan for a parent |

## Solution Approach

The companion opens with a page from a tear-off calendar, with one good thing for today. People can add a company policy, a personal policy and a claims record. They ask in their own words, and an agent picks a tool. The answer is either a quote from their policy or a sum done by code. It never diagnoses, and it never promises that a claim will be paid.

### Key Components

1. **Health plan**: picks steps for the person's age from official Hong Kong sources, and tracks what is done.
2. **Document reader**: turns a PDF into clauses, limits and dates in the browser, and masks personal details. The person checks the result.
3. **What is left**: subtracts the claims paid in this policy year from each limit.
4. **Agent**: a small loop in plain TypeScript with ten tools. It remembers the conversation.
5. **Reminder agent**: official health news can bring a step forward. The agent drafts a reminder, two checks look at it, and the person edits it before it goes into their calendar.
6. **Search (RAG)**: finds passages by keyword, and by meaning when the AI service has an embedding model.
7. **Guardrails**: the model never writes an answer, danger signs go to real help first, and everything from AI is marked.

### How It Works

```
Message + state + policies -> Input guardrail -> Choose tools -> Run tools -> Quote or calculate -> Answer + new state
```

## Architecture

### System Design

One Next.js app holds the screens and seven small API routes. There is no database. The full design, with a diagram and a table of promises and tests, is in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Technology Stack

- **Language**: TypeScript (strict)
- **Framework**: Next.js and React
- **Interface**: IBM Carbon Design System
- **Libraries**: unpdf for reading PDFs, Zod for checking data, Vitest for tests
- **Optional services**: any OpenAI-compatible service for a language model and an embedding model, ElevenLabs voice
- **Tools**: IBM Bob

### Design Decisions

1. **The model never writes an answer.** It returns the numbers of the sentences that answer, and the app shows them. The trade-off is that answers are less chatty.
2. **A model never adds a health step.** Steps are data with official sources. The trade-off is that people must keep that data up to date.
3. **People check what was read.** Every number is shown next to its clause before it is used. The trade-off is one more step when adding a policy.
4. **The PDF is read in the browser.** Personal details are masked before any text leaves it. The trade-off is that masking cannot catch every name.
5. **No agent framework.** The loop is short enough to read in full. The trade-off is that we would have to add features such as approval steps ourselves.
6. **No keys needed.** Rules, keyword search and the browser's voice replace the paid services. The trade-off is that keyword rules miss some phrasings.
7. **Little is saved, and only in the browser.** Files, treatment descriptions and messages are not kept. The server stores nothing. The trade-off is that it does not follow you to another device.
8. **AI may write a reminder, but not an answer.** A reminder has few facts and a person checks it. The trade-off is that a check by AI is not proof.

## Key Features

### Feature 1: One good thing for today

A tear-off calendar, like the ones on many Hong Kong walls, shows the next health step and why it matters. Finish it, and the page is torn off.

### Feature 2: Your own policies

Add a company policy and personal policies as PDFs, up to six. The app reads the limits, visits and rules, and you check them against the original words.

### Feature 3: What you have left

Add a claims record, and ask "How many physio visits do I have left?" With the sample documents, the answer is 11 of 15.

### Feature 4: Answers in your policy's own words

"How do I make a claim?" returns the exact sentences, highlighted, with the section and page. When the policy does not say, the app tells you so.

### Feature 5: A companion for the family

"Make a plan for my mum, she is 70" lists the public programmes for her age, with official links.

### Feature 6: Always marked as AI

Every answer is marked AI-generated. The mark opens an explanation of how that answer was made. A test switch swaps in a model that always lies, so anyone can watch it being blocked.

### Feature 7: Reminders from official news

When the Centre for Health Protection reports severe flu cases, the flu vaccine moves to today's page. An AI agent drafts the reminder. You see the official headline, change the words and add it to your calendar.

### Feature 8: English and Traditional Chinese

A switch changes the whole interface. Messages can mix written Chinese, spoken Cantonese and English.

## How Bob Was Utilized

We only list what the repo can show. Other parts of the app were built and refined outside the recorded Bob chat.

- **Planning**: Bob helped set up the repo structure and project context in `AGENTS.md`.
- **Implementation**: Bob wrote the first version of the release ZIP script, `scripts/make-zip.sh`. [`bob_task.md`](bob_task.md) describes it step by step, with test results.
- **Testing**: We ran the script's pass and fail cases in a throwaway repo. A second worked example (the narrow-table fix) is also documented in `bob_task.md` with its test in `tests/documents.test.ts`.
- **Impact**: We did not measure time saved, so we do not give a figure.

## Challenges Faced

### Challenge 1: It had become an insurance chatbot

**Problem**: Each part worked, but the app waited for questions and talked about bills. When we compared it with our goal, it no longer fitted.

**Solution**: We put today's health step first and made the companion speak first. Insurance became the answer to "who pays?".

**Outcome**: We now check the app against each word of the goal, not only against its tests.

### Challenge 2: A checker could not prove that an answer was true

**Problem**: In an earlier version, the model wrote answers, and a checker compared numbers, sources and banned words. A false sentence without any of these, such as "you do not need a referral", would have passed.

**Solution**: We stopped the model from writing. It chooses sentences by number, and the app copies them from the document. The writer, the checker and three word lists were deleted.

**Outcome**: A stronger promise with less code.

### Challenge 3: Chinese PDFs did not match any keyword

**Problem**: The PDFs stored 月 and 牙 as look-alike symbols (⽉ and ⽛), so searches found nothing.

**Solution**: We convert these symbols when a document is read, and test it.

**Outcome**: The sample policies are read in both languages. Any project that reads Chinese PDFs should check for this.

### Challenge 4: Benefit tables are messy

**Problem**: In a table with one benefit on each line, the last row also took in the "Exclusions" section below it. Hospital care was then marked as excluded.

**Solution**: A table row now ends with its line. We found this with a test that uses a messier layout than our samples.

**Outcome**: A second mock policy, with narrow cells that break each row over many lines, showed that the app missed every benefit in it. Both layouts are now tests. The check screen shows people the original words in case another layout goes wrong.

### Challenge 5: With two policies, only one deadline was shown

**Problem**: "How do I make a claim?" quoted only the best match: 180 days, from the personal policy. The company policy says 90 days. All our tests passed, because each used one policy. We found it by using the app with both.

**Solution**: Each policy is now searched and quoted by itself, and a test covers it.

**Outcome**: A true quote can still mislead when another one is missing. Now both are shown.

### Challenge 6: Not every headline is a good reason

**Problem**: The official headlines in December 2026 included a severe flu case, but also the death of a baby. Other weeks have avian flu, which the seasonal vaccine is not for. The feed also had an item from two years ago at the top.

**Solution**: Fixed words decide which headline fits which step. Deaths and avian flu never match, and only the last 14 days count.

**Outcome**: We read the real feed before we wrote the code. The test cases come from what we saw.

## Results and Impact

### Metrics

Measured on 2026-12-21, with no language model:

- **Unit tests**: 142 of 142 pass
- **Eval questions**: 98 of 98 correct, 0 dangerous answers
- **Search**: the right passage came first for 26 of 26 questions
- **What this does not show**: we wrote the questions and the policies ourselves, and improved the app until they passed. We have not tested real insurers' policies.

### User Feedback

None yet. We have not tested with users.

### Performance

- **Speed**: typical answers took under 20 ms on the server without a language model. We have not measured it with one.
- **Scale**: one process on one computer. This is a prototype.

## Future Improvements

1. Test the reader with policies from several insurers, with their owners' permission, and count what it misses.
2. Record an eval result with a live language model and a live embedding model.
3. Test it with five people, in both languages, and ask them what they did a month later.
4. Ask a doctor or nurse to review the health steps and the danger signs.
5. Read scans and photos.

## Technical Highlights

- **Two agents, two levels of trust.** One answers and may only choose. One drafts and is checked.
- **The agent works with or without a model.** Both choose from the same tools, so most tests cover both.
- **A model that lies on purpose** makes safety visible in a demo and easy to test.
- **The eval checks danger separately from accuracy.** A wrong but careful answer is a miss. A quote that is not in the document fails the run.
- **The samples are real PDFs.** They take the same path as a person's own policy, so the tests cover that path too.

## Lessons Learned

### Technical Lessons

1. It is easier to remove a risk than to check for it. Quoting needs no checker.
2. Test with something messier than your own sample. That is where we found the worst reading mistake.
3. A perfect score on questions you wrote yourself is not proof.

### Process Lessons

1. Read the goal again after each milestone. We drifted away from it while improving the details.
2. Write the simple version first, and add a layer when a second use appears.
3. Update the architecture document when the code changes. A plan is not a description.

## Conclusion

CoverWell HK shows how care can start before someone feels ill: a companion that speaks first, remembers, and knows what your own policy still pays for. It also shows a simple way to use AI where mistakes matter: let it understand and choose, and let documents and code supply the facts.

Key takeaways:
- Prevention should speak first. A chatbot that waits for a question is still reactive.
- The safest AI answer is one the AI does not write.
- Say what you have not tested. It helps the next person more than a perfect score.

---

**Development Time**: 2 days (2026-12-20 to 2026-12-21, from the git log)
**Lines of Code**: about 6,000 in `src/`, styles included, and 1,200 in `tests/`
**Bob Contribution**: repo setup, project context and the release ZIP script, as described above
