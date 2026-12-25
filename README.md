# Gahonsh Freelancing & Marketplace

> **Repository audit — 25 December 2026:** See [the dated bug and release-gate audit](docs/BUG-AUDIT-2026-12-25.md). A passing CI run is not proof that live Supabase, Cloudflare, payment, email, or authenticated browser workflows are operational.

Modern agency website & freelance marketplace for **GAHONSH FREELANCING**, delivering specialized digital solutions in Excel automation, PDF/PPT engineering, full-stack web software, Python/AI workflows, and connecting clients with verified freelance specialists worldwide.

The platform is designed with a lightweight zero-build client-side architecture and connects with **Supabase** for user authentication, job postings, proposal submissions, contracts, and role-based access control (RLS). The current public site is hosted at `https://gahonsh-blip.github.io/`; see the audit's hosting-policy gate before treating this as an approved long-term commercial hosting arrangement.

---

## 🌟 Key Features

### 1. Agency & Marketing Website
- **Home (`index.html`)** — Hero showcase, live stat counters, service pillars, marketplace discovery CTA, customer testimonials, and interactive FAQ.
- **About (`about.html`)** — Company story, trust promises, standard operating procedures, mission/vision.
- **Services (`services.html`)** — 6 interactive flip-card service suites (Excel Automation, Web Development, PDF Layouts, Presentation Systems, AI Automations, Digital Branding).
- **Portfolio (`portfolio.html`)** — Filterable showcase with category tabs (Excel, PDF, Web) and asset downloads.
- **Pricing (`pricing.html`)** — Transparent fixed & hourly tier options with feature matrices.
- **Contact (`contact.html`)** — Direct Formspree inquiry form, embedded Google Maps, instant WhatsApp deep links.
- **Global Theme Engine (`theme.js`, `theme.css`)** — Dark/Light mode toggle with persistence across pages.

### 2. Upwork-Style Freelance Marketplace
- **Find Work & Job Feed (`jobs.html`)** — Search, category/experience/job-type filters, saved searches/job alerts, proposal counters, and project exploration.
- **Project Catalog (`catalog.html`)** — Freelancer-published fixed-price packages with Basic/Standard/Premium tiers, delivery days, revisions, skills, and request-to-brief flow.
- **Project Details & Bidding (`job-details.html`)** — Scope requirements, required skills, client credibility card, and proposal submission.
- **Post a Job (`post-job.html`)** — Project creation with skill tagging, budget limits, duration estimates, and publication.
- **Find Verified Talent (`find-talent.html`)** — Freelancer directory with skills, hourly rates, and outreach.
- **Marketplace Dashboard (`marketplace-dashboard.html`)** — Client and freelancer project, proposal, and contract views.
- **Authentication (`auth.js`, `supabase-client.js`)** — Client/freelancer authentication, profile management, navigation badges, and demo fallback.

### 3. Project File Transfer & Archive Safety
- Contract file transfers can use the Cloudflare R2 multipart-transfer service when configured.
- ZIP archives receive bounded browser checks and independent Worker-side checks.
- Nested ZIP/RAR/7Z/TAR/GZ archives are intentionally blocked.
- Browser-side `clean` is a structural pre-check only, not an antivirus verdict. R2 antivirus release requires the configured live Queue consumer and a definitive ClamAV verdict.
- See `docs/FILE-TRANSFER-SAFETY.md` and `docs/FILE-SAFETY.md` for the separate transfer runbook and file-safety model.

---

## 🏗️ Architecture & Security Model

| Component | Implementation |
| :--- | :--- |
| **Frontend Runtime** | Vanilla HTML5, CSS3 Custom Properties, Modern JavaScript (ES6+) |
| **Authentication & DB** | Supabase Auth + PostgreSQL + Storage |
| **Security & Privacy** | Row-Level Security (RLS); public browser key only |
| **Demo Fallback** | Interactive demo mode when database credentials are not configured |
| **Forms & Inquiries** | Formspree endpoint + WhatsApp link generation |
| **R2 File Transfer** | Cloudflare Worker + private R2 + Queue-based scanner source implementation; live activation is a separate release gate |

---

## 🚀 Getting Started

### Local Preview (Node.js)
```bash
npm ci
npm run dev
```
Open **http://localhost:3000** in your browser.

### Local Preview (Python / Static Server)
```bash
python3 -m http.server 8000
```
Open **http://localhost:8000** in your browser.

### Repository checks
```bash
npm run lint
npm run build
npm test
```
The full test command includes source, SQL, file-transfer, security, and marketplace regression checks. It does not replace authenticated browser or live-service verification.

---

## 🗄️ Supabase Setup and Migration Safety

1. Create or select the intended Supabase project.
2. For a **brand-new empty project only**, review `docs/marketplace-schema.sql` and the setup guide before applying the initial schema.
3. For an **existing or production project**, use the reviewed incremental migrations in `supabase/migrations/`. Check the migration ledger, backups, data impact, and rollback plan first. **Do not blindly re-run the full schema script against an existing production database.**
4. Configure the Supabase project URL and public anon/publishable key using the documented setup flow. Never put a service-role key in browser code.
5. Configure email and other optional integrations only after reviewing their separate deployment and secret requirements.

See `docs/SETUP.md`, `docs/DATABASE.md`, and the dated audit for the current release gates.

**Lead files.** `docs/leads/clients.csv` and `docs/leads/freelancers.csv` are research datasets, not a verified contact list. Read `docs/leads/README.md` before use.

---

## 📁 Repository Structure

```
.
├── index.html
├── jobs.html
├── job-details.html
├── post-job.html
├── find-talent.html
├── marketplace-dashboard.html
├── auth.js
├── supabase-client.js
├── supabase-config.js
├── cloudflare/file-transfer-worker/
├── scanner/
├── tests/
├── scripts/
├── docs/
│   ├── marketplace-schema.sql
│   ├── SETUP.md
│   ├── DATABASE.md
│   ├── FILE-SAFETY.md
│   ├── FILE-TRANSFER-SAFETY.md
│   └── BUG-AUDIT-2026-12-25.md
├── supabase/functions/
├── supabase/migrations/
└── package.json
```

---

## 📌 Implementation Status & Remaining Tasks

- Source-level marketplace modules and regression scripts are present in the repository.
- The latest main-branch CI run must be checked on the exact commit before release; see the audit for its observed state and previous passing baseline.
- Live Supabase function grants, migration ledger, Cloudflare Queue/scanner secrets and deployed Worker version, browser journeys, payment/email delivery, and hosting-policy eligibility remain separate verification or owner-approval gates.
- No claim of complete production readiness is made solely from source checks or CI.

---

## 🛡️ License & Contact

Developed for **Gahonsh Freelancing**.  
Official Support: `gahonsh@gmail.com` | WhatsApp: `+91 88251 83628`
