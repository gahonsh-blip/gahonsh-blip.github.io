# Gahonsh Freelancing & Marketplace

> **Current audit:** 25 December 2026 — see [Repository Bug Audit](docs/BUG-AUDIT-2026-12-25.md) for verified source findings, CI evidence, open risks, and release gates. A passing CI run does not by itself prove live Supabase, Cloudflare, payment, email, or browser workflows.

Modern agency website & freelance marketplace for **GAHONSH FREELANCING**, delivering specialized digital solutions in Excel automation, PDF/PPT engineering, full-stack web software, Python/AI workflows, and connecting clients with verified freelance specialists worldwide.

The platform is designed with a lightweight zero-build client-side architecture that runs seamlessly on **GitHub Pages** (`https://gahonsh-blip.github.io/`) and connects securely with **Supabase** for user authentication, job postings, proposal submissions, contracts, and role-based access control (RLS).

---

## 🌟 Key Features

### 1. Agency & Marketing Website
- **Home (`index.html`)** — Hero showcase, live stat counters, service pillars, marketplace discovery CTA, customer testimonials, and interactive FAQ.
- **About (`about.html`)** — Company story, trust promises, standard operating procedures, mission/vision.
- **Services (`services.html`)** — 6 interactive flip-card service suites (Excel Automation, Web Development, PDF Layouts, Presentation Systems, AI Automations, Digital Branding).
- **Portfolio (`portfolio.html`)** — Filterable showcase with category tabs (Excel, PDF, Web) and asset downloads.
- **Pricing (`pricing.html`)** — Transparent fixed & hourly tier options with feature matrices.
- **Contact (`contact.html`)** — Direct Formspree inquiry form, embedded Google Maps, instant WhatsApp deep links.
- **Global Theme Engine (`theme.js`, `theme.css`)** — Seamless Dark/Light mode toggle with persistence across all pages.

### 3. Project File Transfer & Archive Safety
- Contract file transfers use the Cloudflare R2 multipart-transfer service when configured; the UI's displayed size limits are not proof of a successful transfer.
- ZIP archives are inspected in the browser and again by the Cloudflare Worker before they become downloadable.
- Nested ZIP/RAR/7Z/TAR/GZ archives are intentionally blocked. Extract and review them first; upload the reviewed deliverables separately if appropriate.
- Folder selection is pre-checked for archive files and reports the relative paths found before packaging.
- See `docs/FILE-TRANSFER-SAFETY.md` for limits, scan behavior, troubleshooting and verification steps.

### 2. Upwork-Style Freelance Marketplace
- **Find Work & Job Feed (`jobs.html`)** — Comprehensive search, multi-filter navigation (Category, Experience level, Job type), saved searches/job alerts, live proposal counters, and direct project exploration.
- **Project Catalog (`catalog.html`)** — Freelancer-published fixed-price packages with Basic/Standard/Premium tiers, delivery days, revisions, skills, search filters, and a request-to-project-brief flow.
- **Project Details & Bidding (`job-details.html`)** — Detailed scope requirements, required skills cloud, client credibility card, and proposal submission form with real-time bid validation.
- **Post a Job (`post-job.html`)** — Intuitive project creation interface for clients with custom skill tagging, budget limits, duration estimates, and instant publication.
- **Find Verified Talent (`find-talent.html`)** — Directory of verified freelance engineers and specialists with skill clouds, hourly rates, and direct outreach.
- **Marketplace Dashboard (`marketplace-dashboard.html`)** — Dynamic portal displaying posted jobs & received proposals (for Clients) and submitted proposals & contracts (for Freelancers).
- **Client & Freelancer Authentication (`auth.js`, `supabase-client.js`)** — Secure authentication modal (Sign In / Sign Up with Client or Freelancer role selection), dynamic navigation badges, profile management, and toast notifications.

---

## 🏗️ Architecture & Security Model

| Component | Implementation |
| :--- | :--- |
| **Frontend Runtime** | Vanilla HTML5, CSS3 Custom Properties, Modern JavaScript (ES6+) |
| **Styling & Theme** | Native CSS Variables + `theme.css` with dedicated Dark/Light Mode palettes |
| **Authentication & DB** | [Supabase](https://supabase.com) (Auth + PostgreSQL database + Storage) |
| **Security & Privacy** | Row-Level Security (RLS) enforced across all tables; strictly public anon key only |
| **Demo Fallback** | Instant interactive demo mode when database credentials are not yet configured |
| **Forms & Inquiries** | [Formspree](https://formspree.io) endpoint + Direct WhatsApp link generation |

---

## 🚀 Getting Started

### Local Preview (Node.js)
```bash
npm install
npm run dev
```
Open **http://localhost:3000** in your browser.

### Local Preview (Python / Static Server)
```bash
python3 -m http.server 8000
```
Open **http://localhost:8000** in your browser.

---

## 🗄️ Supabase Production Setup

To enable persistent database storage and real user authentication for the marketplace:

1. Create a free project at [supabase.com](https://supabase.com).
2. Go to **SQL Editor** in your Supabase dashboard and run the complete schema script located at:
   ```
   docs/marketplace-schema.sql
   ```
3. Copy your project's **API URL** and **Anon Key** from *Project Settings → API*.
4. Open the website, click the **"Connect Supabase"** badge or configure via `supabase-config.js` / localStorage modal to activate live cloud synchronization.
5. Optional: turn on automatic email. Every notification can also be emailed
   through Resend — see **Step 4** in `docs/SETUP.md`. Without it the in-app
   notifications work and nothing claims to have sent mail.

**Lead files.** `docs/leads/clients.csv` and `docs/leads/freelancers.csv` hold
100 public client posts and 100 public freelancer profiles, each with the source
URL it came from and a note on how it was verified. They are rebuilt with
`npm run leads:refresh` and validated by `npm test`. Read
`docs/leads/README.md` before using them: they are research, not a contact
list, and they contain no email addresses.

---

## 📁 Repository Structure

```
.
├── index.html                  Agency Home & Marketplace Entry
├── jobs.html                   Job Marketplace Feed & Search
├── job-details.html            Project Details & Proposal Submission
├── post-job.html               Job Posting Interface for Clients
├── find-talent.html            Verified Freelancer Directory
├── marketplace-dashboard.html  Client & Freelancer Portal
├── about.html                  About Company Page
├── services.html               Services Flip Cards & FAQ
├── portfolio.html              Filterable Work Portfolio
├── pricing.html                Pricing Tiers Matrix
├── contact.html                Contact Form & WhatsApp Inquiries
├── thank-you.html              Submission Success Page
├── terms.html                  Terms & Conditions
├── privacy-policy.html         Privacy Policy
├── auth.js                     Authentication State & Modal Engine
├── supabase-client.js          Database Client & Service Layer
├── supabase-config.js          Supabase Connection Configuration
├── notification-bell.js        Site-wide unread bell & proposal email alert
├── theme.js                    Dark/Light Mode Persistence
├── theme.css                   Shared Light-Mode Overrides
├── script.js                   Theme Button Injector
├── docs/
│   ├── marketplace-schema.sql  PostgreSQL Schema + RLS + Triggers
│   ├── SETUP.md                Comprehensive Setup Guide
│   ├── DATABASE.md             Database Architecture & RLS Documentation
│   ├── FILE-SAFETY.md          File safety scanner, limits and server-side AV notes
│   ├── RECORDS.md              Worker/client records and export reference
│   ├── leads/                  100 public client posts + 100 freelancer profiles (CSV)
│   └── API.md                  API & Integration Reference
├── supabase/functions/send-email/  Resend sender for the notification outbox
├── supabase/migrations/        Incremental SQL for existing projects
└── package.json                Dev Server & Build Scripts
```

---

## 📌 Implementation Status & Remaining Tasks

For the current competitor benchmark, feature inventory, fee-policy reconciliation and phased marketplace roadmap, see [`docs/COMPETITOR-BENCHMARK-2026-12-11.md`](docs/COMPETITOR-BENCHMARK-2026-12-11.md) and [`docs/MARKETPLACE-GAPS.md`](docs/MARKETPLACE-GAPS.md). The real-client and freelancer onboarding sequence is documented in [`docs/MARKETPLACE-GROWTH-PLAN-2026-12-11.md`](docs/MARKETPLACE-GROWTH-PLAN-2026-12-11.md).

- **Completed & Verified:**
  - Full agency and portfolio multi-page experience with responsive light/dark theme and SEO metadata.
  - Complete Upwork-style marketplace modules (`jobs.html`, `job-details.html`, `post-job.html`, `find-talent.html`, `marketplace-dashboard.html`).
  - Client & Freelancer authentication, role switcher, and dynamic navigation badges (`auth.js`).
  - Supabase integration client with zero-config interactive `MockDataEngine` fallback (`supabase-client.js`).
  - Production-ready PostgreSQL schema with RLS policies, triggers, and atomic RPC (`docs/marketplace-schema.sql`).
  - Touch-target usability conforming to WCAG 2.1 mobile standards across all interactive controls and drawers.
- **Remaining Production Tasks:**
  1. **Live Supabase Production Sync:** Execute `docs/marketplace-schema.sql` in the Supabase SQL Editor and enter Project URL + Anon Key in the site UI / `supabase-config.js` to switch from interactive demo mode to live cloud persistence.
  2. **Optional Portfolio Sample Files:** Upload actual `.xlsx`, `.pdf`, `.pptx` sample download files into `assets/projects/` if direct file downloads from portfolio cards are desired.

---

## 🛡️ License & Contact

Developed for **Gahonsh Freelancing**.  
Official Support: `gahonsh@gmail.com` | WhatsApp: `+91 88251 83628`
