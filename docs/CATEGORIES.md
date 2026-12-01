# Marketplace categories — what clients can hire for

The site shipped with six categories. Research into 2026 freelance demand showed
the fastest-growing work sits outside those six, so the taxonomy was expanded to
twenty. Old category values are unchanged, so existing job rows keep working.

## Where the list comes from

- Upwork Research Institute, In-Demand Skills 2026: hiring tied explicitly to AI
  grew 109% year over year; AI video generation and editing was the single
  fastest-growing skill; coding and web development remain among the largest
  skill areas, with AI integration into existing products as the growth edge.
- Upwork's 2026 category breakdown lists coding and web development, data science
  and analytics, design and creative, and customer service and admin support as
  the top fastest-growing groups.
- Freelance marketplaces in late 2026 show sustained demand for n8n / Make /
  GoHighLevel workflow builds and AI agent deployment, API integration work, and
  fractional cybersecurity for small clients.

## The twenty categories

| Value (stored on the job) | Label shown to clients |
| --- | --- |
| Excel Automation | Excel & Spreadsheet Automation |
| Web Engineering | Full-Stack Web Development |
| PDF & Design | PDF Layouts & Brand Documents |
| Python & AI | Python & AI Workflow Automation |
| Data & Analytics | Data Intelligence & Dashboards |
| Mobile Development | Mobile Application Development |
| AI Agents & Automation | AI Agents & Workflow Automation (n8n, Make, Zapier) |
| API & Integrations | API Development & Integrations |
| DevOps & Cloud | DevOps & Cloud Infrastructure |
| QA & Testing | QA Automation & Manual Testing |
| Cybersecurity | Cybersecurity & Hardening |
| E-commerce | E-commerce Store Setup (Shopify, WooCommerce) |
| WordPress & CMS | WordPress & CMS Development |
| UI/UX Design | UI/UX & Product Design |
| SEO & Marketing | SEO & Digital Marketing |
| Content & Copy | Content Writing & Copywriting |
| Video & AI Media | Video Editing & AI Media |
| Data Entry & Support | Data Entry & Virtual Assistance |
| Blockchain & Web3 | Blockchain & Web3 Development |
| Game Development | Game Development |

## Where it lives in the code

- `post-job.html` — the Category select a client fills in
- `jobs.html` — the filter sidebar, same values so filtering matches exactly
- `find-talent.html` — a "What you can hire for today" block that lists each
  category with the concrete skills inside it

The category value is what gets stored on the job row, so the two selects must
always carry identical values. A check for that is described below.

## Consistency check

```bash
python3 - <<'PY'
import re
a=set(re.findall(r'<option value="([^"]+)"', re.search(r'<select id="jobCategory".*?</select>', open('post-job.html').read(), re.S).group(0)))
b=set(re.findall(r'name="filterCategory" value="([^"]+)"', open('jobs.html').read())) - {'all'}
print(len(a), len(b), a-b, b-a)
PY
```

Run from the repo root. Both counts must be 20 and both differences empty.
