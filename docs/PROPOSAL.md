# Proposal: CoverWell HK

## Summary

CoverWell HK is a health companion for the public in Hong Kong. It opens with one good thing to do for your health today, chosen for your age from official sources. If you add your medical policy and claims record, it also tells you what is covered and what is left, in your policy's own words.

The goal is to move healthcare from reactive to continuous, preventive and AI-guided. The app speaks first, remembers what you have done, and never guesses.

## Problem

**Many people in Hong Kong miss preventive care that is free, subsidised or already paid for, because nobody shows them what to do next and what they can still use.**

| Pain point | Evidence |
|---|---|
| Illness is found late | 29.5% of people aged 15 to 84 have high blood pressure. More than 40% of them did not know until a government survey tested them ([Department of Health, 2020-22](https://www.info.gov.hk/gia/general/202605/17/P2026051700271.htm)). |
| Few people have a guide | Only about 23% have a family doctor of their own ([Primary Healthcare Blueprint](https://www.primaryhealthcare.gov.hk/bp/en/blueprint-2)). |
| Cover is hard to understand | 71% of employees mainly rely on their company's medical insurance ([FWD survey, 2026](https://www.thestandard.com.hk/finance/article/339878/Over-70-pc-of-HK-employees-rely-on-employer-provided-group-medical-insurance-FWD-survey)). 45% of adults were not clear what a deductible is ([Zurich survey, 2019](https://zurich.com.hk/en/about-zurich/news-and-announcements/2019/2019-1028)). |

Our three example users are an employee with company cover, an adult child who looks after a parent, and a person with a claim to make. They are our own examples, not from interviews.

## Proposed solution

1. **Today's step.** One vaccine, check, screening or public service, with an official link and a date. Finish it, and the next one appears.
2. **Official news.** A headline from the Centre for Health Protection can bring a step forward. An AI agent drafts a reminder, and the person edits it and saves it to their calendar.
3. **Your own policies.** Add a policy as a PDF and a claims record as a CSV. The file is read in the browser, and the person checks what was read next to the original words.
4. **Ask in your own words**, in English, Cantonese or a mix. The answer is a word-for-word quote with the section and page, or a sum done by code, such as "11 of 15 visits left".
5. **A plan for a parent**, with the public programmes for their age.

## How it stays safe

- **The model chooses. It never writes an answer.** It returns a tool, a clause or a sentence number, and the app copies the words from the document.
- **Health steps are fixed data.** Each has an official source and a date. A model never adds one.
- **Code owns every number.** If the policy does not say, the answer is "not found", never a default.
- **Danger signs go to real help first**, before any other answer.
- **Everything from AI is marked**, and it can be opened to see how it was made.
- **Data stays in the browser.** Names, HKID and policy numbers are masked before any text leaves it. It works with no keys at all.

## Scope

| In the prototype | Not built |
|---|---|
| Health steps for each age, a health guide, official news | Scans and photos (OCR) |
| Company and personal policies, claims, "what is left" | A database, sign-in or cloud hosting |
| Chat in English and Traditional Chinese, voice optional | Push notifications |
| Reminders as a calendar file | Links to eHealth or to insurers |

## How we would know it works

- **Reading accuracy.** Run the reader on policies from several insurers, with their owners' permission, and count what it misses.
- **Live model.** Record `npm run eval:llm` results with a real language model. So far only the no-model result exists: 98 of 98 questions correct with 0 dangerous answers. We wrote those questions ourselves, so the score proves little.
- **Behaviour change.** Give the app to a small group for three months and count the preventive steps they finish, against a group without it. We found no Hong Kong figure for how many people miss the check-ups they are entitled to.
- **Clinical review.** A doctor or nurse reviews the health steps and the danger signs.

## Risks

| Risk | What reduces it |
|---|---|
| The reader misreads a real policy | The check screen shows every number beside its original words. Two table layouts are tested, and more are needed. |
| The model quotes the wrong sentence | The source is always shown. If nothing is found, the app says so. |
| A reminder or health step is unsafe | Steps are fixed data. A draft is checked twice and edited by the person. Deaths and avian flu never trigger a step. |
| Private data leaks | Masking in the browser, no logging of messages or policy text, keys only on the server. |

## Status and next steps

A working prototype was built on 2026-12-20 and 2026-12-21. All 142 tests pass without any keys. It has not been tested with users or on real policies.

1. Test with real policies from several insurers.
2. Record a result with a live language model and a live embedding model.
3. Try it with five people, in both languages.
4. Ask a clinician to review the health content.
5. Read scans and photos.
