# Gahonsh Super Agent

Two pieces, one shared brain.

## 1. `assets/js/super-agent.js` — the support agent

Answers from live data instead of a frozen FAQ:

| Intent | Source |
| --- | --- |
| milestone / payout / "kab milega" | `Contracts.getMyContracts()` + `Milestones.list()` |
| verification / KYC / badge | `Verification.mine()` |
| fees / commission | published policy on fees.html |
| jobs / projects | `Jobs.getOpenJobs()` |
| dispute / refund | dispute-policy.html |
| human / owner | escalation |

**Never dead-ends.** Anything it cannot answer becomes a support ticket through
`Support.open()`, or, if that is unavailable, is stored in
`localStorage.gahonsh_agent_escalations` (last 50) so nothing is silently lost.

**Read-only, except escalation.** The module writes no marketplace record; its
only write is the support ticket an unanswered question becomes. Every call is
wrapped, so a missing table or a signed-out visitor gets a plain sentence, never
a thrown error on the page.

## 2. `super-agent.html` — the owner console

Sign-in required; only `role = admin` or `owner` reaches the console. Everyone
else sees why, and a link to sign in. The gate reads the profile through
`Profiles.getMyProfile()`; `Auth.getMyProfile` does not exist, and calling it
made every owner look like a freelancer. On success the gate card is hidden
before the console is shown.

### Commands

```
verifications        pending identity documents
approve <id>         approve a verification      (typed confirmation)
reject <id> <reason> reject a verification       (typed confirmation)
disputes             open disputes
tickets              support inbox
reply <id> <text>    reply to a support ticket
media                media library
media add <url> | <caption>                      (typed confirmation)
media remove <n>                                 (typed confirmation + undo)
undo                 undo the last media removal
kpis                 headline numbers
<anything else>      answered by the support agent
```

### Why it is safe to give this to a person

Destructive-action patterns taken from current UX guidance (GitLab Pajamas,
Smashing Magazine, Zenity on agent tool misuse):

1. **Reads run immediately, writes never do.** A write first prints what will
   change and the exact phrase to type (`APPROVE <id>`, `REMOVE 3`).
2. **The consequence is named**, not implied: "Verification <id> approve hoga
   aur us user ko verified badge mil jayega."
3. **Undo where undo is possible.** Media removal keeps the last removed row and
   `undo` puts it back. Verification decisions are irreversible by design, so
   they get the typed phrase instead.
4. **Audit trail.** Every executed action appends to
   `localStorage.gahonsh_superagent_audit` (last 200) with a timestamp.
5. **Allowlist only.** The console cannot run arbitrary code, cannot touch files
   on disk, and cannot call any API outside `GahonshDB`.

### Media library

`media` lists the curated image URLs, `media add <url> | <caption>` appends one
after a typed `ADD`, and `media remove <n>` asks for `REMOVE <n>` and keeps the
removed row for `undo`. The table is `public.media_library`; only an admin may
read or change it, and a direct REST write is held to the same URL and caption
checks. This is a reference list, not an upload: no Storage bucket and no file
bytes are involved.

## Known limits

- The visitor-facing chat widget (`chat-widget.js`, 2580 lines with its own
  knowledge base) is **not** rewired to call this module yet. Doing that safely
  needs a read of its fallback path; blind patching a widget that sits on every
  page is not worth the risk.
- `Verification.decide()` and `Support.reply()` are admin-only in the service
  layer. If the signed-in account is not an admin, the console says the call
  failed instead of pretending it worked.
- Media library entries are stored in `public.media_library`, which is
  admin-only for both reads and writes. The offline engine keeps the same rows
  in browser storage, so the console still works when Supabase is unreachable.
  A URL is a reference to an existing image; the table stores no bytes.
