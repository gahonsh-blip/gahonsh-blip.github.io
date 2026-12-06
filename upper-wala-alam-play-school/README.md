# ऊपर वाला आलम चाइल्ड प्ले स्कूल — Website Documentation

## Publication and routing
- Repository: `gahonsh-blip/gahonsh-blip.github.io`
- Expected project URL: `https://gahonsh-blip.github.io/upper-wala-alam-play-school/`
- Website entry point: `upper-wala-alam-play-school/index.html`
- This is a **project site**, not the account's root user-site. The root `index.html` belongs to the existing Gahonsh Freelancing website and must not be overwritten.
- GitHub Pages publishing source must be configured in **Settings → Pages**. The repository must publish `main` / `/(root)` or use a Pages workflow that publishes the repository root. A project-site subfolder is served as a path below the account's root site only after Pages has been enabled for the repository.

## Why the previous URL returned 404
The previous change only added `upper-wala-alam-play-school/index.html`. A file being present in GitHub does not itself turn on GitHub Pages. Repository metadata and file contents can be read, but the connected GitHub integration does not expose the Pages settings mutation/status endpoint. Confirm the deployment using Settings → Pages → Visit site and Actions → pages build and deployment. GitHub's official troubleshooting says the entry file must be named exactly `index.html` and exist at the top level of the selected publishing source; project sites use the repository-name path.

## Page structure
The school website is presently a single-page, section-based landing page with these navigable sections:
1. Home / परिचय
2. About / हमारे बारे में
3. Learning approach / सीखने का तरीका
4. Child safety / सुरक्षा
5. FAQs
6. Contact / संपर्क

This compact information architecture is appropriate for a small village preschool enquiry website. Expansion pages are recommended only when verified information is available:
- `admissions.html`: admission process, eligibility, documents and dates once lawful admissions are authorised.
- `programs.html`: age band-wise programme details.
- `fees.html`: approved fee schedule after legal/administrative confirmation.
- `parent-corner.html`: downloadable notices and policies.
- `gallery.html`: only with separate informed guardian consent; do not publish children's personal information.
- `policies.html`: child protection, complaints, privacy and safeguarding documents.

## Research and policy basis
- Jharkhand State Play Schools (Recognition and Control) Rules, 2017 — Jharkhand Gazette notification, 13 July 2017.
- NCPCR Regulatory Guidelines for Private Play Schools (11 July 2022 listing).
- NCPCR Guidelines on School Safety and Security (1 July 2025 listing).
- NCERT National Curriculum Framework for Foundational Stage 2022 — play/activity-based learning, ages 3–8.
- The website deliberately describes the centre as a **proposed initiative / survey**, not a recognised or currently operating school. No admission, fee, hours, facility, staffing, recognition or compliance claims are made as fact.

## Operational/legal caution
The premises previously described as 10 × 9 ft (90 sq ft) should not be represented as compliant. Compare actual site conditions against the full Jharkhand Rules and NCPCR guidelines and obtain the required written recognition/permissions and local safety clearances before starting classes or accepting admission fees. The website is not a substitute for that process.

## Privacy
- Do not collect children's medical, identity or contact information through a public enquiry form.
- Do not publish child photos, names, attendance or personal details without documented guardian consent and a lawful purpose.
- Use WhatsApp/contact only for general enquiries; collect sensitive admission information privately after authorisation.

## QA checklist
- [ ] Repository is public.
- [ ] Settings → Pages is enabled and publishing source points to `main` / `/(root)` OR a correct Pages workflow deploys the site.
- [ ] Settings → Pages displays the project URL.
- [ ] Actions shows a successful Pages build and deployment.
- [ ] Open the URL on desktop and mobile; check browser console and all nav links.
- [ ] Verify WhatsApp number and school name with owner.
- [ ] Confirm all location wording; do not publish an unverified village/block.
- [ ] Recheck current Jharkhand requirements with the competent authority before advertising admissions.

## Last repository inspection
- Existing website source file was found at `upper-wala-alam-play-school/index.html`.
- Existing root `index.html` belongs to a separate Gahonsh Freelancing website.
- Existing GitHub Actions workflow `.github/workflows/marketplace-ci.yml` is marketplace CI, not GitHub Pages deployment.
- A 404 was reported by the owner; live deployment cannot be marked verified from repository file presence alone.
