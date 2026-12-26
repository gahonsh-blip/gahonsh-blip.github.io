# Chat Assistant (Guided Tasks & Audits)

`chat-widget.js` is the site-wide assistant. It answers questions from a curated
knowledge base, runs guided tasks against the same `GahonshDB` services the page
forms use, and audits a profile or a job post with a deterministic score. It is
browser-only: no API key, no external LLM and no per-message cost.

## What it can do

| Task | Who can use it | What it asks / checks | Service call |
| :--- | :--- | :--- | :--- |
| **Post a job** | Client or admin | Paste a whole brief or attach a TXT/MD file; the parser extracts title, category, scope, pricing model, budget, duration, experience level and skills, asks only the gaps, then reviews and publishes | `Jobs.createJob()`, `Files.upload()` for an attachment |
| **Build / update profile** | Signed-in worker or client | Full name, professional title, location, skills and hourly rate (worker only), bio | `Profiles.updateMyProfile()` |
| **Profile check** | Signed-in worker or client | Scores name, title, location, skills, hourly rate, bio and resume; lists warnings and gaps | `Profiles.getMyProfile()` |
| **Fix my profile** | Signed-in worker or client | Asks only the gaps found by the profile check, then re-audits the saved profile | `Profiles.updateMyProfile()` |
| **Job post check** | Client or admin | Scores title, category, scope, budget, duration, experience level and required skills; lists gaps | `Jobs.getMyJobs()` |
| **Improve this job** | Client or admin | Asks only the gaps found by the job check, then re-audits the saved job | `Jobs.updateJob()` |
| **Upload resume** | Worker or admin | Reports the file already on record (name, size, date) with **View** and **Replace**, or opens the editor, watches for the upload and re-audits when it lands | `Profiles.uploadResume()` through the editor, then `Profiles.getMyProfile()` |
| **Submit a proposal** | Worker or admin | Job link or ID, bid, delivery days, cover letter | `Proposals.submitProposal()` |
| **Quote** | Anyone | Name, email and one line about the work | `contact_messages` lead |
| **Questions** | Anyone | Services, prices, timelines, samples, payment, process, guarantees | Knowledge base |
| **Find work / Find talent / My portal** | Anyone | No input; returns the right links | — |

### The resume step

A browser cannot type a file path into a chat box, so the bot does not pretend
to. It opens the profile editor, then polls `getMyProfile()` every 2.5 s for
three minutes and compares `resume_updated_at`. When the value changes it
confirms the file (name, size, date) and re-runs the check, so the score moves
from 90 to 100 in front of the member. The watch starts **before**
`openProfileModal()` is awaited: that promise settles when the editor closes,
so awaiting it first would only start the watch after the upload.

If a file is already on record, the step says so and offers **View my resume**
(a signed URL in a new tab, opened before the await so the popup is not
blocked), **Upload resume** to replace it, and **Check my profile**.

### The draft job check

Before a job is published, `renderTaskSummary()` scores the draft with
`auditJob(draftJobFromTask())` — the same rubric as a saved post — and prints
`Draft check: N/100` with the weak items. Publishing is not blocked; the check
tells the client what a freelancer would find thin.

### Paste a brief or attach a file

A client often arrives with a full job brief, not one field at a time. Pasting
it used to be answered with the website price card because "Full-Stack Web
Development" matched the web intent. `looksLikeJobBrief()` now runs after the
privacy guard and before keyword routing. It requires a long message (80+
characters) plus a job signal: a labelled section, or a project word with a
budget, duration or skills signal.

`parseJobBrief()` is deterministic and browser-only. It reads:

- **Title** from `Project Title` / `Job Title`, or the first meaningful line.
- **Category** from the brief, mapped to the six real `JOB_CATEGORIES` values.
- **Pricing model** from `Pricing Model` / `Pricing` / `Payment Type`.
- **Budget** only from a line that actually names a budget. A platform floor
  such as "minimum fixed budget of USD $20" is not the client's budget, so it
  is never copied into the field. A missing amount stays missing.
- **Duration** and **experience level** mapped to the values the job form
  accepts (`1 to 3 months`, `expert`, and so on).
- **Skills** from a `Skills` / `Preferred technologies` line or the known skill
  names in the text.
- **Scope** from `Detailed Scope` / `Scope` / `Project Description`; numbered
  requirements inside the scope are not mistaken for new headings.

The result seeds `startTask('job', { seed, smart: true })`. `askTaskStep()`
skips a field only when the seeded value passes the same parser a typed answer
would. The bot then asks only the missing fields, shows the normal review with
the draft score, and still waits for **Confirm** before `Jobs.createJob()`.

The paperclip opens a normal file picker. A TXT/MD/CSV/JSON brief is read
locally and parsed the same way. PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, ZIP and
image files are held as an attachment because the browser cannot read their
text reliably. The file is safety-scanned by the shared
`assets/js/file-transfer.js` scanner before it is held, blocked if the scan
fails, and uploaded to the new job with `Files.upload({ jobId, scope: 'job' })`
after the job is created. Executables and script extensions are refused before
the scan. There is no OCR and no server-side antivirus claim.

### Voice input and detector

The mic button in the composer lets a client or worker speak instead of typing.
The recognised text goes into the message box; it is **never sent
automatically**. The member reviews it and presses **Send**, so a misheard
sentence cannot become a job post or a proposal by itself.

The voice code lives in `assets/js/voice-input.js?v=2` and is loaded only when
the mic is first used. If it cannot load, the text box, file attachment and
every other chat action still work.

- **Browser support.** Chrome and Edge expose `SpeechRecognition`; Safari
  exposes `webkitSpeechRecognition`; Firefox may record audio but cannot turn
  it into text, so the bot says so and asks the member to type. There is no API
  key and no GAHONSH speech server.
- **Privacy.** The microphone stream is analysed in the page with the Web Audio
  API and is not uploaded to GAHONSH or stored. The browser's own speech
  service performs the transcription (for example Google on Chrome, Apple on
  Safari, Microsoft on Edge); only the text the member chooses to send reaches
  the site. The Privacy Policy names this browser service.
- **Language.** A language select offers 35 locales, including English (India),
  Hindi, Bengali, Marathi, Tamil, Telugu, Gujarati, Kannada, Malayalam, Punjabi,
  Urdu, Arabic, Spanish, French, German, Chinese, Japanese, Korean, Russian,
  Portuguese, Indonesian, Turkish, Vietnamese, Thai, Dutch, Italian, Polish,
  Persian, Hebrew, Kiswahili, Filipino and Nepali. The
  default follows the chat language (`gc_lang`) or `navigator.language`; the
  choice is stored as `gc_voice_lang`. The speech engine needs the language
  before recording starts, so changing it while recording cancels that take.
- **Recording length.** A take stops at **15 seconds**, so a continuous answer
  has room to finish. Four seconds of silence after speech also ends the take;
  the status line shows the seconds left. The limit is `MAX_RECORD_MS` in
  `assets/js/voice-input.js`, and `npm run test:voice` pins it.
- **Detector.** `analyzeFrames()` measures duration, speech duration, average
  speech RMS, peak RMS, silence, clipping, internal cuts and the largest gap.
  `assessVoice()` combines those audio metrics with the transcript confidence,
  word count, symbol ratio and script. It returns a `good`, `fair` or `poor`
  level and machine-readable reasons:
  - **No audio / too short:** no frame above the speech threshold, or under
    0.8 s of speech.
  - **Too quiet / quiet:** average speech level below 0.02 / 0.035.
  - **Clipped / too loud:** more than 8% clipped frames or a peak above 0.995.
  - **Cut / choppy:** four or more internal gaps, or one gap of 1.2 s or more.
  - **Transcript problems:** no words, only a word or two, more than 80 words,
    confidence below 0.4 (or below 0.65), more than 35% symbols, or an
    unsupported script.
- **What the UI does.** A good or fair take is placed in the box with a
  **Voice check** card showing length, volume, cuts, confidence and every
  reason. A poor take is shown in the card with **Use text**, **Record again**
  and **Cancel**, but the box is left unchanged. The member can always edit the
  text before sending.
- **Limit.** The detector judges recording quality and transcript confidence.
  It cannot know whether a sentence is factually correct or whether the member
  meant a different budget. That is why the text stays editable and the normal
  job review/Confirm gate remains.

`npm run test:voice` loads the real detector in a sandbox and verifies 190
cases: quiet, clipped, choppy, short, empty, low-confidence, multilingual and
good recordings, plus the normalisation and language helpers.

## How the audit scores work

The audit is deterministic and runs in the browser. It never calls an LLM.

- **Profile (worker):** name 10, title 20, location 10, skills 20, hourly rate
  15, bio 15, resume 10. **Profile (client):** name 20, title 25, location 15,
  company / about 40; a client profile has no resume item.
- **Job post:** title 15, category 5, scope 30, budget 15, duration 10,
  experience level 10, required skills 15.
- A `warn` item earns half its weight (for example, a generic job title or a
  very short bio). A `missing` item earns zero. The score is
  `earned / possible`, rounded to 0-100.
- Resume status is only scored when the data says it is known. An older
  deployment without `has_resume` cannot be guessed, so the item is omitted
  from the denominator instead of being counted as a failure.
- Generic titles ("Freelance Specialist", "Developer") are flagged. A specific
  role and speciality ("Senior Excel Automation Specialist") passes.
- A job scope under 120 characters is a gap. A longer scope that names the
  deliverable, tools and success criteria scores.
- The audit shows **Fix my profile** / **Improve this job** only when a fixable
  gap exists, and **Upload resume** when the resume is the remaining gap.

## Rules and safety

- Sign-in is required for profile, job, proposal and resume actions. The bot
  opens the normal auth modal and offers a **Continue** action afterwards.
- **Self-only reads.** Every check reads the signed-in account: the profile
  audit uses `Profiles.getMyProfile()`, the job audit uses `Jobs.getMyJobs()`.
  No code path accepts a user id, an email or a name from the message, and
  `asksAboutSomeoneElse()` refuses a question aimed at another member before
  intent routing runs. A refused question names the in-site message thread as
  the right way to reach that person.
- Role checks mirror the services: jobs and job checks need a client or admin
  account, proposals and resumes need a worker or admin account.
- The bot never asks for a password, never handles payments and never approves
  accounts. It cannot bypass the site rules or RLS policies.
- Every value the user or database supplies is escaped with `escapeHtml()`
  before it reaches the chat log. The write itself goes through the same
  service and policy as the page form.
- Signing out, or switching to another account, clears the visible chat and the
  stored `gc_hist` history. An in-flight audit or save is tied to the account
  that started it with `chatEpoch`, so a late response cannot show the previous
  user's profile or job in the cleared chat.
- The offline fallback works because the bot calls `GahonshDB`, which routes to
  `marketplace-local.js` when Supabase is unreachable.
- Task state is kept in memory only. Chat history is stored in `localStorage`;
  an unfinished task is not restored after a reload, and auth changes clear it.
- The chat panel sits at `z-index: 99998`, below the auth and profile modals
  (`99999`), so those dialogs are never covered.
- A job can be selected for a check by its number, title, a job ID, or a link.
  `extractJobId()` accepts UUIDs, `job-*` IDs and the demo `demo-job-*` IDs used
  by the offline engine.

## Commands

Natural language works in English, Hindi or Hinglish. Examples:

- `post a job`, `job post karna hai`, `जॉब पोस्ट करो`
- `build my profile`, `mera profile update karo`, `प्रोफाइल बनाओ`
- `check my profile`, `profile check karo`, `प्रोफाइल चेक करो`
- `mera profile kitna set hai`, `profile set hua hai ya nahi`, `mera profile report do`,
  `प्रोफाइल कितना सेट है` — the status phrasings. These used to start the
  profile wizard because `mera profile` was one of its keywords; they now run
  the check.
- `check my job post`, `job post check`, `मेरा job post चेक करो`,
  `mere project me kya kami hai`, `project posting me kya kami hai`,
  `प्रोजेक्ट में क्या कमी है` — clients ask about a "project" or a "posting".
- `fix my profile`, `profile fix`, `प्रोफाइल ठीक करो`
- `improve this job`, `job fix`, `job post ठीक करो`
- `upload resume`, `resume upload`, `रिज्यूमे अपलोड`
- `submit a proposal`, `proposal bhejna hai`, `bid karna`
- paste a full job brief (with `Project Title`, `Budget`, `Duration`, `Scope`
  or similar headings) — the bot extracts it and asks only the gaps
- `what can you do`, `kya kar sakta hai`, `मैं क्या कर सकता हूँ`
- `cancel`, `skip`, `yes`, `edit`

During a task, the next message is treated as the answer to the current step.
Every step carries three buttons: **Continue** accepts what is there (the text
in the box, else the value already saved) and moves on, **Skip** leaves this
field alone, and **Cancel** stops the task. A required field that is still
empty shows only Continue and Cancel, because skipping it could never save.
**Edit** restarts the questions and **Confirm** saves.
Devanagari is matched after preserving combining marks, so `प्रोफाइल` and
similar words work.

## Notifications and email

A proposal writes a `notifications` row for the client in both engines (the
`notify_on_proposal_change` trigger on Supabase, `pushNotification()` offline).
`notification-bell.js` puts a 48 px bell with the unread count on every page for
a signed-in member, and links to `marketplace-dashboard.html#notifications`.

Email is the studio's Formspree form, because the site has no mail server.
`GahonshAlerts.proposalSubmitted()` posts the project title, the bid, the
delivery time and the job link to the studio inbox. It sends no member email,
phone or resume, it is fire-and-forget, and it fires from both the page form
(`assets/js/job-details-flow.js`) and the chat. **Automatic email to the client
still needs a mail provider**; until one is configured, the client is notified
in the portal and the studio is notified by email.

## Testing

Run `npm test` for the static checks (a11y, security, schema, the offline
engine, the page content, the chat router and the voice detector). `npm run test:chat` loads the
real keyword table and the real scorer from `chat-widget.js` and asserts that
each phrasing reaches the intended intent, that the privacy guard blocks
third-party questions, and that a step always offers Continue, Skip and Cancel.

The guided flows and audits also need a browser:

1. Start the preview server with `npm run dev`.
2. When the Supabase project is unreachable, the marketplace uses the demo
   accounts: `aditya@freelancer.demo` / `demo1234` (worker) and
   `apex@client.demo` / `demo1234` (client).
3. Open the chat and run a task from the quick-action chips. The demo job
   `demo-job-1` is a useful link for the proposal and job-check flows.
4. Check the audit in light mode and at a 390 px viewport: the warning and
   missing colours must stay readable and the chips must keep a 48 px target.

`npm run test:voice` runs the real `assets/js/voice-input.js` detector against
190 audio/transcript cases. `npm run test:chat` also asserts the asset wiring (every page with the chat
loads the bell exactly once), that the resume step keeps its force flag and its
watcher, that the summary scores the draft, that both proposal paths raise the
alert, and that a pasted brief extracts only what it says. The brief tests use
a real client-style brief: the platform `$20` minimum is not mistaken for the
budget, numbered scope requirements stay in the scope, and only the missing
field is asked. File tests use fake `File` objects: a TXT brief starts the smart
flow, a binary file is held for upload, a script is refused, an oversized file
is refused, and a safety-scan rejection starts no task.

The security check scans `chat-widget.js` for unescaped values reaching
`innerHTML`, so keep user input behind `escapeHtml()` or set it with
`textContent`.

## Code map

- `chat-widget.js` — widget shell, knowledge base, audit engine
  (`auditProfile`, `auditJob`, `auditScore`), guided flows
  (`startProfileAudit`, `startJobAudit`, `startProfileFix`, `startJobFix`),
  the pasted-brief parser (`looksLikeJobBrief`, `parseJobBrief`), the file
  handler (`handleBriefFile`, `uploadPendingJobFile`), job picker,
  `extractJobId` and the auth-change guard (`chatEpoch`).
- `assets/js/file-transfer.js` — the shared browser safety scan
  (`scanFile`) and the contract file panel. The chat loads this file only when
  a file is selected, then calls the same scan before holding the attachment.
- `assets/js/voice-input.js` — the microphone recorder, Web Audio quality
  detector and browser speech recognition wrapper (`GahonshVoice`).
- `auth.js` — `GahonshAuthUI.ensureCurrentUser()`, `openAuthModal()` and
  `openProfileModal()` used by the bot.
- `supabase-client.js` / `marketplace-local.js` — the services the tasks call,
  including `Jobs.updateJob()` for the job-fix flow.
- `docs/marketplace-schema.sql` — the tables, policies and RPCs behind them.
- `docs/BUG_REPORT.md` — the audit and the bugs fixed in this pass.


### 22 December 2026 — Assistant panel and voice capture repair

- The chat panel was anchored to a floating root with a double bottom offset, leaving an unnecessarily large gap and allowing the message log's flex min-content height to push the header outside the viewport. The panel is now fixed to the viewport with safe-area-aware right/bottom offsets, viewport-constrained height, and `min-height: 0` on the scrolling log. This keeps the header, transcript, language selector and composer inside the visible panel at desktop and mobile sizes.
- Chrome/Edge can terminate the speech-recognition service with a `network` error while the microphone's Web Audio stream remains active. Previously `recognition.onend` immediately stopped the whole session, often producing a misleading sub-second recording. A recognition network failure now leaves audio capture running until the normal silence or 15-second stop; the result explains the browser speech-service connection issue and offers Windows voice typing (`Win + H`) as a no-cost fallback. No audio is uploaded to GAHONSH.
- Bumped the lazy voice module URL to `voice-input.js?v=3` to avoid stale browser cache.
- Verification: `npm run test:voice`, `npm run test:chat`, `npm run lint`, and full CI. Live microphone permission and speech-service availability still require a real browser on the user's machine.


### 25 December 2026 — Assistant mobile typing and voice diagnostics

- Bumped the lazy-loaded voice module cache key to v3 so deployed clients do not keep using an older cached recognizer after a fix.
- Made the assistant composer explicitly mobile-keyboard friendly: text input mode, sentence capitalization, send-key hint, spellcheck, 16px font to avoid iOS zoom, selectable text, pointer interaction and explicit focus on pointer-down.
- Kept microphone capture independent from browser speech-recognition errors. The browser's speech service can fail while the local audio stream is still active; the UI should distinguish this from a microphone failure and provide a clear fallback rather than claiming that no audio was captured.
- Limitation: actual transcription depends on the browser/device speech service and must be verified on a real device. The website does not upload microphone audio to GAHONSH.


### 26 December 2026 — Live voice typing and transcription diagnostics

- Speech-recognition interim results are now mirrored into the assistant message input while the user speaks, so voice input visibly types into the same composer.
- The input's prior text is preserved and restored if the browser returns no transcript; recognized text remains editable before sending.
- Distinguish microphone capture from browser speech-to-text failure. A `network` or `no-speech` result now explains that audio may have been captured while the browser returned no words, and points to the device keyboard microphone as a fallback.
- This does not replace the browser's speech service. End-to-end transcription must still be verified on a real phone/browser with network access and microphone permission.
