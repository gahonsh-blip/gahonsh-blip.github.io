/* =========================================================================
   GAHONSH FREELANCING — website assistant chat (bilingual: हिंदी + English)
   Self-contained. No external API, no keys, no per-visitor cost.
   Answers come from a curated knowledge base of the site's real facts.
   Lead capture writes to Supabase contact_messages (owner gets an email).
   ========================================================================= */
(function () {
    'use strict';

    if (window.__gahonshChatLoaded || window.__GAHONSH_STUDIO_PREVIEW__ || document.getElementById('gc-root')) return;
    window.__gahonshChatLoaded = true;

    /* ---------------------------------------------------------------- config */
    var BASE = 'https://gahonsh-blip.github.io/';
    var L = {
        home: BASE,
        services: BASE + 'services.html',
        pricing: BASE + 'pricing.html',
        portfolio: BASE + 'portfolio.html',
        contact: BASE + 'contact.html',
        findTalent: BASE + 'find-talent.html',
        postJob: BASE + 'post-job.html',
        jobs: BASE + 'jobs.html',
        portal: BASE + 'marketplace-dashboard.html',
        about: BASE + 'about.html',
        whatsapp: 'https://wa.me/918825183628',
        email: 'mailto:gahonsh@gmail.com',
        bundle: BASE + 'assets/projects/project-bundle.zip',
        xlFinance: BASE + 'assets/projects/finance-dashboard-sample.xlsx',
        xlLoan: BASE + 'assets/projects/loan-calculator-sample.xlsx',
        xlInventory: BASE + 'assets/projects/inventory-tracker-sample.xlsx',
        xlAttendance: BASE + 'assets/projects/attendance-manager-sample.xlsx',
        pdfProfile: BASE + 'assets/projects/company-profile-sample.pdf',
        pdfCatalog: BASE + 'assets/projects/corporate-catalog-sample.pdf',
        pdfBrochure: BASE + 'assets/projects/service-brochure-sample.pdf',
        pdfResume: BASE + 'assets/projects/resume-design-sample.pdf',
        docx: BASE + 'assets/projects/sample-document.docx',
        pptx: BASE + 'assets/projects/sample-presentation.pptx'
    };

    function a(url, label) {
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    }

    /* ------------------------------------------------------------- knowledge */
    // Every keyword is matched case-insensitively. Devanagari and Hinglish both
    // live in the same list, so one intent serves both languages.
    var KB = [
        {
            id: 'greet',
            kw: ['hi', 'hello', 'hey', 'namaste', 'नमस्ते', 'नमस्कार', 'hlo', 'salaam', 'good morning', 'good evening', 'start'],
            chips: ['services', 'pricing', 'portfolio', 'human'],
            en: 'Hi! I am the Gahonsh assistant. I can explain our services, show real sample files, share prices and connect you with the team.<br><br>What are you looking for: *Excel automation, PDF design, presentations, a website, or AI workflows?*',
            hi: 'नमस्ते! मैं GAHONSH का assistant हूँ. मैं आपको सेवाएँ, असली sample files, कीमतें बता सकता हूँ और team से जोड़ सकता हूँ.<br><br>आपको क्या चाहिए: *Excel automation, PDF design, presentation, website या AI workflow?*'
        },
        {
            id: 'services',
            kw: ['service', 'services', 'what do you do', 'what you do', 'offer', 'kya karte', 'kya kaam', 'kaam kya', 'क्या काम', 'क्या करते', 'सेवा', 'सर्विस', 'list'],
            chips: ['excel', 'pdf', 'web', 'pricing'],
            en: 'We handle six kinds of work:<br><br>1. *Excel automation*: dashboards, macros, formulas, trackers (from $25)<br>2. *PDF design*: company profiles, catalogues, brochures (from $25)<br>3. *Presentations*: investor and sales decks (from $25)<br>4. *Websites*: landing pages, business sites, updates (from $25)<br>5. *AI workflows*: prompt systems, content automation (from $25)<br>6. *Branding*: logo, typography, colour system (from $25)<br><br>Full detail: ' + a(L.services, 'services page'),
            hi: 'हम छह तरह का काम करते हैं:<br><br>1. *Excel automation*: dashboard, macro, formula, tracker ($25 से)<br>2. *PDF design*: company profile, catalogue, brochure ($25 से)<br>3. *Presentation*: investor और sales deck ($25 से)<br>4. *Website*: landing page, business site, updates ($25 से)<br>5. *AI workflow*: prompt system, content automation ($25 से)<br>6. *Branding*: logo, typography, colour system ($25 से)<br><br>पूरी जानकारी: ' + a(L.services, 'services page')
        },
        {
            id: 'excel',
            b_en: 'Excel: dashboards, macros, formulas and trackers, from $25.',
            b_hi: 'Excel: dashboard, macro, formula और tracker, $25 से.',
            kw: ['excel', 'spreadsheet', 'dashboard', 'macro', 'vba', 'formula', 'tracker', 'एक्सेल', 'मैक्रो', 'डैशबोर्ड', 'sheet', 'google sheet', 'data entry'],
            chips: ['excelSamples', 'pricing', 'timeline', 'quote'],
            en: 'Excel is our strongest area. We build:<br><br>• Automated dashboards with KPI cards and native charts<br>• Macro and VBA workflows that remove manual copy-paste<br>• Formula repair on messy existing sheets<br>• Stock, attendance, loan and finance trackers<br><br>Sample with 1,000 rows, live formulas and 5 charts: ' + a(L.xlFinance, 'Finance Dashboard (xlsx)') + '<br><br>From *$25* per sheet. Tell me your sheet and I will suggest the right build.',
            hi: 'Excel हमारा सबसे मज़बूत काम है. हम बनाते हैं:<br><br>• KPI cards और charts वाला automated dashboard<br>• Macro/VBA workflow, जिससे manual copy-paste खत्म<br>• पुरानी गड़बड़ sheet के formula की मरम्मत<br>• Stock, attendance, loan और finance tracker<br><br>1,000 rows, live formula और 5 charts वाला sample: ' + a(L.xlFinance, 'Finance Dashboard (xlsx)') + '<br><br>एक sheet *$25* से. अपनी sheet बताइए, सही design सुझा दूँगा.'
        },
        {
            id: 'pdf',
            b_en: 'PDF: profiles, catalogues and brochures, from $25, usually 2-4 days.',
            b_hi: 'PDF: profile, catalogue और brochure, $25 से, आम तौर पर 2-4 दिन.',
            kw: ['pdf', 'brochure', 'catalogue', 'catalog', 'profile', 'document design', 'पीडीएफ', 'ब्रोशर', 'कैटलॉग', 'print', 'layout'],
            chips: ['pdfSamples', 'pricing', 'timeline', 'quote'],
            en: 'We design print-ready, text-searchable PDFs: company profiles, product catalogues, service brochures and resume layouts.<br><br>Live samples:<br>• ' + a(L.pdfProfile, 'Company Profile (3 pages)') + '<br>• ' + a(L.pdfCatalog, 'Product Catalogue (price tables + chart)') + '<br>• ' + a(L.pdfBrochure, 'Service Brochure (2 pages)') + '<br>• ' + a(L.pdfResume, 'Resume Layout') + '<br><br>From *$25*, usually 2-4 days.',
            hi: 'हम print-ready और text-searchable PDF बनाते हैं: company profile, product catalogue, service brochure और resume layout.<br><br>असली sample:<br>• ' + a(L.pdfProfile, 'Company Profile (3 pages)') + '<br>• ' + a(L.pdfCatalog, 'Product Catalogue (price table + chart)') + '<br>• ' + a(L.pdfBrochure, 'Service Brochure (2 pages)') + '<br>• ' + a(L.pdfResume, 'Resume Layout') + '<br><br>*$25* से, आम तौर पर 2-4 दिन.'
        },
        {
            id: 'ppt',
            b_en: 'Decks: investor and sales slides, from $25, 3-5 days.',
            b_hi: 'Deck: investor और sales slide, $25 से, 3-5 दिन.',
            kw: ['ppt', 'presentation', 'deck', 'slide', 'powerpoint', 'pitch', 'प्रेजेंटेशन', 'स्लाइड', 'deck banao'],
            chips: ['deckSample', 'pricing', 'quote'],
            en: 'Investor pitch decks, sales decks and corporate slide sets: clean grid, your brand colours, editable charts.<br><br>8-slide editable sample: ' + a(L.pptx, 'Proposal Deck (pptx)') + '<br><br>From *$25*. Send your content and I will confirm the slide count and price.',
            hi: 'Investor pitch deck, sales deck और corporate slides: साफ grid, आपके brand colour, editable charts.<br><br>8-slide editable sample: ' + a(L.pptx, 'Proposal Deck (pptx)') + '<br><br>*$25* से. अपना content भेजिए, slide count और कीमत बता दूँगा.'
        },
        {
            id: 'web',
            b_en: 'Websites: landing page from $69, full application from $249.',
            b_hi: 'Website: landing page $69 से, पूरा application $249 से.',
            kw: ['website', 'web', 'landing', 'site', 'web development', 'frontend', 'react', 'node', 'api', 'वेबसाइट', 'वेब', 'html', 'shopify', 'wordpress', 'app'],
            chips: ['portfolio', 'pricing', 'quote', 'timeline'],
            en: 'Web work we do:<br><br>• Landing pages and business websites (mobile-first)<br>• Node.js and Express APIs, JWT auth, admin panels<br>• Database design (MySQL, PostgreSQL, MongoDB)<br>• Fixes and monthly content updates on an existing site<br><br>Live examples: ' + a(L.portfolio, 'portfolio') + '<br><br>Starter site from *$69*, full application from *$249*. What is the scope?',
            hi: 'Website के काम:<br><br>• Landing page और business website (mobile-first)<br>• Node.js और Express API, JWT auth, admin panel<br>• Database design (MySQL, PostgreSQL, MongoDB)<br>• पुरानी site की मरम्मत और monthly update<br><br>Live example: ' + a(L.portfolio, 'portfolio') + '<br><br>Starter site *$69* से, पूरा application *$249* से. आपका scope क्या है?'
        },
        {
            id: 'ai',
            b_en: 'AI: prompt systems and automation workflows, from $25.',
            b_hi: 'AI: prompt system और automation workflow, $25 से.',
            kw: ['ai', 'automation', 'chatbot', 'gpt', 'prompt', 'एआई', 'ऑटोमेशन', 'workflow', 'zapier', 'script'],
            chips: ['services', 'pricing', 'quote'],
            en: 'AI and automation work includes:<br><br>• Prompt systems and content workflows that cut drafting time<br>• Scripts that move data between sheets, mail and databases<br>• Reply engines that sort inbox mail into categories<br><br>From *$25* for a small workflow. Describe the repetitive task and I will say what is realistic.',
            hi: 'AI और automation के काम:<br><br>• Prompt system और content workflow, जिससे drafting time घटे<br>• Sheet, mail और database के बीच data भेजने वाले script<br>• Inbox mail को category में बाँटने वाला reply engine<br><br>छोटे workflow के लिए *$25* से. जो काम बार-बार करना पड़ता है वो बताइए, मैं बता दूँगा कि क्या मुमकिन है.'
        },
        {
            id: 'branding',
            b_en: 'Branding: logo plus identity pack, from $25.',
            b_hi: 'Branding: logo और identity pack, $25 से.',
            kw: ['logo', 'branding', 'brand', 'colour', 'color', 'identity', 'लोगो', 'ब्रांडिंग'],
            chips: ['pricing', 'portfolio', 'quote'],
            en: 'Branding packs give you a vector logo, typography rules, a colour palette and consistent assets for print and web.<br><br>From *$25*. See the layouts in our ' + a(L.portfolio, 'portfolio') + '.',
            hi: 'Branding pack में vector logo, typography rule, colour palette और print/web के लिए एक जैसे assets मिलते हैं.<br><br>*$25* से. Layout देखिए ' + a(L.portfolio, 'portfolio') + ' में.'
        },
        {
            id: 'pricing',
            b_en: 'Price: one service from $25, Starter from $69, Professional from $249.',
            b_hi: 'कीमत: एक service $25 से, Starter $69 से, Professional $249 से.',
            kw: ['price', 'pricing', 'cost', 'how much', 'rate', 'budget', 'charge', 'kitna', 'kitne', 'kimat', 'कीमत', 'कितना', 'कितने', 'पैसा', 'paisa', 'fees', 'quote price'],
            chips: ['starter', 'professional', 'services', 'quote'],
            en: 'Prices are fixed and quoted before work starts:<br><br>• *Starter*: from $69 (PDF formatting, data entry, standard slides, email support)<br>• *Professional*: from $249 (Excel macro dashboards, interactive PDFs, pitch decks, web updates, priority support)<br>• *Business*: custom quote (branding identity, web architecture, AI assistants, full automation)<br>• *Single service cards*: from $25<br><br>Full matrix: ' + a(L.pricing, 'pricing page') + '<br><br>No hourly surprises, no hidden fees.',
            hi: 'कीमत पहले से तय होती है, काम शुरू होने से पहले:<br><br>• *Starter*: $69 से (PDF formatting, data entry, standard slides, email support)<br>• *Professional*: $249 से (Excel macro dashboard, interactive PDF, pitch deck, web update, priority support)<br>• *Business*: custom quote (branding, web architecture, AI assistant, पूरा automation)<br>• *अलग service card*: $25 से<br><br>पूरा matrix: ' + a(L.pricing, 'pricing page') + '<br><br>कोई hourly surprise नहीं, कोई छिपी फीस नहीं.'
        },
        {
            id: 'starter',
            kw: ['starter', 'basic plan', 'small work', 'chhota kaam', 'स्टार्टर'],
            en: 'Starter, from *$69*: clean PDF formatting, basic admin data entry, standard presentation layouts and standard email support. Good for a single document or a small cleanup job.<br><br>Details: ' + a(L.pricing, 'pricing') + ' &middot; start here: ' + a(L.contact, 'send requirements'),
            hi: 'Starter, *$69* से: साफ PDF formatting, basic data entry, standard presentation layout और standard email support. एक document या छोटे cleanup के लिए ठीक है.<br><br>जानकारी: ' + a(L.pricing, 'pricing') + ' &middot; शुरू करें: ' + a(L.contact, 'requirement भेजें')
        },
        {
            id: 'professional',
            kw: ['professional plan', 'pro plan', 'advanced', 'प्रोफेशनल'],
            en: 'Professional, from *$249*: advanced Excel macro dashboards, high-end interactive PDFs, premium investor decks, continuous front-end updates and priority support.<br><br>Details: ' + a(L.pricing, 'pricing') + ' &middot; ask for a milestone quote: ' + a(L.contact, 'contact'),
            hi: 'Professional, *$249* से: advanced Excel macro dashboard, high-end interactive PDF, premium investor deck, लगातार front-end update और priority support.<br><br>जानकारी: ' + a(L.pricing, 'pricing') + ' &middot; milestone quote: ' + a(L.contact, 'contact')
        },
        {
            id: 'portfolio',
            kw: ['portfolio', 'sample', 'samples', 'example', 'demo', 'work', 'download', 'file', 'पोर्टफोलियो', 'नमूना', 'डाउनलोड', 'dekho', 'dikhao', 'previous work'],
            chips: ['excelSamples', 'bundle', 'pricing', 'quote'],
            en: 'Every sample is a real working file, not a screenshot. Browse all of it: ' + a(L.portfolio, 'portfolio page') + '<br><br>One archive with all ten files: ' + a(L.bundle, 'download bundle (zip)') + '<br><br>Inside: 4 Excel workbooks (1,000 rows + dashboards), 4 print-ready PDFs, a Word proposal and an 8-slide deck.',
            hi: 'हर sample असली चलने वाली file है, सिर्फ screenshot नहीं. सब देखिए: ' + a(L.portfolio, 'portfolio page') + '<br><br>दसों file एक archive में: ' + a(L.bundle, 'bundle download (zip)') + '<br><br>अंदर: 4 Excel workbook (1,000 rows + dashboard), 4 print-ready PDF, एक Word proposal और 8-slide deck.'
        },
        {
            id: 'excelSamples',
            kw: ['excel sample', 'dashboard sample', 'finance dashboard', 'loan calculator', 'inventory', 'attendance', 'workbook'],
            en: 'Four working workbooks, each with about 1,000 rows, a KPI dashboard and native charts:<br><br>• ' + a(L.xlFinance, 'Finance Dashboard') + ' (24 months, 5 charts)<br>• ' + a(L.xlLoan, 'Loan and EMI Calculator') + ' (360-month schedule + 1,000 scenarios)<br>• ' + a(L.xlInventory, 'Inventory Tracker') + ' (1,000 SKUs, reorder alerts)<br>• ' + a(L.xlAttendance, 'Attendance Manager') + ' (40 people, 3 summary views)<br><br>Open them and replace the sample data with yours.',
            hi: 'चार चलने वाले workbook, हर एक में लगभग 1,000 rows, KPI dashboard और charts:<br><br>• ' + a(L.xlFinance, 'Finance Dashboard') + ' (24 महीने, 5 charts)<br>• ' + a(L.xlLoan, 'Loan और EMI Calculator') + ' (360-महीने schedule + 1,000 scenario)<br>• ' + a(L.xlInventory, 'Inventory Tracker') + ' (1,000 SKU, reorder alert)<br>• ' + a(L.xlAttendance, 'Attendance Manager') + ' (40 लोग, 3 summary view)<br><br>खोलिए और sample data की जगह अपना data डालिए.'
        },
        {
            id: 'pdfSamples',
            kw: ['pdf sample', 'profile sample', 'catalogue sample', 'brochure sample', 'resume sample'],
            en: 'Print-ready PDF samples:<br><br>• ' + a(L.pdfProfile, 'Company Profile') + '<br>• ' + a(L.pdfCatalog, 'Product Catalogue') + '<br>• ' + a(L.pdfBrochure, 'Service Brochure') + '<br>• ' + a(L.pdfResume, 'Resume Layout') + '<br><br>All A4, text-searchable, with real tables and charts.',
            hi: 'Print-ready PDF sample:<br><br>• ' + a(L.pdfProfile, 'Company Profile') + '<br>• ' + a(L.pdfCatalog, 'Product Catalogue') + '<br>• ' + a(L.pdfBrochure, 'Service Brochure') + '<br>• ' + a(L.pdfResume, 'Resume Layout') + '<br><br>सब A4, text-searchable, असली table और chart के साथ.'
        },
        {
            id: 'deckSample',
            kw: ['deck sample', 'ppt sample', 'presentation sample', 'docx', 'word sample', 'proposal sample'],
            en: 'Editable office samples:<br><br>• ' + a(L.pptx, 'Proposal Deck') + ' (8 slides, 2 editable charts)<br>• ' + a(L.docx, 'Project Proposal') + ' (Word, pricing table + embedded chart)<br><br>Both use the same clean layout you would get for your own project.',
            hi: 'Editable office sample:<br><br>• ' + a(L.pptx, 'Proposal Deck') + ' (8 slide, 2 editable chart)<br>• ' + a(L.docx, 'Project Proposal') + ' (Word, pricing table + chart)<br><br>दोनों उसी साफ layout में हैं जो आपके project के लिए मिलेगा.'
        },
        {
            id: 'bundle',
            kw: ['bundle', 'zip', 'all files', 'sab file', 'सारी फाइल', 'everything'],
            en: 'All ten files in one archive: ' + a(L.bundle, 'download bundle (zip)') + '<br><br>Four Excel workbooks with 1,000 rows each, four PDFs, a Word proposal and an 8-slide deck, plus a README.',
            hi: 'दसों file एक archive में: ' + a(L.bundle, 'bundle download (zip)') + '<br><br>चार Excel workbook (हर एक 1,000 rows), चार PDF, एक Word proposal, 8-slide deck और README.'
        },
        {
            id: 'timeline',
            b_en: 'Timing: PDF 2-4 days, Excel dashboard 3-6 days, landing page 5-7 days, full app 2-3 weeks.',
            b_hi: 'समय: PDF 2-4 दिन, Excel dashboard 3-6 दिन, landing page 5-7 दिन, पूरा app 2-3 हफ्ते.',
            kw: ['how long', 'timeline', 'delivery', 'time', 'days', 'deadline', 'kitne din', 'kitna time', 'कितना समय', 'कितने दिन', 'कब', 'jaldi', 'urgent', 'fast'],
            chips: ['pricing', 'process', 'quote'],
            en: 'Typical delivery:<br><br>• PDF layout or small fix: *2-4 days*<br>• Excel dashboard or tracker: *3-6 days*<br>• Deck: *3-5 days*<br>• Landing page: *5-7 days*<br>• Full web application: *2-3 weeks*<br><br>Urgent work is possible when the scope is small. Share your date and I will confirm what fits.',
            hi: 'आम delivery:<br><br>• PDF layout या छोटा fix: *2-4 दिन*<br>• Excel dashboard या tracker: *3-6 दिन*<br>• Deck: *3-5 दिन*<br>• Landing page: *5-7 दिन*<br>• पूरा web application: *2-3 हफ्ते*<br><br>जल्दी वाला काम तभी मुमकिन है जब scope छोटा हो. अपनी तारीख बताइए, मैं बता दूँगा क्या मुमकिन है.'
        },
        {
            id: 'process',
            b_en: 'Process: requirement, fixed quote, build, delivery with 7-day support.',
            b_hi: 'प्रक्रिया: requirement, पक्की कीमत, निर्माण, delivery और 7 दिन support.',
            kw: ['process', 'how it works', 'how do you work', 'steps', 'kaise kaam', 'कैसे काम', 'प्रक्रिया', 'workflow steps'],
            en: 'Four steps:<br><br>1. *Consultation*: you share the requirement, we confirm scope<br>2. *Planning*: fixed quote, file structure and milestones<br>3. *Build*: we develop and send a draft for review<br>4. *Delivery*: final files, walkthrough and 7-day free bug support<br><br>See it on ' + a(L.about, 'about page') + '. Start with ' + a(L.contact, 'your requirement') + '.',
            hi: 'चार step:<br><br>1. *Consultation*: आप requirement बताइए, हम scope confirm करते हैं<br>2. *Planning*: पक्की कीमत, file structure और milestone<br>3. *Build*: हम बनाकर draft भेजते हैं<br>4. *Delivery*: final file, walkthrough और 7 दिन मुफ्त bug support<br><br>देखिए ' + a(L.about, 'about page') + '. शुरुआत: ' + a(L.contact, 'अपनी requirement') + '.'
        },
        {
            id: 'revision',
            kw: ['revision', 'changes', 'modify', 'edit after', 'रिवीजन', 'बदलाव', 'sudhar'],
            en: 'Every package includes revision rounds, fixed in writing before we start. Small corrections inside the agreed scope are free; a new scope is a new milestone and quoted separately.',
            hi: 'हर package में revision round शामिल है, जो काम शुरू होने से पहले लिखित में तय होता है. तय scope के अंदर छोटा सुधार मुफ्त; नया scope नया milestone है, उसकी कीमत अलग बताई जाती है.'
        },
        {
            id: 'payment',
            b_en: 'Payment on a service order is milestone based: a deposit to start, the balance on delivery.',
            b_hi: 'Service order का भुगतान milestone पर: शुरू में deposit, delivery पर बाकी.',
            kw: ['payment', 'pay', 'advance', 'deposit', 'upi', 'bank', 'invoice', 'पेमेंट', 'पैसे कैसे', 'भुगतान', 'card'],
            en: 'Two different things use the word payment.<br><br>• <b>A service order</b> is milestone based: a deposit to start, the balance on delivery. Bank transfer, UPI and international transfer are accepted, and every invoice is documented. Nothing is charged before the quote is confirmed in writing.<br>• <b>A marketplace contract</b> uses escrow when the payment provider is connected: the client funds it on an active contract, and the owner can release it only after the client accepts a milestone. A release is an approval; the contract shows a payout only when the provider reports the transfer or the owner records the bank reference.',
            hi: 'Payment शब्द दो जगह आता है.<br><br>• <b>Service order</b> milestone पर चलता है: शुरू में deposit, delivery पर बाकी. Bank transfer, UPI और international transfer चलता है, और हर invoice का record रहता है. Quote लिखित में पक्का होने से पहले कुछ नहीं लिया जाता.<br>• <b>Marketplace contract</b> में payment provider जुड़ा होने पर escrow चलता है: client active contract पर fund करता है, और owner सिर्फ client के milestone accept करने के बाद release कर सकता है. Release सिर्फ approval है; contract payout तब दिखाता है जब provider transfer बताए या owner bank reference record करे.'
        },
        {
            id: 'marketplacePayment',
            b_en: 'Escrow is funded by the client; a release is not a payout until the transfer is recorded.',
            b_hi: 'Escrow client fund करता है; transfer record होने तक release payout नहीं है.',
            kw: ['escrow', 'fund escrow', 'payout', 'payout kab', 'refund', 'release payment', 'payment release',
                'payment released', 'paisa kab milega', 'paise kab', 'payment kab', 'escrow kaise', 'payout kaise',
                'milestone payment', 'रिफंड', 'पैसा कब', 'भुगतान कब', 'एस्क्रो'],
            chips: ['findWork', 'postJobBot', 'human'],
            en: 'On a marketplace contract:<br><br>1. The client opens <b>Active Contracts</b> in the portal and chooses <b>Fund escrow</b> when the payment provider is configured. The browser never sends an amount; the server reads the agreed contract amount.<br>2. A signature-verified provider webhook moves the contract to <b>funded</b>. An authorization alone does not.<br>3. The freelancer delivers a milestone; the client accepts it.<br>4. The owner can then <b>release</b> the escrow. A release is an approval, not proof of payment.<br>5. The contract shows <b>Payout recorded</b> only when the provider reports the transfer or the owner records the bank/UPI reference. Until then it says <b>Release approved — payout not yet confirmed</b>.<br><br>A refund follows the same rule: the provider event or the owner record moves it, never a browser button. The 2% platform fee is shown on the record. No card data is stored on this site.',
            hi: 'Marketplace contract पर:<br><br>1. Client portal के <b>Active Contracts</b> में <b>Fund escrow</b> चुनता है, जब payment provider जुड़ा हो. Browser amount नहीं भेजता; server contract की agreed amount पढ़ता है.<br>2. Signature-verified provider webhook contract को <b>funded</b> करता है. सिर्फ authorization से नहीं.<br>3. Freelancer milestone deliver करता है; client accept करता है.<br>4. फिर owner escrow <b>release</b> कर सकता है. Release सिर्फ approval है, payment का सबूत नहीं.<br>5. Contract <b>Payout recorded</b> तब दिखाता है जब provider transfer बताए या owner bank/UPI reference record करे. तब तक <b>Release approved — payout not yet confirmed</b> रहता है.<br><br>Refund भी इसी नियम से: provider event या owner record, browser button से नहीं. 2% platform fee record पर दिखती है. इस site पर card data नहीं रखा जाता.'
        },
        {
            id: 'fileUpload',
            b_en: 'Files go through the contract card; resumes go through the profile editor.',
            b_hi: 'File contract card से; resume profile editor से.',
            kw: ['upload file', 'file upload', 'send file', 'share file', 'file bhej', 'file bhejo', 'attachment',
                'file kaise', 'upload kaise', 'upload karna', 'document bhej', 'deliver file',
                'फाइल भेज', 'फाइल अपलोड', 'फ़ाइल भेज', 'फ़ाइल अपलोड', 'फाइल कैसे', 'फाइल कहाँ', 'फ़ाइल कैसे'],
            chips: ['findWork', 'proposalBot', 'human'],
            en: 'For project work, open <b>Portal → Active Contracts</b> and use the <b>Project files</b> panel on the contract. Both parties can upload and download there; the other party is notified.<br><br>• R2 uploads support up to <b>150 MiB per file</b> and <b>500 selected files</b>. The legacy Supabase bucket remains limited to 25 MiB.<br>• <b>Choose folder</b> packages the folder structure into a ZIP: up to 500 files and 250 MiB expanded, with the resulting ZIP still limited to 150 MiB. Folder selection depends on browser support.<br>• Common documents, images, audio, video, archives, design assets, datasets and source files are supported subject to validation. Some executable launchers are blocked; <b>.ps1/.psm1 are inert downloadable project data and are never executed</b>.<br>• Browser and server structural/signature checks are <b>not antivirus or ClamAV</b>. Files stay private to authorized project participants; downloads require a clean server verdict and authorization.<br>• For files above 150 MiB, use a cloud link only when access is restricted to the intended project participants.<br><br>A <b>resume</b> is different: open your profile editor and upload a PDF up to 5 MB. Clients see it from Find Talent and from your proposal.',
            hi: 'Project के काम के लिए <b>Portal → Active Contracts</b> खोलिए और contract के <b>Project files</b> panel का इस्तेमाल कीजिए. दोनों पक्ष वहाँ upload और download कर सकते हैं; दूसरे पक्ष को notification जाता है.<br><br>• इस deployment के R2 रास्ते पर एक file की सीमा <b>150 MiB</b> और एक selection में <b>500 files</b> है. पुराना Supabase Storage रास्ता 25 MiB तक सीमित है.<br>• <b>Choose folder</b> folder structure को ZIP में पैक करता है: अधिकतम 500 files और 250 MiB expanded data; बनी हुई ZIP भी 150 MiB के भीतर होनी चाहिए. Folder picker का support browser पर निर्भर है.<br>• सामान्य documents, images, audio, video, archives, design assets, datasets और source files validation के अधीन स्वीकार किए जाते हैं. कुछ executable launchers block होते हैं; <b>.ps1/.psm1 केवल inert downloadable project data हैं, इन्हें कभी execute नहीं किया जाता</b>.<br>• Browser और server के structural/signature checks <b>antivirus या ClamAV नहीं हैं</b>. Files केवल authorized project participants को मिलती हैं; download के लिए server का clean verdict और permission दोनों ज़रूरी हैं.<br>• 150 MiB से बड़ी files के लिए cloud link तभी दें जब access सिर्फ संबंधित project participants तक सीमित हो.<br><br><b>Resume</b> अलग है: profile editor में 5 MB तक PDF upload कीजिए. Client उसे Find Talent और आपके proposal से देख सकता है.'
        },
        {
            id: 'nextSteps',
            b_en: 'A five-step start for a client and for a freelancer.',
            b_hi: 'Client और freelancer के लिए पाँच कदम.',
            kw: ['what next', 'next step', 'how to start', 'how do i start', 'start kaise', 'shuru kaise',
                'first step', 'getting started', 'start as a client', 'start as a freelancer',
                'naya hoon', 'new here', 'कैसे शुरू', 'पहला कदम', 'नया हूँ', 'क्या करूँ'],
            chips: ['postJobBot', 'findWork', 'fileUpload', 'marketplacePayment'],
            en: '<b>If you are a client:</b><br>1. <b>Post a project</b> with the scope and a fixed budget.<br>2. Review proposals and shortlist.<br>3. Hire: accepting a bid creates the contract.<br>4. Fund escrow on the active contract when payments are configured.<br>5. Accept the delivered milestone, complete the contract and leave a review.<br><br><b>If you are a freelancer:</b><br>1. Complete your profile: skills, rate and a resume.<br>2. Apply to open projects on <b>Find Work</b>.<br>3. Deliver a milestone and mark it delivered.<br>4. Share files from the contract card.<br>5. The client accepts; the payout reference appears after the owner records the transfer.<br><br>Both roles use the same portal. Tell me your role and I will open the right task.',
            hi: '<b>Client हैं:</b><br>1. scope और fixed budget के साथ <b>project post</b> कीजिए.<br>2. Proposal देखिए और shortlist कीजिए.<br>3. Hire कीजिए: bid accept करने से contract बनता है.<br>4. Payment configured हो तो active contract पर escrow fund कीजिए.<br>5. Delivered milestone accept कीजिए, contract complete कीजिए और review दीजिए.<br><br><b>Freelancer हैं:</b><br>1. Profile पूरी कीजिए: skills, rate और resume.<br>2. <b>Find Work</b> पर open project में apply कीजिए.<br>3. Milestone deliver करके delivered mark कीजिए.<br>4. Contract card से file भेजिए.<br>5. Client accept करेगा; owner transfer record करने के बाद payout reference दिखेगा.<br><br>दोनों roles एक ही portal इस्तेमाल करते हैं. अपना role बताइए, मैं सही task खोल दूँगा.'
        },
        {
            id: 'remote',
            kw: ['international', 'abroad', 'remote', 'timezone', 'outside india', 'usa', 'uk', 'canada', 'australia', 'dubai', 'दूसरे देश', 'विदेश', 'time zone'],
            en: 'Yes. All work is delivered remotely for clients worldwide (USA, UK, Canada, UAE, Australia, Europe, India). Communication is by email and WhatsApp, and meetings can be scheduled in your time zone. Files are shared as downloadable links.',
            hi: 'हाँ. सारा काम दुनिया भर के client के लिए remotely होता है (USA, UK, Canada, UAE, Australia, Europe, India). बातचीत email और WhatsApp पर, और meeting आपके time zone में तय हो सकती है. File download link से मिलती है.'
        },
        {
            id: 'hireTalent',
            kw: ['hire', 'hire talent', 'freelancer chahiye', 'find talent', 'find freelancer', 'वर्कर चाहिए', 'फ्रीलांसर', 'staff', 'team'],
            en: 'Need a specialist? Browse verified profiles on ' + a(L.findTalent, 'Find Talent') + ' and message them directly. If you would rather describe the job once, post it free on ' + a(L.postJob, 'Post a Job') + ' and let freelancers apply.<br><br>Posting a project is free: you only pay the freelancer you choose.',
            hi: 'Specialist चाहिए? ' + a(L.findTalent, 'Find Talent') + ' पर verified profile देखिए और सीधे message कीजिए. या एक बार job लिखकर ' + a(L.postJob, 'Post a Job') + ' पर मुफ्त डाल दीजिए, freelancer खुद apply करेंगे.<br><br>Project डालना मुफ्त है: पैसा सिर्फ उस freelancer को जो आप चुनें.'
        },
        {
            id: 'findWork',
            kw: ['work chahiye', 'kaam chahiye', 'kam chahiye', 'job chahiye', 'freelance job', 'as freelancer', 'i am a freelancer', 'find work', 'काम चाहिए', 'नौकरी', 'worker signup', 'register as', 'apply karna'],
            en: 'Want work? Create a free worker account at ' + a(L.portal, 'the portal') + ', complete your profile with skills and a portfolio link, then apply to open projects on ' + a(L.jobs, 'Find Work') + '.<br><br>Clients post fixed-price projects, so you know the budget before you apply. There is no fee to join.',
            hi: 'काम चाहिए? ' + a(L.portal, 'portal') + ' पर मुफ्त worker account बनाइए, profile में skill और portfolio link भरिए, फिर ' + a(L.jobs, 'Find Work') + ' पर open project में apply कीजिए.<br><br>Client fixed-price project डालते हैं, यानी apply से पहले budget पता रहता है. जुड़ने का कोई शुल्क नहीं.'
        },
        {
            id: 'human',
            kw: ['human', 'person', 'talk to someone', 'call', 'phone', 'whatsapp', 'contact', 'email', 'support', 'baat karni', 'बात करनी', 'संपर्क', 'agent'],
            chips: ['contactPage', 'quote', 'pricing'],
            en: 'Happy to connect you with the team:<br><br>• WhatsApp: ' + a(L.whatsapp, '+91 88251 83628') + '<br>• Email: ' + a(L.email, 'gahonsh@gmail.com') + '<br>• Contact form: ' + a(L.contact, 'contact page') + '<br><br>Normal reply time is 1-3 hours during the day (IST). Tell me your project too and I can prepare the details for them.',
            hi: 'Team से जोड़ देता हूँ:<br><br>• WhatsApp: ' + a(L.whatsapp, '+91 88251 83628') + '<br>• Email: ' + a(L.email, 'gahonsh@gmail.com') + '<br>• Contact form: ' + a(L.contact, 'contact page') + '<br><br>दिन में (IST) जवाब आम तौर पर 1-3 घंटे में आता है. अपना project भी बता दीजिए, मैं details तैयार कर दूँगा.'
        },
        {
            id: 'contactPage',
            kw: ['contact page', 'form', 'enquiry', 'inquiry', 'message bhej', 'फॉर्म'],
            en: 'The contact form is here: ' + a(L.contact, 'contact page') + '. Fill name, email, service and budget, and it lands in our dashboard with an instant email alert. You can also write to ' + a(L.email, 'gahonsh@gmail.com') + '.',
            hi: 'Contact form यहाँ है: ' + a(L.contact, 'contact page') + '. नाम, email, service और budget भरिए, वो हमारे dashboard में पहुँचता है और तुरंत email alert आता है. ' + a(L.email, 'gahonsh@gmail.com') + ' पर भी लिख सकते हैं.'
        },
        {
            id: 'quote',
            kw: ['quote', 'quotation', 'proposal', 'get started', 'start project', 'hire you', 'kaam karwana', 'शुरू करना', 'क्वोट', 'कीमत बताओ', 'estimate', 'requirement'],
            chips: ['pricing', 'human'],
            en: 'Let us prepare a quote. I need three things: your name, your email, and a line about the work.<br><br>Type your *name* to start.',
            hi: 'चलिए quote तैयार करते हैं. तीन चीज़ें चाहिए: आपका नाम, email, और काम के बारे में एक लाइन.<br><br>शुरू करने के लिए अपना *नाम* लिखिए.'
        },
        {
            id: 'tech',
            kw: ['tech stack', 'technology', 'which technology', 'stack', 'framework', 'python', 'php', 'laravel', 'flutter', 'mysql', 'mongodb', 'postgres', 'java'],
            en: 'Stack we work in: JavaScript and TypeScript, Node.js with Express, React, PHP and Laravel, Python for automation, MySQL, PostgreSQL and MongoDB, plus Flutter for Android and iOS. Excel and VBA for spreadsheet work.',
            hi: 'हमारा stack: JavaScript और TypeScript, Node.js (Express), React, PHP और Laravel, automation के लिए Python, MySQL, PostgreSQL और MongoDB, और Android/iOS के लिए Flutter. Spreadsheet के लिए Excel और VBA.'
        },
        {
            id: 'guarantee',
            kw: ['guarantee', 'warranty', 'support after', 'bug', 'refund', 'money back', 'गारंटी', 'रिफंड', 'trust', 'safe'],
            en: 'What you get in writing:<br><br>• Fixed price agreed before work starts<br>• 7 days of free bug support after delivery<br>• Revisions inside the agreed scope at no cost<br><br>If something is broken after delivery, it is fixed free. A refund is discussed only if the agreed deliverable is not provided at all, and it is settled case by case.',
            hi: 'लिखित में ये मिलता है:<br><br>• काम शुरू होने से पहले पक्की कीमत<br>• Delivery के बाद 7 दिन मुफ्त bug support<br>• तय scope के अंदर revision मुफ्त<br><br>Delivery के बाद कुछ टूटा हो तो मुफ्त ठीक होगा. Refund सिर्फ तब बात होती है जब तय किया हुआ deliverable दिया ही न जाए, और वो case by case तय होता है.'
        },
        {
            id: 'security',
            kw: ['nda', 'confidential', 'data safety', 'privacy', 'secure', 'गोपनीय', 'सुरक्षा', 'secret'],
            en: 'Your data stays private: files are used only for your project, client data is never shown in samples, and we can sign an NDA before you share anything sensitive. See the ' + a(BASE + 'privacy-policy.html', 'privacy policy') + '.',
            hi: 'आपका data निजी रहता है: file सिर्फ आपके project के लिए इस्तेमाल होती है, client data कभी sample में नहीं दिखता, और संवेदनशील चीज़ भेजने से पहले NDA साइन कर सकते हैं. देखिए ' + a(BASE + 'privacy-policy.html', 'privacy policy') + '.'
        },
        {
            id: 'about',
            kw: ['who are you', 'about', 'company', 'gahonsh', 'where are you', 'location', 'address', 'कौन हो', 'कहाँ', 'पता', 'established'],
            en: 'GAHONSH FREELANCING is a digital solutions studio in Bundu, Ranchi, Jharkhand, India, working with clients worldwide. We do Excel automation, PDF and presentation design, websites and AI workflows. More: ' + a(L.about, 'about page') + '.',
            hi: 'GAHONSH FREELANCING एक digital solutions studio है, बुंडू, राँची, झारखंड, भारत में, और client दुनिया भर के हैं. काम: Excel automation, PDF और presentation design, website और AI workflow. और जानिए: ' + a(L.about, 'about page') + '.'
        },
        {
            id: 'language',
            kw: ['hindi', 'english', 'language', 'भाषा', 'हिंदी'],
            en: 'You can chat in English or हिंदी (Hinglish is fine too). I reply in whichever language you write in, and the team handles calls and documents in both.',
            hi: 'आप English या हिंदी (Hinglish भी) में चैट कर सकते हैं. आप जिस भाषा में लिखेंगे, मैं उसी में जवाब दूँगा. Team calls और documents दोनों भाषाओं में करती है.'
        },
        {
            id: 'links',
            kw: ['link', 'links', 'all links', 'सारे लिंक', 'url', 'page'],
            en: 'Everything in one place:<br><br>• ' + a(L.services, 'Services') + '<br>• ' + a(L.pricing, 'Pricing') + '<br>• ' + a(L.portfolio, 'Portfolio and samples') + '<br>• ' + a(L.bundle, 'Download all 10 files') + '<br>• ' + a(L.jobs, 'Find Work') + ' and ' + a(L.postJob, 'Post a Job') + '<br>• ' + a(L.contact, 'Contact') + '<br>• ' + a(L.whatsapp, 'WhatsApp') + ' and ' + a(L.email, 'Email'),
            hi: 'सब कुछ एक जगह:<br><br>• ' + a(L.services, 'Services') + '<br>• ' + a(L.pricing, 'Pricing') + '<br>• ' + a(L.portfolio, 'Portfolio और samples') + '<br>• ' + a(L.bundle, 'दसों file download') + '<br>• ' + a(L.jobs, 'Find Work') + ' और ' + a(L.postJob, 'Post a Job') + '<br>• ' + a(L.contact, 'Contact') + '<br>• ' + a(L.whatsapp, 'WhatsApp') + ' और ' + a(L.email, 'Email')
        },
        {
            id: 'thanks',
            kw: ['thanks', 'thank you', 'dhanyavad', 'धन्यवाद', 'शुक्रिया', 'great', 'nice', 'ok', 'okay', 'theek', 'thik'],
            en: 'Happy to help. If you want a quote, just say *quote* and I will take three details.',
            hi: 'खुशी हुई मदद करके. Quote चाहिए तो *quote* लिखिए, तीन details ले लूँगा.'
        },
        {
            id: 'bye',
            kw: ['bye', 'goodbye', 'see you', 'अलविदा', 'बाय'],
            en: 'Thanks for stopping by. The samples stay open at ' + a(L.portfolio, 'portfolio') + ' whenever you need them.',
            hi: 'आने के लिए धन्यवाद. Sample ' + a(L.portfolio, 'portfolio') + ' पर हमेशा खुले हैं, जब ज़रूरत हो देख लीजिए.'
        },
        // Action intents start a guided task instead of returning a canned answer.
        {
            id: 'buildProfileBot', action: 'profile',
            // 'mera profile' / 'my profile' used to live here and swallowed
            // every "is my profile set up?" question into the six-step wizard.
            // Only phrases that ask to *edit* the profile belong here.
            kw: ['build my profile', 'build profile', 'profile banao', 'profile banani', 'profile bana do',
                'profile update', 'update profile', 'edit profile', 'mera profile banao', 'mera profile update',
                'profile complete karo', 'profile fill', 'profile bharo',
                'प्रोफाइल बनाओ', 'प्रोफाइल अपडेट', 'प्रोफ़ाइल बनाओ', 'प्रोफ़ाइल अपडेट'],
            chips: []
        },
        {
            id: 'postJobBot', action: 'job',
            kw: ['post a job', 'post job', 'job post', 'job dalna', 'job daal', 'project post', 'hire someone', 'job publish', 'publish job', 'जॉब पोस्ट', 'काम देना', 'project dalna'],
            chips: []
        },
        {
            id: 'proposalBot', action: 'proposal',
            kw: ['submit a proposal', 'proposal bhej', 'proposal submit', 'submit proposal', 'apply to a job', 'bid karna', 'bid submit', 'प्रस्ताव भेज', 'proposal भेज'],
            chips: []
        },
        {
            id: 'uploadResumeBot', action: 'resume',
            kw: ['upload resume', 'resume upload', 'resume upload karna', 'resume upload kaise', 'upload cv', 'cv upload', 'cv upload karna', 'resume add', 'add resume', 'रिज्यूमे अपलोड', 'सीवी अपलोड'],
            chips: []
        },
        {
            id: 'profileAudit', action: 'profileAudit',
            // Every phrasing of "how complete is my profile?" lands here. The
            // audit reads the signed-in account only (see startProfileAudit).
            kw: ['check my profile', 'profile check', 'profile audit', 'profile review',
                'what is missing in my profile', 'profile me kya kami', 'profile mein kya kami',
                'mera profile kaisa', 'profile kaisi hai', 'profile improve', 'profile strong',
                'profile kitna', 'profile set hua', 'profile set hai', 'profile hai ya nahi',
                'mera profile kitna', 'mera profile dekho', 'mera profile dekhen', 'mera profile dekh',
                'mera profile report', 'profile report', 'profile status', 'profile complete hai',
                'profile sahi hai', 'mera profile set', 'profile setup',
                'प्रोफाइल चेक', 'प्रोफाइल में क्या कमी', 'प्रोफाइल कैसी', 'प्रोफाइल कैसा',
                'प्रोफ़ाइल कैसा', 'प्रोफाइल कितना',
                'प्रोफाइल सेट', 'प्रोफाइल रिपोर्ट', 'प्रोफाइल देख', 'प्रोफाइल स्टेटस',
                'प्रोफाइल स्थिति', 'प्रोफ़ाइल कितना', 'प्रोफ़ाइल देख', 'प्रोफ़ाइल स्थिति'],
            chips: []
        },
        {
            id: 'jobAudit', action: 'jobAudit',
            // Clients ask about a "project" or a "posting" more often than a
            // "job post", so both words route here. Client-only: the check
            // reads getMyJobs(), never a job belonging to someone else.
            kw: ['check my job', 'job check', 'job audit', 'job review', 'improve my job', 'job improve',
                'what is missing in my job post', 'job post me kya kami', 'job post mein kya kami',
                'mera job kaisa', 'job post improve', 'job post kaisa', 'job post check',
                'job posting check', 'mera job post check',
                'project check', 'project audit', 'project report', 'mera project kaisa',
                'mera project check', 'mera project dekho', 'mera project dekhen',
                'project me kya kami', 'project mein kya kami', 'project posting me kya kami',
                'posting me kya kami', 'posting mein kya kami', 'mera posting kaisa',
                'जॉब चेक', 'जॉब में क्या कमी', 'जॉब कैसा', 'जॉब पोस्ट कैसा',
                'प्रोजेक्ट चेक', 'प्रोजेक्ट में क्या कमी', 'प्रोजेक्ट कैसा',
                'पोस्टिंग में क्या कमी', 'प्रोजेक्ट देख'],
            chips: []
        },
        {
            id: 'profileFix', action: 'profileFix',
            kw: ['fix my profile', 'profile fix', 'complete my profile', 'profile complete karo', 'profile theek karo', 'profile bhar do', 'profile gaps', 'प्रोफाइल पूरा करो', 'प्रोफाइल ठीक करो'],
            chips: []
        },
        {
            id: 'jobFix', action: 'jobFix',
            kw: ['fix my job', 'job fix', 'improve this job', 'job theek karo', 'job sudharo', 'job post fix', 'जॉब ठीक करो', 'जॉब सुधारो'],
            chips: []
        },
        {
            id: 'botHelp',
            kw: ['what can you do', 'what can i do', 'what do you do for me', 'help', 'kya kar sakta', 'kya kya kaam', 'kya kar sakte', 'commands', 'options', 'capabilities', 'तुम क्या कर सकते', 'क्या कर सकते हो', 'मदद'],
            chips: ['profileAudit', 'jobAudit', 'postJobBot', 'buildProfileBot', 'uploadResume', 'proposalBot', 'findWork', 'nextSteps', 'fileUpload', 'marketplacePayment', 'human'],
            en: 'I can do these tasks with you:<br><br>• <b>Check my profile</b> — I score your saved profile and tell you what is missing or weak, then I can fill the gaps.<br>• <b>Check my job post</b> — I score a job you posted and tell you what to improve so the offer is clear and attractive.<br>• <b>Post a job</b> — paste a whole brief or attach a TXT/MD file; I extract title, category, scope, budget, duration and skills, ask only the gaps, then publish after your confirmation (client account).<br>• <b>Build or update a profile</b> — name, title, location, skills, rate and bio (worker or client).<br>• <b>Upload a resume</b> — I open the profile editor for a PDF up to 5 MB (worker).<br>• <b>Submit a proposal</b> — paste a job link, then give your bid, days and cover letter (worker).<br>• <b>File upload</b> — where project files and resumes go, and the size limits.<br>• <b>Escrow and payouts</b> — how funding, release and the payout reference work.<br>• <b>First steps</b> — a five-step start for a client or a freelancer.<br>• <b>Find work / Find talent</b> — open the right directory.<br>• <b>Quote</b> — I take your name, email and project and send it to the team.<br><br>Sign-in is required for checks, posting, applying and saving a profile, and I only ever read the account that is signed in — never the profile, email, resume or files of another member. I cannot take payments, approve accounts or bypass the site rules.',
            hi: 'मैं आपके साथ ये काम कर सकता हूँ:<br><br>• <b>Profile check</b> — आपकी सेव की हुई profile को score करके बताता हूँ कि क्या कमी है, फिर उसे भर भी सकता हूँ.<br>• <b>Job post check</b> — आपकी post की हुई job को score करके बताता हूँ कि offer को साफ और आकर्षक बनाने के लिए क्या सुधारें.<br>• <b>Job post</b> — पूरा brief paste कीजिए या TXT/MD file attach कीजिए; मैं title, category, scope, budget, duration और skills निकालकर सिर्फ बाकी जानकारी पूछता हूँ, फिर confirmation के बाद publish करता हूँ (client account).<br>• <b>Profile बनाना/अपडेट</b> — नाम, title, location, skills, rate और bio (worker या client).<br>• <b>Resume upload</b> — 5 MB तक PDF के लिए profile editor खोलता हूँ (worker).<br>• <b>Proposal भेजना</b> — job link paste कीजिए, फिर bid, days और cover letter (worker).<br>• <b>File upload</b> — project file और resume कहाँ जाती है, और size limit.<br>• <b>Escrow और payout</b> — funding, release और payout reference कैसे काम करते हैं.<br>• <b>पहले कदम</b> — client या freelancer के लिए पाँच कदम.<br>• <b>Find work / Find talent</b> — सही directory खोलता हूँ.<br>• <b>Quote</b> — नाम, email और project लेकर team तक भेजता हूँ.<br><br>Check, post, apply और profile सेव करने के लिए sign-in ज़रूरी है, और मैं सिर्फ उसी account को पढ़ता हूँ जो signed in है — किसी दूसरे member की profile, email, resume या file कभी नहीं. Payment, account approval या site के नियम bypass करना मैं नहीं कर सकता.'
        }
    ];

    var SERVICEISH = { excel: 1, pdf: 1, ppt: 1, web: 1, ai: 1, branding: 1 };
    var MODIFIER = { pricing: 1, timeline: 1, payment: 1, process: 1 };

    var INTENTS = {};
    KB.forEach(function (i) { INTENTS[i.id] = i; });

    var CHIP_LABEL = {
        services: { en: 'Services', hi: 'सेवाएँ' },
        pricing: { en: 'Pricing', hi: 'कीमत' },
        portfolio: { en: 'Portfolio', hi: 'पोर्टफोलियो' },
        excel: { en: 'Excel work', hi: 'Excel काम' },
        excelSamples: { en: 'Excel samples', hi: 'Excel sample' },
        pdf: { en: 'PDF design', hi: 'PDF design' },
        pdfSamples: { en: 'PDF samples', hi: 'PDF sample' },
        deckSample: { en: 'Deck sample', hi: 'Deck sample' },
        bundle: { en: 'All files', hi: 'सारी file' },
        web: { en: 'Website', hi: 'Website' },
        timeline: { en: 'Timeline', hi: 'कितना समय' },
        process: { en: 'How it works', hi: 'कैसे काम' },
        starter: { en: 'Starter plan', hi: 'Starter plan' },
        professional: { en: 'Professional plan', hi: 'Professional plan' },
        quote: { en: 'Get a quote', hi: 'Quote लीजिए' },
        human: { en: 'Talk to a human', hi: 'Team से बात' },
        contactPage: { en: 'Contact form', hi: 'Contact form' },
        links: { en: 'All links', hi: 'सारे link' },
        findWork: { en: 'Find work', hi: 'काम खोजें' },
        nextSteps: { en: 'First steps', hi: 'पहले कदम' },
        fileUpload: { en: 'File upload', hi: 'File upload' },
        marketplacePayment: { en: 'Escrow & payouts', hi: 'Escrow और payout' },
        hireTalent: { en: 'Find talent', hi: 'Talent खोजें' },
        botHelp: { en: 'What I can do', hi: 'मैं क्या कर सकता हूँ' },
        profileAudit: { en: 'Check my profile', hi: 'Profile check करें' },
        jobAudit: { en: 'Check my job post', hi: 'Job post check करें' },
        fixProfile: { en: 'Fix my profile', hi: 'Profile पूरा करें' },
        fixJob: { en: 'Improve this job', hi: 'Job सुधारें' },
        postJobBot: { en: 'Post a job', hi: 'Job post करें' },
        buildProfileBot: { en: 'Build my profile', hi: 'Profile बनाएँ' },
        proposalBot: { en: 'Submit a proposal', hi: 'Proposal भेजें' },
        uploadResume: { en: 'Upload resume', hi: 'Resume upload' },
        viewResume: { en: 'View my resume', hi: 'मेरा resume देखें' },
        dashboard: { en: 'My portal', hi: 'मेरा portal' },
        signIn: { en: 'Sign in', hi: 'Sign in' },
        continueTask: { en: 'Continue', hi: 'जारी रखें' },
        cancelTask: { en: 'Cancel', hi: 'रद्द करें' },
        skipTask: { en: 'Skip', hi: 'छोड़ें' },
        confirmTask: { en: 'Confirm', hi: 'पक्का करें' },
        editTask: { en: 'Edit', hi: 'बदलें' }
    };

    // Chips that drive a guided task get a stronger visual treatment.
    var ACTION_CHIPS = {
        postJobBot: 1, buildProfileBot: 1, proposalBot: 1, uploadResume: 1, viewResume: 1,
        profileAudit: 1, jobAudit: 1, fixProfile: 1, fixJob: 1,
        dashboard: 1, signIn: 1, continueTask: 1, cancelTask: 1,
        skipTask: 1, confirmTask: 1, editTask: 1
    };

    var DEFAULT_CHIPS = ['postJobBot', 'buildProfileBot', 'proposalBot', 'botHelp', 'services', 'pricing', 'human'];

    /* -------------------------------------------------------------- language */
    var HINGLISH = /\b(kya|kyu|kyun|kaise|kaisa|kitna|kitne|kitni|chahiye|chaiye|batao|bataiye|hai|hain|nahi|nahin|mujhe|muje|karna|karwana|karwane|kaam|kam|paisa|paise|kab|jaldi|accha|acha|theek|thik|haan|han|bhai|bhaiya|dijiye|dijie|kijiye|banwana|banwana|banana|banao|dekho|dikhao|sakte|sakta|milega|milegi|lagta|lagega|aap|tu|tum|mera|meri|apna|koi|kuch|sab|zyada|kam)\b/i;

    function detectLang(text) {
        if (/[\u0900-\u097F]/.test(text)) return 'hi';
        if (HINGLISH.test(text)) return 'hi';
        return 'en';
    }

    function norm(s) {
        // Keep combining marks (\p{M}) so Devanagari vowel signs survive;
        // otherwise "प्रोफाइल" is stripped and never matches its keyword.
        return ' ' + String(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ') + ' ';
    }

    function score(text, intent) {
        var n = norm(text);
        var total = 0;
        intent.kw.forEach(function (k) {
            var kk = String(k).toLowerCase().trim();
            if (!kk) return;
            if (kk.indexOf(' ') > -1 || /[\u0900-\u097F]/.test(kk)) {
                if (n.indexOf(' ' + kk + ' ') > -1 || n.indexOf(kk) > -1) total += 3 + kk.split(' ').length;
            } else {
                var re = new RegExp('(^|\\s)' + kk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)', 'i');
                if (re.test(n)) total += 2 + kk.length / 8;
            }
        });
        return total;
    }

    function best(text) {
        var top = null, topScore = 0;
        KB.forEach(function (i) {
            var s = score(text, i);
            if (s > topScore) { topScore = s; top = i; }
        });
        return topScore >= 2 ? top : null;
    }

    /* --------------------------------------------------------------- helpers */
    var $ = function (sel, root) { return (root || document).querySelector(sel); };

    function el(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (html != null) e.innerHTML = html;
        return e;
    }

    function fmt(text) {
        return text.replace(/\*([^*]+)\*/g, '<strong>$1</strong>');
    }

    function nowTime() {
        try {
            return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (e) { return ''; }
    }

    function store(key, val) {
        try {
            if (val === undefined) return localStorage.getItem(key);
            localStorage.setItem(key, val);
        } catch (e) { return null; }
    }

    /* ------------------------------------------------------------- the widget */
    var CSS = ''
        + '#gc-root{--gc-bg:#0b1220;--gc-panel:#0e1728;--gc-line:rgba(255,255,255,.10);--gc-text:#eaf1ff;--gc-muted:#93a4bd;--gc-accent:#00e0b8;--gc-accent2:#2b8cff;--gc-bubble:#18233a;--gc-user:linear-gradient(135deg,#00d9b2,#2b8cff);'
        + 'position:fixed;z-index:99998;right:max(12px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));font-family:"Plus Jakarta Sans",system-ui,-apple-system,Segoe UI,sans-serif;}'
        + 'body.light-mode #gc-root{--gc-bg:#ffffff;--gc-panel:#ffffff;--gc-line:rgba(15,23,42,.12);--gc-text:#0f172a;--gc-muted:#54637a;--gc-accent:#0d9488;--gc-accent2:#1d4ed8;--gc-bubble:#f1f5f9;}'
        + '#gc-launch{width:60px;height:60px;border-radius:50%;border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#00d9b2,#2b8cff);box-shadow:0 10px 30px rgba(0,180,180,.35);position:relative;transition:transform .18s ease;}'
        + '#gc-launch:hover{transform:scale(1.07);}'
        + '#gc-launch svg{width:27px;height:27px;fill:#04121f;}'
        + '#gc-dot{position:absolute;top:-2px;right:-2px;width:15px;height:15px;background:#22c55e;border:2px solid #04121f;border-radius:50%;}'
        + '#gc-badge{position:absolute;top:-4px;left:-4px;min-width:19px;height:19px;padding:0 5px;border-radius:10px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;display:none;align-items:center;justify-content:center;}'
        + '#gc-panel{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(88px + env(safe-area-inset-bottom));width:min(376px,calc(100vw - 24px));height:min(610px,calc(100vh - 120px));max-height:calc(100dvh - 120px);background:var(--gc-panel);border:1px solid var(--gc-line);border-radius:18px;box-shadow:0 24px 70px rgba(0,0,0,.45);display:none;flex-direction:column;overflow:hidden;color:var(--gc-text);}'
        + '#gc-panel.open{display:flex;animation:gcIn .18s ease-out;}'
        + '@keyframes gcIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}'
        + '.gc-head{display:flex;align-items:center;gap:10px;padding:13px 14px;background:linear-gradient(135deg,rgba(0,217,178,.16),rgba(43,140,255,.16));border-bottom:1px solid var(--gc-line);}'
        + '.gc-av{width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,#00d9b2,#2b8cff);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;color:#04121f;flex:0 0 auto;}'
        + '.gc-tt{flex:1;min-width:0;}'
        + '.gc-tt b{display:block;font-size:14px;letter-spacing:.2px;}'
        + '.gc-tt span{display:block;font-size:11px;color:var(--gc-muted);margin-top:2px;}'
        + '.gc-x{background:transparent;border:0;color:var(--gc-muted);font-size:20px;line-height:1;cursor:pointer;padding:4px 2px;}'
        + '.gc-x:hover{color:var(--gc-text);}'
        + '#gc-log{flex:1;min-height:0;overflow-y:auto;padding:14px 13px 6px;display:flex;flex-direction:column;gap:10px;scrollbar-width:thin;}'
        + '.gc-row{display:flex;gap:8px;align-items:flex-end;max-width:100%;}'
        + '.gc-row.me{justify-content:flex-end;}'
        + '.gc-b{max-width:88%;padding:10px 12px;border-radius:14px;font-size:13.5px;line-height:1.55;background:var(--gc-bubble);border:1px solid var(--gc-line);word-wrap:break-word;overflow-wrap:anywhere;}'
        + '.gc-row.me .gc-b{background:var(--gc-user);color:#04121f;border:0;font-weight:500;}'
        + '.gc-b a{color:var(--gc-accent2);text-decoration:underline;text-underline-offset:2px;font-weight:600;}'
        + 'body.light-mode .gc-b a{color:#1d4ed8;}'
        + '.gc-row.me .gc-b a{color:#04121f;}'
        + '.gc-t{font-size:10px;color:var(--gc-muted);margin:0 4px 2px;align-self:flex-end;}'
        + '.gc-chips{display:flex;flex-wrap:wrap;gap:6px;padding:2px 13px 10px;}'
        + '.gc-chip{border:1px solid var(--gc-line);background:rgba(255,255,255,.04);color:var(--gc-text);font-size:12px;padding:6px 11px;border-radius:20px;cursor:pointer;font-family:inherit;}'
        + '.gc-chip:hover{border-color:var(--gc-accent);color:var(--gc-accent);}'
        + 'body.light-mode .gc-chip{background:#f8fafc;}'
        + '.gc-chip.gc-chip-action{border-color:rgba(0,224,184,.5);background:rgba(0,224,184,.09);font-weight:600;}'
        + 'body.light-mode .gc-chip.gc-chip-action{background:#ecfdf5;border-color:#0d9488;}'
        + '.gc-step{display:inline-block;font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--gc-accent);margin-bottom:4px;}'
        + '.gc-summary{margin-top:8px;padding:10px 11px;border:1px solid var(--gc-line);border-radius:10px;background:rgba(255,255,255,.03);font-size:12.5px;line-height:1.6;}'
        + 'body.light-mode .gc-summary{background:#f8fafc;}'
        + '.gc-audit{margin-top:2px;}'
        + '.gc-audit-head{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;margin-bottom:6px;}'
        + '.gc-audit-head span{font-weight:800;color:var(--gc-accent);white-space:nowrap;}'
        + '.gc-audit-bar{height:7px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;margin-bottom:9px;}'
        + 'body.light-mode .gc-audit-bar{background:#e2e8f0;}'
        + '.gc-audit-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#00d9b2,#2b8cff);}'
        + '.gc-audit-item{display:flex;gap:7px;font-size:12.5px;line-height:1.45;margin:6px 0;}'
        + '.gc-audit-item>div{min-width:0;overflow-wrap:anywhere;}'
        + '.gc-audit-icon{flex:0 0 auto;}'
        + '.gc-audit-item b{font-weight:700;}'
        + '.gc-audit-missing b{color:#f87171;}'
        + '.gc-audit-warn b{color:#fbbf24;}'
        + 'body.light-mode .gc-audit-missing b{color:#b91c1c;}'
        + 'body.light-mode .gc-audit-warn b{color:#b45309;}'
        + '.gc-audit-tips{margin-top:9px;padding-top:8px;border-top:1px dashed var(--gc-line);font-size:12px;line-height:1.55;color:var(--gc-muted);}'
        + '.gc-form{display:flex;gap:8px;padding:10px 11px;border-top:1px solid var(--gc-line);background:var(--gc-panel);}'
        + '#gc-in{flex:1;width:100%;background:rgba(255,255,255,.05);border:1px solid var(--gc-line);border-radius:22px;padding:11px 14px;color:var(--gc-text);font-size:16px;font-family:inherit;outline:none;min-width:0;pointer-events:auto;user-select:text;-webkit-user-select:text;touch-action:manipulation;}'
        + 'body.light-mode #gc-in{background:#f8fafc;}'
        + '#gc-in:focus{border-color:var(--gc-accent);}'
        + '#gc-send{width:42px;height:42px;border-radius:50%;border:0;cursor:pointer;background:linear-gradient(135deg,#00d9b2,#2b8cff);display:flex;align-items:center;justify-content:center;flex:0 0 auto;}'
        + '#gc-send svg{width:18px;height:18px;fill:#04121f;}'
        + '#gc-file-btn{width:42px;height:42px;border-radius:50%;border:1px solid var(--gc-line);background:transparent;color:var(--gc-muted);display:flex;align-items:center;justify-content:center;flex:0 0 auto;cursor:pointer;padding:0;}'
        + '#gc-file-btn:hover{border-color:var(--gc-accent);color:var(--gc-accent);}'
        + '#gc-file-btn svg{width:18px;height:18px;}'
        + '#gc-mic-btn{width:42px;height:42px;border-radius:50%;border:1px solid var(--gc-line);background:transparent;color:var(--gc-muted);display:flex;align-items:center;justify-content:center;flex:0 0 auto;cursor:pointer;padding:0;}'
        + '#gc-mic-btn:hover{border-color:var(--gc-accent);color:var(--gc-accent);}'
        + '#gc-mic-btn.recording{border-color:#ef4444;background:#ef4444;color:#fff;animation:gcPulse 1.1s infinite;}'
        + '#gc-mic-btn svg{width:18px;height:18px;}'
        + '@keyframes gcPulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.45)}50%{box-shadow:0 0 0 7px rgba(239,68,68,0)}}'
        + '.gc-voice-bar{display:none;align-items:center;gap:8px;padding:7px 12px;border-top:1px solid var(--gc-line);background:var(--gc-panel);font-size:11.5px;color:var(--gc-muted);}'
        + '.gc-voice-bar.open{display:flex;}'
        + '#gc-voice-status{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
        + '#gc-voice-lang{max-width:145px;background:rgba(255,255,255,.05);border:1px solid var(--gc-line);border-radius:8px;color:var(--gc-text);padding:4px 5px;font-size:11px;font-family:inherit;}'
        + 'body.light-mode #gc-voice-lang{background:#f8fafc;}'
        + '.gc-voice-card{margin-top:8px;padding:10px 11px;border:1px solid var(--gc-line);border-radius:10px;background:rgba(255,255,255,.03);font-size:12.5px;line-height:1.55;}'
        + 'body.light-mode .gc-voice-card{background:#f8fafc;}'
        + '.gc-voice-card b{font-weight:800;}'
        + '.gc-voice-card .gc-voice-good{color:#34d399;}'
        + '.gc-voice-card .gc-voice-fair{color:#fbbf24;}'
        + '.gc-voice-card .gc-voice-poor{color:#f87171;}'
        + 'body.light-mode .gc-voice-card .gc-voice-good{color:#047857;}'
        + 'body.light-mode .gc-voice-card .gc-voice-fair{color:#b45309;}'
        + 'body.light-mode .gc-voice-card .gc-voice-poor{color:#b91c1c;}'
        + '.gc-voice-transcript{margin-top:6px;padding:7px 8px;border-radius:8px;background:rgba(0,0,0,.18);font-style:italic;overflow-wrap:anywhere;}'
        + 'body.light-mode .gc-voice-transcript{background:#fff;}'
        + '.gc-voice-meta{margin-top:6px;font-size:11px;color:var(--gc-muted);}'
        + '.gc-voice-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;}'
        + '.gc-voice-actions button{min-height:34px;border:1px solid var(--gc-line);border-radius:8px;background:transparent;color:var(--gc-text);font-family:inherit;font-size:11.5px;font-weight:700;padding:5px 9px;cursor:pointer;}'
        + '.gc-voice-actions button:hover{border-color:var(--gc-accent);color:var(--gc-accent);}'
        + '.gc-voice-actions button[data-gc-voice="use"]{background:rgba(0,224,184,.12);border-color:rgba(0,224,184,.45);}'
        + '.gc-foot{font-size:10px;text-align:center;color:var(--gc-muted);padding:0 10px 8px;}'
        + '.gc-typing{display:flex;gap:4px;padding:4px 0;}'
        + '.gc-typing i{width:6px;height:6px;border-radius:50%;background:var(--gc-muted);animation:gcB 1s infinite;}'
        + '.gc-typing i:nth-child(2){animation-delay:.15s}.gc-typing i:nth-child(3){animation-delay:.3s}'
        + '@keyframes gcB{0%,60%,100%{opacity:.25;transform:translateY(0)}30%{opacity:1;transform:translateY(-3px)}}'
        + '@media(max-width:480px){#gc-root{right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));}#gc-panel{right:12px;bottom:calc(82px + env(safe-area-inset-bottom));width:calc(100vw - 24px);height:min(560px,calc(100dvh - 106px));max-height:calc(100dvh - 106px);}'
        + '.gc-chip{min-height:48px;padding:10px 14px;font-size:13px;}.gc-x{width:48px;height:48px;padding:0;display:inline-flex;align-items:center;justify-content:center;}'
        + '#gc-in{min-height:48px;}#gc-send{width:48px;height:48px;}#gc-file-btn{width:48px;height:48px;}#gc-mic-btn{width:48px;height:48px;}#gc-voice-lang{min-height:48px;}.gc-voice-actions button{min-height:48px;}}';

    var root = el('div', '');
    root.id = 'gc-root';
    root.innerHTML = ''
        // Anchor target for the `href="#chat"` CTAs on the marketing pages.
        // Without it the link jumped to the top of the page and left a `#chat`
        // fragment in the URL that pointed at nothing.
        + '<span id="chat" aria-hidden="true"></span>'
        + '<button id="gc-launch" aria-label="Open chat">'
        + '<span id="gc-badge">1</span><span id="gc-dot"></span>'
        + '<svg viewBox="0 0 24 24"><path d="M12 3C6.9 3 2.8 6.5 2.8 10.9c0 2.4 1.2 4.6 3.2 6.1v3.6l3.3-1.8c.9.2 1.8.3 2.7.3 5.1 0 9.2-3.5 9.2-7.9S17.1 3 12 3zm1.1 10.7-2.3-2.4-4.3 2.4 4.7-5 2.4 2.4 4.2-2.4-4.7 5z"/></svg>'
        + '</button>'
        + '<div id="gc-panel" role="dialog" aria-label="Gahonsh assistant">'
        + '<div class="gc-head"><div class="gc-av">G</div><div class="gc-tt"><b>Gahonsh Assistant</b><span>Jobs, profiles, quotes · हिंदी / English</span></div><button class="gc-x" id="gc-close" aria-label="Close">&times;</button></div>'
        + '<div id="gc-log" aria-live="polite"></div><div class="gc-chips" id="gc-chips"></div>'
        + '<div class="gc-voice-bar" id="gc-voice-bar"><span id="gc-voice-status" role="status" aria-live="polite"></span><select id="gc-voice-lang" aria-label="Voice language"></select></div>'
        + '<div class="gc-form"><button id="gc-file-btn" type="button" aria-label="Attach a brief file (TXT, MD, PDF, DOCX)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.4 11.6-8.9 8.9a5.4 5.4 0 0 1-7.7-7.7l8.9-8.9a3.6 3.6 0 0 1 5.1 5.1l-8.9 8.9a1.8 1.8 0 0 1-2.5-2.5l8.2-8.2"/></svg></button><button id="gc-mic-btn" type="button" aria-label="Speak instead of typing" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/><path d="M8 22h8"/></svg></button><input id="gc-file" type="file" accept=".txt,.md,.markdown,.csv,.json,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.zip,image/png,image/jpeg,image/webp" style="display:none" aria-label="Choose a brief file"><input id="gc-in" type="text" autocomplete="off" autocapitalize="sentences" inputmode="text" enterkeyhint="send" spellcheck="true" tabindex="0" placeholder="Type or speak in English / हिंदी…" aria-label="Message"><button id="gc-send" aria-label="Send"><svg viewBox="0 0 24 24"><path d="M3 20.5 21 12 3 3.5v6.2L15 12 3 14.3z"/></svg></button></div>'
        + '<div class="gc-foot">Paste a brief, attach a file or use the mic — I will ask only what is missing.</div>'
        + '</div>';

    var style = el('style', '', CSS);
    document.head.appendChild(style);
    document.body.appendChild(root);

    var launch = $('#gc-launch'), panel = $('#gc-panel'), log = $('#gc-log'),
        chipsBox = $('#gc-chips'), input = $('#gc-in'), sendBtn = $('#gc-send'),
        fileBtn = $('#gc-file-btn'), fileInput = $('#gc-file'),
        micBtn = $('#gc-mic-btn'), voiceBar = $('#gc-voice-bar'),
        voiceStatus = $('#gc-voice-status'), voiceLangSelect = $('#gc-voice-lang');

    var lang = store('gc_lang') || 'en';
    var lastIntent = null;
    var history = [];
    var flow = { step: 'idle', name: '', email: '', project: '' };
    var leadSaved = store('gc_lead_saved') === '1';

    function t(en, hi) { return lang === 'hi' ? hi : en; }

    function addMsg(who, html, opts) {
        opts = opts || {};
        var row = el('div', 'gc-row' + (who === 'me' ? ' me' : ''));
        var b = el('div', 'gc-b', fmt(html));
        row.appendChild(b);
        log.appendChild(row);
        var tm = el('div', 'gc-t', nowTime());
        log.appendChild(tm);
        log.scrollTop = log.scrollHeight;
        if (!opts.silent) history.push({ who: who, html: html });
        store('gc_hist', JSON.stringify(history.slice(-24)));
    }

    function addTyping() {
        var row = el('div', 'gc-row');
        row.id = 'gc-typing';
        row.innerHTML = '<div class="gc-b"><div class="gc-typing"><i></i><i></i><i></i></div></div>';
        log.appendChild(row);
        log.scrollTop = log.scrollHeight;
    }

    function killTyping() {
        var t2 = $('#gc-typing');
        if (t2) t2.remove();
    }

    function setChips(ids) {
        chipsBox.innerHTML = '';
        (ids && ids.length ? ids : DEFAULT_CHIPS).forEach(function (id) {
            var label = CHIP_LABEL[id];
            if (!label) return;
            var c = el('button', 'gc-chip' + (ACTION_CHIPS[id] ? ' gc-chip-action' : ''), label[lang] || label.en);
            c.type = 'button';
            c.addEventListener('click', function () {
                handleClickChip(id);
            });
            chipsBox.appendChild(c);
        });
    }

    function handleClickChip(id) {
        // A chip always starts a fresh action. Clear a pending job picker so
        // the next typed message is not swallowed by the picker state.
        jobPicker = null;
        var label = CHIP_LABEL[id] ? (CHIP_LABEL[id][lang] || CHIP_LABEL[id].en) : id;
        if (ACTION_HANDLERS[id]) {
            addMsg('me', label);
            if (!ACTION_CHIPS[id]) pendingTask = null;
            ACTION_HANDLERS[id]();
            return;
        }
        var intent = INTENTS[id];
        if (!intent) return;
        if (task) {
            task = null;
            addMsg('bot', t('I stopped the previous task. Nothing was saved.', 'पिछला काम रोक दिया. कुछ सेव नहीं हुआ.'));
        }
        pendingTask = null;
        addMsg('me', label);
        answerIntent(intent);
    }

    function answerIntent(intent, extra) {
        if (intent.action) {
            startTask(intent.action);
            return;
        }
        lastIntent = intent.id;
        if (intent.id === 'quote') {
            task = null;
            pendingTask = null;
            flow = { step: 'name', name: '', email: '', project: '' };
        }
        addTyping();
        setTimeout(function () {
            killTyping();
            var body = lang === 'hi' ? intent.hi : intent.en;
            if (extra) body += '<br><br>' + extra;
            addMsg('bot', body);
            setChips(intent.chips);
        }, 380 + Math.min(500, intent.id.length * 12));
    }

    /* ------------------------------------------------------------ guided tasks */
    // The assistant can collect a profile, a job or a proposal step by step and
    // then call the same GahonshDB service the page forms use. No API key and no
    // server: the browser does the work, and the existing RLS rules still apply.
    var task = null;
    var pendingTask = null;
    var pendingTaskOptions = null;
    var pendingJobFile = null;
    var jobPicker = null;
    var lastProfileAudit = null;
    var lastJobAudit = null;
    var greetedUserId = null;
    // Bumped when the account changes or signs out. Async reads and writes
    // compare it before showing data, so a late response cannot leak the
    // previous user's profile or job into the cleared chat.
    var chatEpoch = 0;

    var JOB_CATEGORIES = [
        { value: 'Excel Automation', en: 'Excel & Spreadsheet Automation', hi: 'Excel और Spreadsheet Automation' },
        { value: 'Web Engineering', en: 'Full-Stack Web Development', hi: 'Full-Stack Web Development' },
        { value: 'PDF & Design', en: 'PDF Layouts & Brand Documents', hi: 'PDF Layout और Brand Documents' },
        { value: 'Python & AI', en: 'Python & AI Workflow Automation', hi: 'Python और AI Workflow Automation' },
        { value: 'Data & Analytics', en: 'Data Intelligence & Dashboards', hi: 'Data Intelligence और Dashboards' },
        { value: 'Mobile Development', en: 'Mobile Application Development', hi: 'Mobile Application Development' }
    ];
    var JOB_DURATIONS = [
        { value: 'Less than 1 month', en: 'Less than 1 month', hi: '1 महीने से कम' },
        { value: '1 to 3 months', en: '1 to 3 months', hi: '1 से 3 महीने' },
        { value: '3 to 6 months', en: '3 to 6 months', hi: '3 से 6 महीने' },
        { value: 'More than 6 months', en: 'More than 6 months', hi: '6 महीने से ज़्यादा' }
    ];
    var JOB_LEVELS = [
        { value: 'entry', en: 'Entry level', hi: 'Entry level' },
        { value: 'intermediate', en: 'Intermediate', hi: 'Intermediate' },
        { value: 'expert', en: 'Expert', hi: 'Expert' }
    ];
    var JOB_TYPES = [
        { value: 'fixed', en: 'Fixed price for the whole project', hi: 'पूरे project की fixed price' },
        { value: 'hourly', en: 'Hourly rate', hi: 'Hourly rate' }
    ];

    // A pasted brief is a different kind of message from a question. These
    // helpers read it locally: no API call, no key, and no guess at a field
    // the text does not contain. The guided task then asks only for the gaps.
    var KNOWN_SKILLS = [
        'HTML', 'CSS', 'JavaScript', 'TypeScript', 'React', 'Next.js', 'Vue', 'Angular',
        'Node.js', 'Express', 'REST API', 'JWT', 'Supabase', 'PostgreSQL', 'MySQL',
        'MongoDB', 'Python', 'PHP', 'Laravel', 'Flutter', 'React Native', 'Excel', 'VBA',
        'Figma', 'SEO', 'Accessibility', 'Git', 'GitHub', 'Cloudflare', 'Docker',
        'Firebase', 'AWS', 'Razorpay', 'Stripe', 'Tailwind CSS'
    ];

    function briefClean(value) {
        return String(value == null ? '' : value)
            .replace(/\r/g, '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/^\s*#{1,6}\s*/gm, '')
            .replace(/\*\*|__/g, '')
            .replace(/^\s*[-*•]\s+/gm, '• ')
            .replace(/[ \t]+\n/g, '\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
    }

    function briefNormalize(raw) {
        return String(raw == null ? '' : raw)
            .replace(/\r/g, '')
            // A pasted brief can put "# 2. Category" on the same line as the
            // previous value. Numbered headings are the section boundary.
            .replace(/[ \t]*#[ \t]*(\d+[.)])/g, '\n# $1')
            .replace(/[ \t]+(?=(?:Project\s+Title|Job\s+Title|Category|Pricing\s+Model|Total\s+Budget|Budget|Estimated\s+Duration|Duration|Detailed\s+Scope(?:\s*&\s*Requirements)?|Scope|Project\s+Description|Requirements|Deliverables|Skills|Required\s+Skills)\s*[:\-–])/gi, '\n');
    }

    function briefField(raw, labels, multiline) {
        var lines = briefNormalize(raw).split('\n');
        var pattern = new RegExp('^\\s*#?\\s*(?:\\d+[.)]\\s*)?(?:' + labels.join('|') + ')\\s*[:\\-–]?\\s*(.*)$', 'i');
        for (var i = 0; i < lines.length; i += 1) {
            var m = lines[i].match(pattern);
            if (!m) continue;
            var value = String(m[1] || '').trim();
            if (!multiline) return briefClean(value);
            var out = value ? [value] : [];
            for (var j = i + 1; j < lines.length; j += 1) {
                if (/^\s*#\s*\d+[.)]\s*/.test(lines[j])) break;
                if (/^\s*\d+[.)]\s*(?:Project\s+Title|Job\s+Title|Category|Pricing\s+Model|Total\s+Budget|Budget|Estimated\s+Duration|Duration)\b/i.test(lines[j])) break;
                // Only top-level fields end the scope. "Requirements" and
                // "Deliverables" are usually sub-headings inside the scope, so
                // treating them as boundaries truncated the brief.
                if (/^\s*#?\s*(?:Project\s+Title|Job\s+Title|Category|Pricing\s+Model|Total\s+Budget|Budget|Estimated\s+Duration|Duration)\s*[:\-–]/i.test(lines[j])) break;
                out.push(lines[j]);
            }
            return briefClean(out.join('\n'));
        }
        return '';
    }

    function briefCategory(value) {
        var hay = String(value || '').toLowerCase();
        if (/mobile|android|ios|flutter|react[-\s]?native/.test(hay)) return 'Mobile Development';
        if (/excel|spreadsheet|vba|macro/.test(hay)) return 'Excel Automation';
        if (/web|full[-\s]?stack|front[-\s]?end|back[-\s]?end|react|node|html|css|javascript|typescript|website|application|supabase/.test(hay)) return 'Web Engineering';
        if (/python|machine learning|\bai\b|automation/.test(hay)) return 'Python & AI';
        if (/data|analytics|dashboard|business intelligence|\bbi\b/.test(hay)) return 'Data & Analytics';
        if (/pdf|brochure|catalogue|catalog|brand|graphic|design/.test(hay)) return 'PDF & Design';
        return '';
    }

    function briefJobType(raw) {
        var pricing = briefField(raw, ['Pricing\\s+Model', 'Pricing', 'Payment\\s+Type']).toLowerCase();
        if (/hourly|per\s+hour|\/\s*hr/.test(pricing)) return 'hourly';
        if (/fixed|flat[-\s]?fee/.test(pricing)) return 'fixed';
        var hay = briefClean(raw).toLowerCase();
        if (/hourly|per\s+hour|\/\s*hr/.test(hay) && !/fixed|flat[-\s]?fee/.test(hay)) return 'hourly';
        if (/fixed|flat[-\s]?fee/.test(hay)) return 'fixed';
        return '';
    }

    function briefBudget(raw, jobType) {
        var lines = briefNormalize(raw).split('\n');
        var candidates = [];
        var budgetLabel = /^\s*#?\s*(?:\d+[.)]\s*)?(?:Total\s+Budget|Budget)\s*[:\-–]?\s*(.*)$/i;
        lines.forEach(function (line) {
            var m = line.match(budgetLabel);
            if (m && briefClean(m[1])) candidates.push(briefClean(m[1]));
        });
        function parseSource(source) {
            var range = source.match(/(?:USD\s*)?\$\s*([\d,]+(?:\.\d+)?)\s*(?:-|–|to)\s*\$?\s*([\d,]+(?:\.\d+)?)/i)
                || source.match(/([\d,]+(?:\.\d+)?)\s*(?:-|–|to)\s*([\d,]+(?:\.\d+)?)\s*(?:USD|dollars?)/i);
            if (jobType === 'hourly') {
                if (range) {
                    var lo = Number(String(range[1]).replace(/,/g, ''));
                    var hi = Number(String(range[2]).replace(/,/g, ''));
                    if (isFinite(lo) && isFinite(hi) && lo >= 5 && hi >= lo && hi <= 500) {
                        return { min: Math.round(lo), max: Math.round(hi) };
                    }
                    return null;
                }
                var hourly = source.match(/(?:USD\s*)?\$\s*([\d,]+(?:\.\d+)?)/i);
                if (!hourly) return null;
                var rate = Number(String(hourly[1]).replace(/,/g, ''));
                if (!isFinite(rate) || rate < 5 || rate > 500) return null;
                return { min: Math.round(rate), max: Math.round(rate) };
            }
            var amountMatch = source.match(/(?:USD\s*)?\$\s*([\d,]+(?:\.\d+)?)/i)
                || source.match(/(?:USD\s*)?([\d,]{2,}(?:\.\d+)?)/i);
            if (!amountMatch) return null;
            var before = source.slice(Math.max(0, amountMatch.index - 36), amountMatch.index);
            // "minimum fixed budget of USD $20" is a platform floor, not the
            // client's budget. Never turn a guideline into a fake amount.
            if (/\b(minimum|at\s+least|starting|from)\b/i.test(before)) return null;
            var amount = Number(String(amountMatch[1]).replace(/,/g, ''));
            if (!isFinite(amount) || amount < 20 || amount > 1000000) return null;
            return { fixed: Math.round(amount) };
        }
        // No budget line means no budget. Do not mine an unrelated number
        // ("500 users", "12 branches") and present it as the client's amount.
        if (!candidates.length) return null;
        for (var i = 0; i < candidates.length; i += 1) {
            var parsed = parseSource(candidates[i]);
            if (parsed) return parsed;
        }
        return null;
    }

    function briefDuration(raw) {
        var field = briefField(raw, ['Estimated\\s+Duration', 'Duration', 'Timeline']);
        var hay = (field || briefClean(raw)).toLowerCase();
        if (/less\s+than\s+(?:1|one)\s+month/.test(hay)) return 'Less than 1 month';
        if (/more\s+than\s+(?:6|six)\s+months?/.test(hay)) return 'More than 6 months';
        var range = hay.match(/(\d+)\s*(?:-|–|to)\s*(\d+)\s*months?/);
        if (range) {
            var lo = Number(range[1]);
            var hi = Number(range[2]);
            if (hi <= 1) return 'Less than 1 month';
            if (lo >= 6) return 'More than 6 months';
            if (lo >= 3) return '3 to 6 months';
            return '1 to 3 months';
        }
        var months = hay.match(/(\d+)\s*months?/);
        if (months) {
            var m = Number(months[1]);
            if (m < 1) return 'Less than 1 month';
            if (m > 6) return 'More than 6 months';
            if (m >= 3) return '3 to 6 months';
            return '1 to 3 months';
        }
        var weeks = hay.match(/(\d+)\s*weeks?/);
        if (weeks) return Number(weeks[1]) <= 4 ? 'Less than 1 month' : '1 to 3 months';
        var days = hay.match(/(\d+)\s*days?/);
        if (days) {
            var d = Number(days[1]);
            if (d <= 30) return 'Less than 1 month';
            if (d <= 90) return '1 to 3 months';
            if (d <= 180) return '3 to 6 months';
            return 'More than 6 months';
        }
        return '';
    }

    function briefExperience(raw) {
        var field = briefField(raw, ['Experience\\s+Level', 'Experience']);
        var hay = (field || briefClean(raw)).toLowerCase();
        if (/\b(expert|senior|experienced|lead)\b/.test(hay)) return 'expert';
        if (/\b(entry|junior|beginner|fresher)\b/.test(hay)) return 'entry';
        if (/\b(intermediate|mid[-\s]?level)\b/.test(hay)) return 'intermediate';
        return '';
    }

    function briefSkills(raw, fallback) {
        var explicit = briefField(raw, ['Required\\s+Skills', 'Skills', 'Preferred\\s+Technologies', 'Technologies']);
        var hay = explicit || fallback || briefClean(raw);
        var found = [];
        var seen = {};
        KNOWN_SKILLS.forEach(function (skill) {
            var escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (new RegExp('(^|[^A-Za-z0-9])' + escaped + '($|[^A-Za-z0-9])', 'i').test(hay) && !seen[skill.toLowerCase()]) {
                seen[skill.toLowerCase()] = 1;
                found.push(skill);
            }
        });
        if (!found.length && explicit) {
            explicit.split(/[,;|]/).map(function (s) { return s.trim(); }).filter(function (s) {
                return s.length >= 2 && s.length <= 40;
            }).slice(0, 20).forEach(function (s) {
                if (!seen[s.toLowerCase()]) { seen[s.toLowerCase()] = 1; found.push(s); }
            });
        }
        return found.slice(0, 20);
    }

    function briefTitle(raw) {
        var explicit = briefField(raw, ['Project\\s+Title', 'Job\\s+Title', 'Title']);
        var title = explicit;
        if (!title) {
            var first = briefNormalize(raw).split('\n').map(briefClean).filter(Boolean)[0] || '';
            title = first.replace(/^#?\s*\d+[.)]\s*/, '').replace(/^(?:project|job)\s+title\s*[:\-–]?\s*/i, '');
        }
        title = title.replace(/\s+/g, ' ').replace(/[.;:]+$/, '').trim();
        if (title.length > 120) title = title.slice(0, 117).replace(/\s+\S*$/, '') + '…';
        return title;
    }

    function parseJobBrief(raw) {
        var text = briefClean(raw);
        var title = briefTitle(raw);
        var category = briefCategory(briefField(raw, ['Category', 'Project\\s+Category']) || (title + ' ' + text));
        var description = briefField(raw, ['Detailed\\s+Scope(?:\\s*&\\s*Requirements)?', 'Scope', 'Project\\s+Description', 'Description', 'Requirements'], true);
        if (!description) description = text;
        description = description.slice(0, 2000);
        var jobType = briefJobType(raw);
        var budget = briefBudget(raw, jobType);
        if (!jobType && budget) jobType = budget.min !== undefined ? 'hourly' : 'fixed';
        var draft = {
            title: title,
            category: category,
            description: description,
            job_type: jobType,
            estimated_duration: briefDuration(raw),
            experience_level: briefExperience(raw),
            required_skills: briefSkills(raw, description + ' ' + title)
        };
        if (budget && budget.fixed !== undefined) draft.budget_min = budget.fixed;
        if (budget && budget.min !== undefined) {
            draft.hourly_rate_min = budget.min;
            draft.hourly_rate_max = budget.max;
        }
        return draft;
    }

    function looksLikeJobBrief(raw) {
        var text = String(raw || '').trim();
        if (text.length < 80) return false;
        var hay = text.toLowerCase();
        var labels = /(project\s+title|job\s+title|pricing\s+model|total\s+budget|estimated\s+duration|detailed\s+scope|project\s+description|deliverables|acceptance\s+criteria|required\s+skills)/i;
        var action = /(post|publish|hire|freelancer|proposal|looking\s+for|we\s+need|i\s+need|client|developer|designer|build|develop|create|fix|audit)/i;
        var jobWord = /(project|job|website|web\s+app|application|dashboard|marketplace|platform)/i;
        var money = /(budget|usd|\$|hourly|fixed[-\s]?price|duration|deadline|timeline|skills?)/i;
        var labelHits = (hay.match(new RegExp(labels.source, 'gi')) || []).length;
        var actionHits = (hay.match(new RegExp(action.source, 'gi')) || []).length;
        if (labels.test(hay) && jobWord.test(hay) && (action.test(hay) || money.test(hay))) return true;
        if (text.length >= 220 && jobWord.test(hay) && action.test(hay) && money.test(hay) && (actionHits >= 2 || labelHits >= 2)) return true;
        return false;
    }

    function hasTaskValue(value) {
        if (value === undefined || value === null) return false;
        if (Array.isArray(value)) return value.length > 0;
        if (typeof value === 'object') return true;
        return String(value).trim() !== '';
    }

    function taskValueIsValid(step, value) {
        if (!hasTaskValue(value)) return false;
        if (step.key === 'budget' && typeof value === 'object') return true;
        try {
            var result = step.parse(value);
            return !!(result && !result.error);
        } catch (e) { return false; }
    }

    function missingJobFields(draft) {
        return jobSteps(draft).filter(function (step) {
            return !step.optional && !taskValueIsValid(step, step.default);
        });
    }

    function smartBriefLines(draft) {
        return jobSteps(draft).filter(function (step) {
            return taskValueIsValid(step, step.default);
        }).map(function (step) {
            if (step.key === 'description') {
                return '<b>' + escapeHtml(t(step.label_en, step.label_hi)) + ':</b> ' +
                    escapeHtml(String(step.default || '').length + ' ' + t('characters read', 'अक्षर पढ़े'));
            }
            return '<b>' + escapeHtml(t(step.label_en, step.label_hi)) + ':</b> ' + escapeHtml(displayTaskValue(step.default));
        });
    }

    var BLOCKED_BRIEF_EXT = /^(exe|bat|cmd|com|scr|msi|jar|ps1|vbs|dll|sh|php|js|mjs|svg|html?)$/i;

    function briefFileExt(file) {
        var name = String((file && file.name) || '');
        var dot = name.lastIndexOf('.');
        return dot > -1 ? name.slice(dot + 1).toLowerCase() : '';
    }

    function briefFileIsText(file) {
        var ext = briefFileExt(file);
        return /^(txt|md|markdown|csv|json|log|tsv)$/.test(ext) || /^text\//i.test(String((file && file.type) || ''));
    }

    function readBriefFile(file) {
        if (file && typeof file.text === 'function') return file.text();
        return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result || '')); };
            reader.onerror = function () { reject(new Error('The file could not be read.')); };
            reader.readAsText(file);
        });
    }

    async function startSmartJobBrief(raw, file) {
        var draft = parseJobBrief(raw);
        if (!draft.title && !draft.description) return false;
        if (file) pendingJobFile = file;
        var lines = smartBriefLines(draft);
        var missing = missingJobFields(draft).map(function (step) {
            return t(step.label_en, step.label_hi);
        });
        var fileLine = file
            ? '<br>File: <b>' + escapeHtml(file.name) + '</b> (' + escapeHtml(t('attached after posting', 'posting के बाद attach होगी')) + ').'
            : '';
        addMsg('bot', t(
            'This reads like a job brief, not a service question. I extracted:' +
            (lines.length ? '<br>' + lines.join('<br>') : '') +
            (missing.length
                ? '<br><br>Only these are missing: <b>' + escapeHtml(missing.join(', ')) + '</b>. I will ask just those.'
                : '<br><br>Every required field is filled. I will show a review before posting.') +
            fileLine,
            'यह job brief लग रहा है, service का सवाल नहीं. मैंने यह निकाला:' +
            (lines.length ? '<br>' + lines.join('<br>') : '') +
            (missing.length
                ? '<br><br>सिर्फ ये बाकी हैं: <b>' + escapeHtml(missing.join(', ')) + '</b>. मैं सिर्फ यही पूछूँगा.'
                : '<br><br>सारी ज़रूरी जानकारी मिल गई. Post से पहले review दिखाऊँगा.') +
            fileLine
        ));
        await startTask('job', { seed: draft, smart: true });
        return true;
    }

    var briefScannerPromise = null;

    function ensureBriefScanner() {
        if (window.GahonshFileTransfer && typeof window.GahonshFileTransfer.scanFile === 'function') {
            return Promise.resolve();
        }
        if (briefScannerPromise) return briefScannerPromise;
        briefScannerPromise = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = 'assets/js/file-transfer.js?v=22';
            script.async = true;
            script.onload = function () { resolve(); };
            script.onerror = function () {
                briefScannerPromise = null;
                reject(new Error('The file safety scanner could not load.'));
            };
            document.head.appendChild(script);
        });
        return briefScannerPromise;
    }

    async function scanBriefFile(file) {
        try {
            await ensureBriefScanner();
            if (!window.GahonshFileTransfer || typeof window.GahonshFileTransfer.scanFile !== 'function') {
                return { status: 'error', detail: 'The file safety scanner is unavailable.' };
            }
            return await window.GahonshFileTransfer.scanFile(file, file.name);
        } catch (err) {
            return { status: 'error', detail: err.message || 'The file safety scanner could not run.' };
        }
    }

    async function handleBriefFile(file) {
        if (!file) return;
        var ext = briefFileExt(file);
        if (file.size > 25 * 1024 * 1024) {
            addMsg('bot', t('That file is larger than 25 MB. Please choose a smaller file.',
                'वो file 25 MB से बड़ी है. छोटी file चुनिए.'));
            return;
        }
        if (BLOCKED_BRIEF_EXT.test(ext)) {
            addMsg('bot', t('I do not accept executable or script files. Use a PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, MD, CSV or an image.',
                'मैं executable या script file नहीं लेता. PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, MD, CSV या image दीजिए.'));
            return;
        }
        var scan = await scanBriefFile(file);
        if (!scan || scan.status !== 'clean') {
            addMsg('bot', t('That file was blocked by the safety scan: ' + escapeHtml((scan && scan.detail) || 'unknown reason'),
                'वो file safety scan में block हो गई: ' + escapeHtml((scan && scan.detail) || 'unknown reason')));
            return;
        }
        if (briefFileIsText(file)) {
            var text;
            try {
                text = await readBriefFile(file);
            } catch (err) {
                addMsg('bot', t('I could not read that file: ' + escapeHtml(err.message || 'unknown error'),
                    'वो file पढ़ नहीं सका: ' + escapeHtml(err.message || 'unknown error')));
                return;
            }
            if (looksLikeJobBrief(text)) {
                await startSmartJobBrief(text, file);
                return;
            }
            addMsg('bot', t('The file was read, but it does not look like a job brief. Paste the brief here, or tap *Post a job* and answer the questions; I can attach the file after posting.',
                'File पढ़ ली, पर वो job brief जैसी नहीं लगी. Brief यहाँ paste कीजिए, या *Job post* दबाकर सवालों के जवाब दीजिए; posting के बाद file attach कर दूँगा.'));
            return;
        }
        pendingJobFile = file;
        addMsg('bot', t('File attached: <b>' + escapeHtml(file.name) + '</b>. I cannot read PDF/DOCX text automatically, so paste the brief or answer my questions; I will attach this file after posting.',
            'File attach हो गई: <b>' + escapeHtml(file.name) + '</b>. PDF/DOCX का text मैं खुद नहीं पढ़ सकता, इसलिए brief paste कीजिए या सवालों के जवाब दीजिए; posting के बाद यह file attach हो जाएगी.'));
        await startTask('job', { file: file });
    }

    function choiceList(options) {
        return options.map(function (o, i) {
            return (i + 1) + '. ' + (lang === 'hi' ? (o.hi || o.en) : o.en);
        }).join('<br>');
    }

    function parseChoice(text, options) {
        var raw = String(text).trim();
        var num = parseInt(raw, 10);
        if (/^\d+$/.test(raw) && num >= 1 && num <= options.length) {
            return { value: options[num - 1].value };
        }
        var lower = raw.toLowerCase();
        var match = options.filter(function (o) {
            return String(o.value).toLowerCase() === lower ||
                String(o.en || '').toLowerCase() === lower;
        })[0];
        if (match) return { value: match.value };
        match = options.filter(function (o) {
            var hay = (String(o.value) + ' ' + String(o.en || '')).toLowerCase();
            return lower.length > 2 && hay.indexOf(lower) > -1;
        })[0];
        if (match) return { value: match.value };
        return { error: true };
    }

    function parseNumber(text) {
        var n = Number(String(text).replace(/[^0-9.]/g, ''));
        return isFinite(n) ? n : NaN;
    }

    function parseSkillList(text) {
        var seen = {};
        return String(text).split(',').map(function (s) {
            return s.trim();
        }).filter(function (s) {
            if (!s || seen[s.toLowerCase()]) return false;
            seen[s.toLowerCase()] = 1;
            return true;
        }).slice(0, 20).map(function (s) {
            return s.slice(0, 40);
        });
    }

    function displayTaskValue(value) {
        if (value === undefined || value === null || value === '') return '—';
        if (Array.isArray(value)) return value.join(', ') || '—';
        if (typeof value === 'object') {
            if (value.title) return value.title;
            if (value.fixed !== undefined) return '$' + value.fixed;
            if (value.min !== undefined) return '$' + value.min + '/hr – $' + value.max + '/hr';
        }
        return String(value);
    }

    /* ----------------------------------------------------------- audit engine */
    // A profile/job check is a deterministic rubric, not a guess: each item has
    // a weight, a status (ok / warn / missing) and a fixable flag. The same
    // checks drive the summary and the guided "fill the gaps" flow.
    function auditItem(key, labelEn, labelHi, weight, status, detailEn, detailHi, fixable) {
        return {
            key: key,
            label_en: labelEn,
            label_hi: labelHi,
            weight: weight,
            status: status,
            detail_en: detailEn,
            detail_hi: detailHi,
            fixable: fixable !== false
        };
    }

    // A title is generic when every meaningful word is a role label or a
    // seniority modifier. "Freelance Specialist" is generic; "Senior Excel
    // Automation Specialist" and "React Developer" are specific.
    var GENERIC_TITLE_MODIFIERS = /^(senior|junior|lead|principal|chief|head|freelance|independent|फ्रीलांस|स्वतंत्र|वरिष्ठ|जूनियर|प्रमुख|लीड)$/i;
    var GENERIC_TITLE_ROLES = /^(freelancer|professional|expert|specialist|consultant|developer|designer|engineer|worker|client|architect|analyst|writer|marketer|strategist|फ्रीलांसर|पेशेवर|विशेषज्ञ|सलाहकार|डेवलपर|डिज़ाइनर|इंजीनियर|कर्मचारी|ग्राहक|आर्किटेक्ट|विश्लेषक|लेखक|मार्केटर|रणनीतिकार)$/i;

    function isGenericProfileTitle(title) {
        var tokens = String(title || '').toLowerCase().split(/[\s,./-]+/).filter(Boolean);
        var meaningful = tokens.filter(function (token) {
            return !GENERIC_TITLE_MODIFIERS.test(token);
        });
        return meaningful.length === 0 || meaningful.every(function (token) {
            return GENERIC_TITLE_ROLES.test(token);
        });
    }

    var JOB_TITLE_FILLER = /^(need|needs|needed|help|work|project|job|task|urgent|simple|cheap|quick|easy|someone|person|required|wanted|looking|for|a|an|the|please|my|our|build|create|design|make|fix|do|done|small|big|new|काम|मदद|प्रोजेक्ट|परियोजना|जरूरत|ज़रूरत|चाहिए|तुरंत|सरल|सस्ता|जल्दी|आसान|कोई|व्यक्ति|आवश्यक|ढूंढ|रहा|हूँ|हूं|के|लिए|एक|मेरा|हमारा|बनाओ|बनाएं|डिजाइन|करो|करें|ठीक|छोटा|बड़ा|नया)$/i;
    var JOB_TITLE_ROLES = /^(developer|designer|expert|freelancer|engineer|consultant|specialist|programmer|writer|marketer|assistant|manager|analyst|architect|डेवलपर|डिज़ाइनर|विशेषज्ञ|फ्रीलांसर|इंजीनियर|सलाहकार|प्रोग्रामर|लेखक|मार्केटर|सहायक|मैनेजर|विश्लेषक|आर्किटेक्ट)$/i;

    function isGenericJobTitle(title) {
        var tokens = String(title || '').toLowerCase().split(/[\s,./-]+/).filter(Boolean);
        var meaningful = tokens.filter(function (token) {
            return !JOB_TITLE_FILLER.test(token);
        });
        return meaningful.length === 0 || meaningful.every(function (token) {
            return JOB_TITLE_ROLES.test(token);
        });
    }

    function auditScore(items) {
        var total = items.reduce(function (sum, item) { return sum + item.weight; }, 0) || 1;
        var earned = items.reduce(function (sum, item) {
            if (item.status === 'ok') return sum + item.weight;
            if (item.status === 'warn') return sum + item.weight * 0.5;
            return sum;
        }, 0);
        return Math.round((earned / total) * 100);
    }

    function auditProfile(profile) {
        profile = profile || {};
        var role = profile.role === 'client' ? 'client' : 'freelancer';
        var items = [];

        var name = String(profile.full_name || '').trim();
        items.push(auditItem('full_name', 'Full name', 'पूरा नाम', role === 'client' ? 20 : 10,
            name.length >= 2 ? 'ok' : 'missing',
            name.length >= 2 ? 'Your name is visible on your profile.' : 'Add your full name so clients know who they are talking to.',
            name.length >= 2 ? 'आपका नाम profile पर दिख रहा है.' : 'अपना पूरा नाम जोड़िए ताकि client जान सके किससे बात हो रही है.'));

        var title = String(profile.title || '').trim();
        var genericTitle = isGenericProfileTitle(title);
        if (!title) {
            items.push(auditItem('title', 'Professional title', 'Professional title', role === 'client' ? 25 : 20, 'missing',
                'Add a specific title, e.g. "Excel Automation Expert" or "Full-Stack Developer".',
                'खास title जोड़िए, जैसे "Excel Automation Expert" या "Full-Stack Developer".'));
        } else if (title.length < 8 || genericTitle) {
            items.push(auditItem('title', 'Professional title', 'Professional title', role === 'client' ? 25 : 20, 'warn',
                '“' + title + '” is too broad. Name the role and speciality, e.g. "Senior React Developer".',
                '“' + title + '” बहुत सामान्य है. Role और speciality लिखिए, जैसे "Senior React Developer".'));
        } else {
            items.push(auditItem('title', 'Professional title', 'Professional title', role === 'client' ? 25 : 20, 'ok',
                'Your title is specific enough.', 'आपका title ठीक है.'));
        }

        var location = String(profile.location || '').trim();
        items.push(auditItem('location', 'Location', 'Location', role === 'client' ? 15 : 10,
            location ? 'ok' : 'missing',
            location ? 'Location is set.' : 'Add your city or "Remote" so clients can see your time zone.',
            location ? 'Location सेट है.' : 'अपना शहर या "Remote" जोड़िए ताकि client time zone देख सके.'));

        if (role === 'freelancer') {
            var skills = Array.isArray(profile.skills) ? profile.skills.filter(Boolean) : [];
            if (!skills.length) {
                items.push(auditItem('skills', 'Skills', 'Skills', 20, 'missing',
                    'Add 3-5 tools you actually use, e.g. Excel VBA, Python, React.',
                    '3-5 tools जोड़िए जो आप सच में इस्तेमाल करते हैं, जैसे Excel VBA, Python, React.'));
            } else if (skills.length < 3) {
                items.push(auditItem('skills', 'Skills', 'Skills', 20, 'warn',
                    'You have ' + skills.length + ' skill(s). Add 2-3 more so clients can find you.',
                    'आपके पास ' + skills.length + ' skill हैं. 2-3 और जोड़िए ताकि client आपको ढूँढ सके.'));
            } else {
                items.push(auditItem('skills', 'Skills', 'Skills', 20, 'ok',
                    skills.length + ' skills listed.', skills.length + ' skills listed.'));
            }

            var rate = Number(profile.hourly_rate) || 0;
            items.push(auditItem('hourly_rate', 'Hourly rate (USD)', 'Hourly rate (USD)', 15,
                rate > 0 ? 'ok' : 'missing',
                rate > 0 ? 'Your rate is $' + rate + '/hr.' : 'Set an hourly rate so clients can compare budgets.',
                rate > 0 ? 'आपकी rate $' + rate + '/hr है.' : 'Hourly rate सेट कीजिए ताकि client budget compare कर सके.'));

            var bio = String(profile.bio || '').trim();
            if (!bio) {
                items.push(auditItem('bio', 'Bio', 'Bio', 15, 'missing',
                    'Write 3-4 lines: years of experience, 2 delivered outcomes and the tools you use.',
                    '3-4 लाइन लिखिए: अनुभव, 2 delivered outcomes और tools.'));
            } else if (bio.length < 80) {
                items.push(auditItem('bio', 'Bio', 'Bio', 15, 'warn',
                    'Your bio is ' + bio.length + ' characters. Add a delivered outcome with a number.',
                    'आपका bio ' + bio.length + ' अक्षर है. किसी delivered outcome को number के साथ जोड़िए.'));
            } else {
                items.push(auditItem('bio', 'Bio', 'Bio', 15, 'ok',
                    'Your bio has enough detail.', 'आपका bio ठीक है.'));
            }

            var resumeKnown = profile.has_resume !== undefined;
            if (resumeKnown) {
                var hasResume = profile.has_resume === true;
                items.push(auditItem('resume', 'Resume / CV', 'Resume / CV', 10,
                    hasResume ? 'ok' : 'missing',
                    hasResume ? 'A PDF resume is on your profile.' : 'Upload a PDF resume so clients can review your CV.',
                    hasResume ? 'आपकी profile पर PDF resume है.' : 'PDF resume अपलोड कीजिए ताकि client आपका CV देख सके.',
                    false));
            }
        } else {
            var about = String(profile.bio || '').trim();
            if (!about) {
                items.push(auditItem('bio', 'Company / about', 'Company / about', 40, 'missing',
                    'Write 3-4 lines about your business, the team and the kind of projects you hire for.',
                    'अपने business, team और किस तरह के projects पर hire करते हैं, 3-4 लाइन में लिखिए.'));
            } else if (about.length < 80) {
                items.push(auditItem('bio', 'Company / about', 'Company / about', 40, 'warn',
                    'Your about section is ' + about.length + ' characters. Add what your company does and the results you need.',
                    'आपका about ' + about.length + ' अक्षर है. Company क्या करती है और क्या result चाहिए, जोड़िए.'));
            } else {
                items.push(auditItem('bio', 'Company / about', 'Company / about', 40, 'ok',
                    'Your about section has enough detail.', 'आपका about ठीक है.'));
            }
        }

        var tips = role === 'freelancer' ? [
            t('Lead with outcomes, not duties: "cut reporting time by 60%".', 'Duties नहीं, outcomes लीड कीजिए: "reporting time 60% कम किया".'),
            t('Use 5-8 skills you can demo in a call.', '5-8 ऐसी skills लिखिए जो call में दिखा सकें.'),
            t('Add a PDF resume and keep it to 1-2 pages.', 'PDF resume जोड़िए और 1-2 page रखिए.'),
            t('Set a realistic hourly rate; you can adjust it later.', 'वास्तविक hourly rate रखिए; बाद में बदल सकते हैं.')
        ] : [
            t('Say what your company does and the kind of projects you hire for.', 'बताइए आपकी company क्या करती है और किस तरह के projects पर hire करती है.'),
            t('Add the results you need, not just the tasks.', 'सिर्फ tasks नहीं, जो result चाहिए वो भी लिखिए.'),
            t('Mention your time zone and how you like to communicate.', 'अपना time zone और communication style लिखिए.')
        ];
        var gaps = items.filter(function (item) { return item.status !== 'ok'; });
        return { kind: 'profile', role: role, items: items, score: auditScore(items), gaps: gaps.length, tips: tips };
    }

    function auditJob(job) {
        job = job || {};
        var items = [];

        var title = String(job.title || '').trim();
        var genericTitle = isGenericJobTitle(title);
        if (!title) {
            items.push(auditItem('title', 'Project title', 'Project title', 15, 'missing',
                'Add a specific title with the outcome, e.g. "Automated Excel Sales Dashboard with Monthly KPIs".',
                'Outcome के साथ खास title लिखिए, जैसे "Automated Excel Sales Dashboard with Monthly KPIs".'));
        } else if (title.length < 15 || genericTitle) {
            items.push(auditItem('title', 'Project title', 'Project title', 15, 'warn',
                '“' + title + '” is short or generic. Name the outcome, e.g. "Automated Excel Sales Dashboard".',
                '“' + title + '” छोटा या सामान्य है. Outcome लिखिए, जैसे "Automated Excel Sales Dashboard".'));
        } else {
            items.push(auditItem('title', 'Project title', 'Project title', 15, 'ok',
                'Your title is specific.', 'आपका title ठीक है.'));
        }

        items.push(auditItem('category', 'Category', 'Category', 5,
            job.category ? 'ok' : 'missing',
            job.category ? 'Category: ' + job.category : 'Choose a category so the right workers see it.',
            job.category ? 'Category: ' + job.category : 'Category चुनिए ताकि सही worker को दिखे.'));

        var desc = String(job.description || '').trim();
        var lower = desc.toLowerCase();
        var keywords = ['deliver', 'build', 'create', 'design', 'automate', 'report', 'dashboard', 'page', 'app',
            'api', 'data', 'excel', 'pdf', 'website', 'tool', 'format', 'example', 'success', 'timeline',
            'deadline', 'require', 'accept'];
        var hits = keywords.filter(function (k) { return lower.indexOf(k) > -1; }).length;
        // The keyword list is English. A long Hindi description should not be
        // marked weak just because it has no English keywords.
        var englishWords = (desc.match(/[A-Za-z]{3,}/g) || []).length;
        if (desc.length < 30) {
            items.push(auditItem('description', 'Scope', 'Scope', 30, 'missing',
                'Describe the work: deliverables, tools, timeline and what success looks like. Aim for 120+ characters.',
                'काम बताइए: deliverables, tools, timeline और success क्या होगा. 120+ अक्षर लिखिए.'));
        } else if (desc.length < 120 || (englishWords >= 3 && hits < 2)) {
            items.push(auditItem('description', 'Scope', 'Scope', 30, 'warn',
                'Your scope is ' + desc.length + ' characters. Add the exact deliverables, tools and what success looks like.',
                'आपका scope ' + desc.length + ' अक्षर है. साफ deliverables, tools और success जोड़िए.'));
        } else {
            items.push(auditItem('description', 'Scope', 'Scope', 30, 'ok',
                'Your scope explains the deliverables and context.', 'आपका scope deliverables और context समझाता है.'));
        }

        var jobType = job.job_type === 'hourly' ? 'hourly' : 'fixed';
        var fixed = Number(job.budget_min) || 0;
        var hmin = Number(job.hourly_rate_min) || 0;
        var hmax = Number(job.hourly_rate_max) || 0;
        if (jobType === 'hourly') {
            if (!hmin || !hmax || hmax < hmin) {
                items.push(auditItem('budget', 'Hourly range', 'Hourly range', 15, 'missing',
                    'Add an hourly range, e.g. 25-60 USD.', 'Hourly range जोड़िए, जैसे 25-60 USD.'));
            } else if (hmax < 10) {
                items.push(auditItem('budget', 'Hourly range', 'Hourly range', 15, 'warn',
                    'Your hourly range is $' + hmin + '-$' + hmax + '. Very low rates can attract fewer serious bids.',
                    'आपकी hourly range $' + hmin + '-$' + hmax + ' है. बहुत कम rate पर कम serious bids आ सकते हैं.'));
            } else {
                items.push(auditItem('budget', 'Hourly range', 'Hourly range', 15, 'ok',
                    'Hourly range: $' + hmin + '-$' + hmax + '.', 'Hourly range: $' + hmin + '-$' + hmax + '.'));
            }
        } else if (fixed < 20) {
            items.push(auditItem('budget', 'Fixed budget', 'Fixed budget', 15, 'missing',
                'Add a fixed budget of at least $20.', 'कम से कम $20 का fixed budget जोड़िए.'));
        } else if (fixed < 50) {
            items.push(auditItem('budget', 'Fixed budget', 'Fixed budget', 15, 'warn',
                'Your fixed budget is $' + fixed + '. Very low budgets can attract fewer serious bids; check that it matches the scope.',
                'आपका fixed budget $' + fixed + ' है. बहुत कम budget पर कम serious bids आ सकते हैं; scope से मिलाइए.'));
        } else {
            items.push(auditItem('budget', 'Fixed budget', 'Fixed budget', 15, 'ok',
                'Fixed budget: $' + fixed + '.', 'Fixed budget: $' + fixed + '.'));
        }

        items.push(auditItem('duration', 'Duration', 'Duration', 10,
            job.estimated_duration ? 'ok' : 'missing',
            job.estimated_duration ? 'Duration: ' + job.estimated_duration : 'Add an estimated duration.',
            job.estimated_duration ? 'Duration: ' + job.estimated_duration : 'अनुमानित duration जोड़िए.'));

        items.push(auditItem('experience', 'Experience level', 'Experience level', 10,
            job.experience_level ? 'ok' : 'missing',
            job.experience_level ? 'Level: ' + job.experience_level : 'Choose the experience level you need.',
            job.experience_level ? 'Level: ' + job.experience_level : 'ज़रूरी experience level चुनिए.'));

        var skills = Array.isArray(job.required_skills) ? job.required_skills.filter(Boolean) : [];
        if (!skills.length) {
            items.push(auditItem('skills', 'Required skills', 'Required skills', 15, 'missing',
                'Add 3-5 required skills so the right workers find it.',
                '3-5 required skills जोड़िए ताकि सही worker को दिखे.'));
        } else if (skills.length < 3) {
            items.push(auditItem('skills', 'Required skills', 'Required skills', 15, 'warn',
                'You listed ' + skills.length + ' skill(s). Add 1-2 more.',
                'आपने ' + skills.length + ' skill लिखी हैं. 1-2 और जोड़िए.'));
        } else {
            items.push(auditItem('skills', 'Required skills', 'Required skills', 15, 'ok',
                skills.length + ' skills listed.', skills.length + ' skills listed.'));
        }

        var tips = [
            t('Start with one line about your business and the outcome you need.', 'पहली लाइन में business और ज़रूरी outcome लिखिए.'),
            t('List exact deliverables and file formats.', 'साफ deliverables और file formats लिखिए.'),
            t('Name the tools and add one example if you have it.', 'Tools के नाम लिखिए और एक example दीजिए.'),
            t('Say what success looks like, and mention the timeline and budget range.', 'Success क्या होगा बताइए, timeline और budget range लिखिए.')
        ];
        var gaps = items.filter(function (item) { return item.status !== 'ok'; });
        return { kind: 'job', items: items, score: auditScore(items), gaps: gaps.length, tips: tips };
    }

    function renderAudit(audit) {
        var heading = audit.kind === 'profile'
            ? t('Profile check', 'प्रोफाइल चेक')
            : t('Job post check', 'जॉब पोस्ट चेक');
        var rows = audit.items.map(function (item) {
            var icon = item.status === 'ok' ? '✅' : item.status === 'warn' ? '⚠️' : '❌';
            return '<div class="gc-audit-item gc-audit-' + item.status + '"><span class="gc-audit-icon" aria-hidden="true">' + icon + '</span><div><b>' +
                escapeHtml(t(item.label_en, item.label_hi)) + '</b><br>' +
                escapeHtml(t(item.detail_en, item.detail_hi)) + '</div></div>';
        }).join('');
        var tips = audit.tips && audit.tips.length
            ? '<div class="gc-audit-tips"><b>' + t('To make it stronger', 'और मजबूत बनाने के लिए') + '</b><br>• ' +
                audit.tips.map(function (tip) { return escapeHtml(tip); }).join('<br>• ') + '</div>'
            : '';
        var score = Math.max(0, Math.min(100, Math.round(audit.score)));
        return '<div class="gc-audit"><div class="gc-audit-head"><b>' + escapeHtml(heading) + '</b><span>' + score + '/100</span></div>' +
            '<div class="gc-audit-bar" role="progressbar" aria-label="' + escapeHtml(t('Score', 'स्कोर')) +
            '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + score + '"><i style="width:' + score + '%"></i></div>' +
            rows + tips + '</div>';
    }

    function showProfileAudit(profile) {
        var audit = auditProfile(profile);
        lastProfileAudit = { profile: profile, audit: audit };
        addMsg('bot', renderAudit(audit));
        var fixableGaps = audit.items.some(function (item) {
            return item.status !== 'ok' && item.fixable;
        });
        var resumeGap = audit.items.some(function (item) {
            return item.key === 'resume' && item.status !== 'ok';
        });
        if (fixableGaps) {
            setChips(audit.role === 'client'
                ? ['fixProfile', 'dashboard', 'human']
                : ['fixProfile', 'uploadResume', 'dashboard', 'human']);
        } else if (resumeGap) {
            setChips(['uploadResume', 'dashboard', 'human']);
        } else if (audit.role === 'client') {
            setChips(['jobAudit', 'postJobBot', 'dashboard', 'human']);
        } else {
            setChips(['findWork', 'dashboard', 'human']);
        }
        return audit;
    }

    function showJobAudit(job) {
        var audit = auditJob(job);
        lastJobAudit = { job: job, audit: audit };
        addMsg('bot', renderAudit(audit));
        if (audit.gaps) {
            setChips(['fixJob', 'postJobBot', 'dashboard', 'human']);
        } else {
            setChips(['postJobBot', 'hireTalent', 'dashboard', 'human']);
        }
        return audit;
    }

    function extractJobId(text) {
        var raw = String(text || '').trim();
        var match = raw.match(/[?&]id=([^&\s#]+)/i);
        if (match) {
            try {
                raw = decodeURIComponent(match[1]);
            } catch (e) {
                return null;
            }
        }
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
            return raw.toLowerCase();
        }
        if (/^(demo-)?job[_-][A-Za-z0-9-]+$/i.test(raw)) return raw.toLowerCase();
        return null;
    }

    async function fetchMyProfile(user) {
        var profile = (user && user.profile) || {};
        try {
            if (window.GahonshDB && window.GahonshDB.Profiles && window.GahonshDB.Profiles.getMyProfile) {
                profile = (await window.GahonshDB.Profiles.getMyProfile()) || profile;
            }
        } catch (e) { /* fall back to the auth profile */ }
        return profile;
    }

    async function startProfileAudit() {
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        if (!user) {
            killTyping();
            pendingTask = 'profileAudit';
            promptSignIn();
            return;
        }
        var profile = await fetchMyProfile(user);
        if (epoch !== chatEpoch) { killTyping(); return; }
        killTyping();
        addMsg('bot', t('I read your saved profile. Here is the check:', 'मैंने आपकी सेव की हुई profile पढ़ी. यह check है:'));
        showProfileAudit(profile);
    }

    async function startJobAudit() {
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        if (!user) {
            killTyping();
            pendingTask = 'jobAudit';
            promptSignIn();
            return;
        }
        var role = (user.profile && user.profile.role) || '';
        if (role !== 'client' && role !== 'admin') {
            killTyping();
            addMsg('bot', t('Job post checks are for client accounts. Sign in with a client account to check a job post.',
                'Job post check client account के लिए है. Job post check करने के लिए client account से sign in कीजिए.'));
            setChips(['profileAudit', 'dashboard', 'human']);
            return;
        }
        if (!window.GahonshDB || !window.GahonshDB.Jobs || !window.GahonshDB.Jobs.getMyJobs) {
            killTyping();
            addMsg('bot', t('The job service is not available right now. Open your portal and try again.',
                'Job service अभी उपलब्ध नहीं है. Portal खोलकर फिर कोशिश कीजिए.'));
            setChips(['dashboard', 'human']);
            return;
        }
        var jobs = [];
        var loadError = null;
        try {
            jobs = (await window.GahonshDB.Jobs.getMyJobs()) || [];
        } catch (e) {
            loadError = e;
            jobs = [];
        }
        if (epoch !== chatEpoch) { killTyping(); return; }
        jobs = Array.isArray(jobs) ? jobs.filter(function (job) { return job && job.id; }) : [];
        killTyping();
        if (loadError) {
            addMsg('bot', t('I could not load your job posts: ' + escapeHtml(loadError.message || 'unknown error') +
                '<br><br>Please try again, or open your portal.',
                'आपकी job posts load नहीं हो सकीं: ' + escapeHtml(loadError.message || 'unknown error') +
                '<br><br>फिर कोशिश कीजिए, या portal खोलिए.'));
            setChips(['dashboard', 'human']);
            return;
        }
        if (!jobs.length) {
            addMsg('bot', t('You have not posted a job yet. I can post one with you now, then check it.',
                'आपने अभी कोई job post नहीं की है. मैं अभी आपके साथ post कर सकता हूँ, फिर check करूँगा.'));
            setChips(['postJobBot', 'human']);
            return;
        }
        if (jobs.length === 1) {
            showJobAudit(jobs[0]);
            return;
        }
        jobPicker = jobs;
        var list = jobPicker.slice(0, 8).map(function (job, index) {
            return (index + 1) + '. ' + escapeHtml(job.title) + ' — ' + escapeHtml(job.status || 'open');
        }).join('<br>');
        var more = jobPicker.length > 8
            ? '<br><br>' + t('Showing the first 8. Paste a job link to check any other job.',
                'पहली 8 दिख रही हैं. कोई भी दूसरी job check करने के लिए job link paste कीजिए.')
            : '';
        addMsg('bot', t('Which job should I check?<br><br>' + list + more + '<br><br>Type a number, a title, or paste a job link.',
            'कौन सी job check करूँ?<br><br>' + list + more + '<br><br>Number, title या job link लिखिए.'));
        setChips(['cancelTask', 'human']);
    }

    function handleJobPicker(text) {
        var clean = String(text || '').trim();
        if (/^(cancel|stop|रद्द|band)\b/i.test(clean)) {
            jobPicker = null;
            addMsg('bot', t('Cancelled.', 'रद्द कर दिया.'));
            setChips();
            return;
        }
        var chosen = null;
        var num = parseInt(clean, 10);
        if (/^\d+[.)]?$/.test(clean) && num >= 1 && num <= jobPicker.length) {
            chosen = jobPicker[num - 1];
        } else {
            var id = extractJobId(clean);
            if (id) {
                chosen = jobPicker.filter(function (job) {
                    return String(job.id).toLowerCase() === id.toLowerCase();
                })[0] || null;
            }
            if (!chosen && clean.length >= 3) {
                chosen = jobPicker.filter(function (job) {
                    return String(job.title || '').toLowerCase().indexOf(clean.toLowerCase()) > -1;
                })[0] || null;
            }
        }
        if (!chosen) {
            addMsg('bot', t('Please type a number from the list, a title, or one of your job links.',
                'सूची में से number, title या अपनी job का link लिखिए.'));
            return;
        }
        jobPicker = null;
        showJobAudit(chosen);
    }

    async function startProfileFix() {
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        if (!user) {
            killTyping();
            pendingTask = 'profileFix';
            promptSignIn();
            return;
        }
        var profile = await fetchMyProfile(user);
        if (epoch !== chatEpoch) { killTyping(); return; }
        killTyping();
        var audit = auditProfile(profile);
        var keys = audit.items.filter(function (item) {
            return item.status !== 'ok' && item.fixable;
        }).map(function (item) { return item.key; });
        if (!keys.length) {
            if (audit.items.some(function (item) { return item.key === 'resume' && item.status !== 'ok'; })) {
                addMsg('bot', t('Everything else is filled in. The only gap is the resume PDF. Tap *Upload resume* to add it.',
                    'बाकी सब भरा हुआ है. सिर्फ resume PDF की कमी है. *Upload resume* दबाइए.'));
                setChips(['uploadResume', 'dashboard', 'human']);
            } else {
                addMsg('bot', t('Your profile is complete. Nothing to fix right now.',
                    'आपकी profile पूरी है. अभी कुछ ठीक करने को नहीं है.'));
                setChips(['findWork', 'dashboard', 'human']);
            }
            return;
        }
        var steps = profileSteps(profile).filter(function (step) { return keys.indexOf(step.key) > -1; });
        // In a fix flow every gap may be left for later: skipping writes the
        // value that is already there, so nothing is cleared and nothing is
        // invented. That also keeps all three step buttons available.
        steps.forEach(function (step) { step.optional = true; });
        task = { type: 'profile', mode: 'fix', index: 0, steps: steps, data: {} };
        steps.forEach(function (step) {
            if (step.default !== undefined) task.data[step.key] = step.default;
        });
        addMsg('bot', t('I will ask only the gaps. Tap Continue to keep a value, Skip to leave a gap for later, or Cancel to stop.',
            'मैं सिर्फ कमियाँ पूछूँगा. Continue दबाकर value रखिए, Skip से कमी बाद के लिए छोड़िए, या Cancel से रोकिए.'));
        askTaskStep();
    }

    async function startJobFix() {
        if (!lastJobAudit || !lastJobAudit.job) {
            await startJobAudit();
            return;
        }
        var job = lastJobAudit.job;
        var audit = auditJob(job);
        var keys = audit.items.filter(function (item) { return item.status !== 'ok'; })
            .map(function (item) { return item.key; });
        if (!keys.length) {
            addMsg('bot', t('This job post already looks complete. Nothing to fix right now.',
                'यह job post पहले से पूरी लग रही है. अभी कुछ ठीक करने को नहीं है.'));
            setChips(['postJobBot', 'hireTalent', 'dashboard', 'human']);
            return;
        }
        var steps = jobSteps(job).filter(function (step) { return keys.indexOf(step.key) > -1; });
        steps.forEach(function (step) { step.optional = true; });
        task = { type: 'job', mode: 'fix', target: job, index: 0, steps: steps, data: {} };
        task.data.job_type = job.job_type || 'fixed';
        steps.forEach(function (step) {
            if (step.default !== undefined) task.data[step.key] = step.default;
        });
        addMsg('bot', t('I will ask only the gaps. Tap Continue to keep a value, Skip to leave a gap for later, or Cancel to stop.',
            'मैं सिर्फ कमियाँ पूछूँगा. Continue दबाकर value रखिए, Skip से कमी बाद के लिए छोड़िए, या Cancel से रोकिए.'));
        askTaskStep();
    }

    async function greetUser() {
        if (!window.GahonshDB) return;
        var epoch = chatEpoch;
        var user = null;
        try { user = await ensureUser(); } catch (e) { return; }
        if (epoch !== chatEpoch) return;
        if (!user) return;
        if (greetedUserId === user.id) return;
        greetedUserId = user.id;
        var profile = await fetchMyProfile(user);
        if (epoch !== chatEpoch) return;
        var audit = auditProfile(profile);
        var role = profile.role === 'client' ? 'client' : profile.role === 'admin' ? 'admin' : 'worker';
        var roleLabelEn = role === 'admin' ? 'an admin' : 'a ' + role;
        var name = String(profile.full_name || '').trim().split(' ')[0] || t('there', 'दोस्त');
        // List every gap, not just the first two: "what is set and what is
        // left" is the question people actually ask at this point.
        var gaps = audit.items.filter(function (item) { return item.status !== 'ok'; });
        var shown = gaps.slice(0, 6).map(function (item) {
            return '• ' + escapeHtml(t(item.label_en, item.label_hi)) + ': ' +
                escapeHtml(t(item.detail_en, item.detail_hi));
        }).join('<br>');
        var more = gaps.length > 6
            ? '<br>' + t('…and ' + (gaps.length - 6) + ' more — tap Check my profile.',
                '…और ' + (gaps.length - 6) + ' बाकी — Profile check दबाइए.')
            : '';
        var summary = gaps.length
            ? t(gaps.length + ' of ' + audit.items.length + ' checks need attention:',
                audit.items.length + ' में से ' + gaps.length + ' चीज़ें बाकी हैं:') + '<br>' + shown + more
            : t('Every check passes — nothing important is missing.',
                'सब check pass — कोई ज़रूरी चीज़ बाकी नहीं.');
        addMsg('bot', t(
            'Welcome back, ' + escapeHtml(name) + '. You are signed in as ' + roleLabelEn + '. Your profile is <b>' + audit.score + '/100</b>.<br><br>' + summary,
            'वापसी पर स्वागत, ' + escapeHtml(name) + '. आप ' + role + ' के रूप में signed in हैं. आपकी profile <b>' + audit.score + '/100</b> है.<br><br>' + summary
        ));
        if (!task && !jobPicker && !pendingTask && flow.step === 'idle') {
            if (role === 'client') {
                setChips(['profileAudit', 'jobAudit', 'postJobBot', 'botHelp']);
            } else if (role === 'admin') {
                setChips(['profileAudit', 'jobAudit', 'postJobBot', 'uploadResume', 'botHelp']);
            } else {
                setChips(['profileAudit', 'uploadResume', 'proposalBot', 'findWork', 'botHelp']);
            }
        }
    }

    async function ensureUser() {
        try {
            if (window.GahonshAuthUI && window.GahonshAuthUI.ensureCurrentUser) {
                return await window.GahonshAuthUI.ensureCurrentUser();
            }
            if (window.GahonshDB && window.GahonshDB.Auth && window.GahonshDB.Auth.getCurrentUser) {
                return await window.GahonshDB.Auth.getCurrentUser();
            }
        } catch (e) { /* treat as signed out */ }
        return null;
    }

    function profileSteps(profile) {
        var freelancer = profile.role === 'freelancer' || profile.role === 'admin';
        var steps = [
            {
                key: 'full_name', label_en: 'Full name', label_hi: 'पूरा नाम',
                prompt_en: 'What is your full name?',
                prompt_hi: 'आपका पूरा नाम क्या है?',
                default: profile.full_name || '',
                parse: function (v) {
                    if (v.length < 2) return { error: t('Please enter at least 2 characters.', 'कम से कम 2 अक्षर लिखिए.') };
                    return { value: v.slice(0, 80) };
                }
            },
            {
                key: 'title', label_en: 'Professional title', label_hi: 'Professional title',
                prompt_en: 'What is your professional title? Example: "Excel Automation Expert" or "Full-Stack Developer".',
                prompt_hi: 'आपका professional title क्या है? जैसे: "Excel Automation Expert" या "Full-Stack Developer".',
                default: profile.title || '',
                parse: function (v) {
                    if (v.length < 3) return { error: t('Please enter at least 3 characters.', 'कम से कम 3 अक्षर लिखिए.') };
                    return { value: v.slice(0, 120) };
                }
            },
            {
                key: 'location', label_en: 'Location', label_hi: 'Location',
                prompt_en: 'Where are you based? Example: "Ranchi, India" or "Remote". Tap Skip to leave it blank.',
                prompt_hi: 'आप कहाँ से हैं? जैसे: "Ranchi, India" या "Remote". खाली छोड़ने के लिए Skip दबाएँ.',
                optional: true,
                default: profile.location || '',
                parse: function (v) { return { value: v.slice(0, 80) }; }
            }
        ];
        if (freelancer) {
            steps.push({
                key: 'skills', label_en: 'Skills', label_hi: 'Skills',
                prompt_en: 'List your skills, separated by commas. Example: Excel VBA, Python, React.',
                prompt_hi: 'अपनी skills comma से अलग लिखिए. जैसे: Excel VBA, Python, React.',
                default: Array.isArray(profile.skills) ? profile.skills.slice() : [],
                parse: function (v) {
                    var arr = parseSkillList(v);
                    if (!arr.length) return { error: t('Please enter at least one skill.', 'कम से कम एक skill लिखिए.') };
                    return { value: arr };
                }
            });
            steps.push({
                key: 'hourly_rate', label_en: 'Hourly rate (USD)', label_hi: 'Hourly rate (USD)',
                prompt_en: 'What is your hourly rate in USD? Example: 25. Tap Skip to keep the current rate.',
                prompt_hi: 'आपकी hourly rate USD में क्या है? जैसे: 25. मौजूदा rate रखने के लिए Skip दबाएँ.',
                default: profile.hourly_rate || '',
                parse: function (v) {
                    var n = parseNumber(v);
                    if (!isFinite(n) || n <= 0 || n > 1000) {
                        return { error: t('Please enter a number between 1 and 1000.', '1 से 1000 के बीच संख्या लिखिए.') };
                    }
                    return { value: Math.round(n * 100) / 100 };
                }
            });
        }
        steps.push({
            key: 'bio', label_en: 'Bio', label_hi: 'Bio',
            prompt_en: 'Write a short bio (at least 15 characters): what you do and what you have delivered. Tap Skip to leave it unchanged.',
            prompt_hi: 'छोटा bio लिखिए (कम से कम 15 अक्षर): आप क्या करते हैं और क्या deliver किया है. बदलना न हो तो Skip दबाएँ.',
            optional: true,
            default: profile.bio || '',
            parse: function (v) {
                if (v.length < 15) return { error: t('Please write at least 15 characters.', 'कम से कम 15 अक्षर लिखिए.') };
                return { value: v.slice(0, 1200) };
            }
        });
        return steps;
    }

    function jobSteps(job) {
        var current = job || {};
        var currentBudget;
        if (current.job_type === 'hourly') {
            var hMin = Number(current.hourly_rate_min);
            var hMax = Number(current.hourly_rate_max);
            currentBudget = hMin > 0 && hMax >= hMin ? { min: hMin, max: hMax } : undefined;
        } else {
            var fixedBudget = Number(current.budget_min);
            currentBudget = fixedBudget >= 20 ? { fixed: fixedBudget } : undefined;
        }
        return [
            {
                key: 'title', label_en: 'Project title', label_hi: 'Project title',
                default: current.title || '',
                prompt_en: 'What is the project title? Example: "Automated Excel financial dashboard".',
                prompt_hi: 'Project का title क्या है? जैसे: "Automated Excel financial dashboard".',
                parse: function (v) {
                    if (v.length < 10) return { error: t('Please use at least 10 characters.', 'कम से कम 10 अक्षर लिखिए.') };
                    return { value: v.slice(0, 120) };
                }
            },
            {
                key: 'category', label_en: 'Category', label_hi: 'Category',
                default: current.category || '',
                prompt_en: 'Choose a category by number, or type its name:<br>' + choiceList(JOB_CATEGORIES),
                prompt_hi: 'Category number चुनिए, या नाम लिखिए:<br>' + choiceList(JOB_CATEGORIES),
                parse: function (v) {
                    var r = parseChoice(v, JOB_CATEGORIES);
                    if (r.error) return { error: t('Please choose 1-6 or type a category name.', '1-6 में से चुनिए या category का नाम लिखिए.') };
                    return { value: r.value };
                }
            },
            {
                key: 'description', label_en: 'Scope', label_hi: 'Scope',
                default: current.description || '',
                prompt_en: 'Describe the work in a few lines. What must be delivered, and which tools or skills matter? (At least 30 characters.)',
                prompt_hi: 'काम कुछ लाइनों में बताइए. क्या deliver करना है, और कौन सी tools/skills ज़रूरी हैं? (कम से कम 30 अक्षर.)',
                parse: function (v) {
                    if (v.length < 30) return { error: t('Please write at least 30 characters.', 'कम से कम 30 अक्षर लिखिए.') };
                    return { value: v.slice(0, 2000) };
                }
            },
            {
                key: 'job_type', label_en: 'Pricing model', label_hi: 'Pricing model',
                default: current.job_type || '',
                prompt_en: 'How should it be priced?<br>' + choiceList(JOB_TYPES),
                prompt_hi: 'कीमत कैसे तय हो?<br>' + choiceList(JOB_TYPES),
                parse: function (v) {
                    var r = parseChoice(v, JOB_TYPES);
                    if (r.error) return { error: t('Please choose 1 or 2.', '1 या 2 चुनिए.') };
                    return { value: r.value };
                }
            },
            {
                key: 'budget', label_en: 'Budget', label_hi: 'Budget',
                default: job ? currentBudget : undefined,
                prompt_en: function () {
                    return task.data.job_type === 'hourly'
                        ? 'What is your hourly range in USD? Example: 25-60 (minimum $5).'
                        : 'What is the total fixed budget in USD? Minimum $20. Example: 500.';
                },
                prompt_hi: function () {
                    return task.data.job_type === 'hourly'
                        ? 'आपकी hourly range USD में क्या है? जैसे: 25-60 (कम से कम $5).'
                        : 'कुल fixed budget USD में क्या है? कम से कम $20. जैसे: 500.';
                },
                parse: function (v) {
                    if (task.data.job_type === 'hourly') {
                        var parts = String(v).match(/\d+(?:\.\d+)?/g) || [];
                        if (parts.length < 2) {
                            return { error: t('Please write a range like 25-60.', '25-60 जैसी range लिखिए.') };
                        }
                        var lo = Number(parts[0]);
                        var hi = Number(parts[1]);
                        if (!isFinite(lo) || !isFinite(hi) || lo < 5 || hi < lo || hi > 500) {
                            return { error: t('Use a range from $5 to $500, with the maximum at least the minimum.', '$5 से $500 के बीच range लिखिए, maximum minimum से कम न हो.') };
                        }
                        return { value: { min: Math.round(lo), max: Math.round(hi) } };
                    }
                    var n = parseNumber(v);
                    if (!isFinite(n) || n < 20 || n > 1000000) {
                        return { error: t('Please enter a budget between $20 and $1,000,000.', '$20 से $1,000,000 के बीच budget लिखिए.') };
                    }
                    return { value: { fixed: Math.round(n) } };
                }
            },
            {
                key: 'duration', label_en: 'Duration', label_hi: 'Duration',
                default: current.estimated_duration || '',
                prompt_en: 'How long will it take?<br>' + choiceList(JOB_DURATIONS),
                prompt_hi: 'काम में कितना समय लगेगा?<br>' + choiceList(JOB_DURATIONS),
                parse: function (v) {
                    var r = parseChoice(v, JOB_DURATIONS);
                    if (r.error) return { error: t('Please choose 1-4.', '1-4 में से चुनिए.') };
                    return { value: r.value };
                }
            },
            {
                key: 'experience', label_en: 'Experience level', label_hi: 'Experience level',
                default: current.experience_level || '',
                prompt_en: 'Which experience level do you need?<br>' + choiceList(JOB_LEVELS),
                prompt_hi: 'किस experience level की ज़रूरत है?<br>' + choiceList(JOB_LEVELS),
                parse: function (v) {
                    var r = parseChoice(v, JOB_LEVELS);
                    if (r.error) return { error: t('Please choose 1-3.', '1-3 में से चुनिए.') };
                    return { value: r.value };
                }
            },
            {
                key: 'skills', label_en: 'Required skills', label_hi: 'Required skills',
                default: job && Array.isArray(current.required_skills) ? current.required_skills.slice() : [],
                prompt_en: 'Which skills are required? Separate them with commas, or tap Skip. Example: Excel VBA, Financial Modeling.',
                prompt_hi: 'कौन सी skills चाहिए? Comma से अलग लिखिए, या Skip दबाएँ. जैसे: Excel VBA, Financial Modeling.',
                optional: true,
                emptyValue: [],
                parse: function (v) { return { value: parseSkillList(v) }; }
            }
        ];
    }

    function proposalSteps() {
        return [
            {
                key: 'job', label_en: 'Job', label_hi: 'Job',
                prompt_en: 'Paste the job link or job ID you want to apply to. You can copy it from the job page.',
                prompt_hi: 'जिस job पर apply करना है, उसका link या job ID paste कीजिए. Job page से copy कर सकते हैं.',
                parse: async function (v) {
                    var raw = extractJobId(v);
                    if (!raw) {
                        return { error: t('That does not look like a job link or ID. Open the job page and copy the full link.', 'ये job link या ID नहीं लग रहा. Job page खोलकर पूरा link copy कीजिए.') };
                    }
                    var job = null;
                    try { job = await window.GahonshDB.Jobs.getJobById(raw); } catch (e) { job = null; }
                    if (!job) return { error: t('I could not find that job. Please check the link and try again.', 'वो job नहीं मिला. Link जाँचकर फिर कोशिश कीजिए.') };
                    if (job.status && job.status !== 'open') {
                        return { error: t('That job is not open for proposals right now.', 'वो job अभी proposals के लिए open नहीं है.') };
                    }
                    return { value: { id: job.id, title: job.title } };
                }
            },
            {
                key: 'bid', label_en: 'Your bid (USD)', label_hi: 'आपका bid (USD)',
                prompt_en: 'What is your bid in USD? Example: 250.',
                prompt_hi: 'आपका bid USD में क्या है? जैसे: 250.',
                parse: function (v) {
                    var n = parseNumber(v);
                    if (!isFinite(n) || n <= 0 || n > 1000000) {
                        return { error: t('Please enter a bid between $1 and $1,000,000.', '$1 से $1,000,000 के बीच bid लिखिए.') };
                    }
                    return { value: Math.round(n * 100) / 100 };
                }
            },
            {
                key: 'days', label_en: 'Delivery days', label_hi: 'Delivery days',
                prompt_en: 'How many days will you need? Example: 7.',
                prompt_hi: 'आपको कितने दिन लगेंगे? जैसे: 7.',
                parse: function (v) {
                    var n = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
                    if (!isFinite(n) || n < 1 || n > 365) {
                        return { error: t('Please enter a number of days between 1 and 365.', '1 से 365 के बीच दिन लिखिए.') };
                    }
                    return { value: n };
                }
            },
            {
                key: 'cover', label_en: 'Cover letter', label_hi: 'Cover letter',
                prompt_en: 'Write a short cover letter (at least 20 characters): why you are the right fit and how you will deliver it.',
                prompt_hi: 'छोटा cover letter लिखिए (कम से कम 20 अक्षर): आप सही क्यों हैं और कैसे deliver करेंगे.',
                parse: function (v) {
                    if (v.length < 20) return { error: t('Please write at least 20 characters.', 'कम से कम 20 अक्षर लिखिए.') };
                    return { value: v.slice(0, 2000) };
                }
            }
        ];
    }

    function askTaskStep() {
        if (!task) return;
        // A pasted brief already carries some answers. Skip those steps, but
        // only when the value passes the same parser a typed answer would.
        while (task.skipFilled && task.index < task.steps.length) {
            var filled = task.steps[task.index];
            var filledValue = task.data[filled.key] !== undefined ? task.data[filled.key] : filled.default;
            if (!taskValueIsValid(filled, filledValue)) break;
            task.data[filled.key] = filledValue;
            task.index += 1;
        }
        if (task.index >= task.steps.length) {
            renderTaskSummary();
            return;
        }
        var step = task.steps[task.index];
        var current = task.data[step.key] !== undefined ? task.data[step.key] : step.default;
        var hasCurrent = current !== undefined && current !== null && String(current).trim() !== '';
        var promptEn = typeof step.prompt_en === 'function' ? step.prompt_en() : step.prompt_en;
        var promptHi = typeof step.prompt_hi === 'function' ? step.prompt_hi() : step.prompt_hi;
        var hint = hasCurrent
            ? t(' Current: ' + escapeHtml(displayTaskValue(current)) + ' — type a new value, or tap Continue to keep it.',
                ' अभी: ' + escapeHtml(displayTaskValue(current)) + ' — नया लिखिए, या Continue दबाकर इसे रख लीजिए.')
            : '';
        var progress = t('Step ' + (task.index + 1) + ' of ' + task.steps.length + ' — ',
            'Step ' + (task.index + 1) + ' / ' + task.steps.length + ' — ');
        addMsg('bot', '<span class="gc-step">' + progress + '</span>' + t(promptEn, promptHi) + hint);
        // Three exits on every step: Continue accepts what is there (the text
        // you typed, else the saved value), Skip leaves this one out, Cancel
        // stops the task. Skip is hidden only where the field is required and
        // empty, because skipping it could never succeed.
        setChips(step.optional || hasCurrent
            ? ['continueTask', 'skipTask', 'cancelTask']
            : ['continueTask', 'cancelTask']);
    }

    function nextTaskStep() {
        task.index += 1;
        askTaskStep();
    }

    // The answers as a job row, so the same scorer that checks a saved post can
    // check the draft before it is published.
    function draftJobFromTask() {
        var data = (task && task.data) || {};
        var jobType = data.job_type || (task && task.target && task.target.job_type) || 'fixed';
        var budget = data.budget || {};
        return {
            title: data.title || '',
            category: data.category || '',
            description: data.description || '',
            job_type: jobType,
            budget_min: jobType === 'fixed' ? Number(budget.fixed) || 0 : null,
            hourly_rate_min: jobType === 'hourly' ? Number(budget.min) || 0 : null,
            hourly_rate_max: jobType === 'hourly' ? Number(budget.max) || 0 : null,
            estimated_duration: data.duration || '',
            experience_level: data.experience || '',
            required_skills: Array.isArray(data.skills) ? data.skills : []
        };
    }

    function renderDraftCheck() {
        if (!task || task.type !== 'job') return '';
        var audit = auditJob(draftJobFromTask());
        var weak = audit.items.filter(function (item) { return item.status !== 'ok'; });
        var head = t('<br><br>Draft check: <b>' + audit.score + '/100</b>.',
            '<br><br>Draft check: <b>' + audit.score + '/100</b>.');
        if (!weak.length) {
            return head + t(' Every check passes, so freelancers will see a complete brief.',
                ' हर check पास है, इसलिए freelancers को पूरा brief दिखेगा.');
        }
        var lines = weak.slice(0, 4).map(function (item) {
            return '\u2022 ' + escapeHtml(t(item.label_en, item.label_hi)) + ': ' + escapeHtml(t(item.detail_en, item.detail_hi));
        });
        return head + t('<br>Still thin: ' + weak.length + ' item' + (weak.length === 1 ? '' : 's') + '. You can publish now, or tap Edit to improve it.<br>',
            '<br>अभी कमजोर: ' + weak.length + ' चीज़ें. अभी publish कर सकते हैं, या सुधारने के लिए Edit दबाइए.<br>') + lines.join('<br>');
    }

    function renderTaskSummary() {
        task.index = task.steps.length;
        var rows = task.steps.map(function (step) {
            var value = task.data[step.key];
            return '<b>' + escapeHtml(t(step.label_en, step.label_hi)) + ':</b> ' + escapeHtml(displayTaskValue(value));
        });
        var fileLine = pendingJobFile
            ? '<br><b>' + escapeHtml(t('Attachment', 'Attachment')) + ':</b> ' + escapeHtml(pendingJobFile.name)
            : '';
        addMsg('bot', t('Please review:', 'नीचे देख लीजिए:') +
            '<div class="gc-summary">' + rows.join('<br>') + fileLine + '</div>' +
            renderDraftCheck() +
            t('<br>Type *yes* to save or post, *edit* to change, or *cancel*.',
                '<br>सेव/पोस्ट करने के लिए *yes* लिखिए, बदलने के लिए *edit*, या *cancel*.'));
        setChips(['confirmTask', 'editTask', 'cancelTask']);
    }

    function cancelTask() {
        task = null;
        pendingTask = null;
        pendingTaskOptions = null;
        pendingJobFile = null;
        cancelVoice();
        jobPicker = null;
        addMsg('bot', t('Cancelled. Nothing was saved. What else can I do?', 'रद्द कर दिया. कुछ सेव नहीं हुआ. और क्या कर सकता हूँ?'));
        setChips();
    }

    // The Continue chip: submit whatever is in the box, otherwise accept the
    // value already saved for this step and move on.
    function continueTaskStep() {
        if (!task || task.busy) return;
        if (task.index >= task.steps.length) { handleTaskConfirm('yes'); return; }
        var typed = String(input.value || '').trim();
        if (typed) {
            input.value = '';
            addMsg('me', escapeHtml(typed));
            handleTaskInput(typed);
            return;
        }
        var step = task.steps[task.index];
        var current = task.data[step.key] !== undefined ? task.data[step.key] : step.default;
        if (current !== undefined && current !== null && String(current).trim() !== '') {
            task.data[step.key] = current;
            nextTaskStep();
            return;
        }
        // Nothing typed and nothing saved: an optional gap can move on, a
        // required one has to be answered, which skip already says.
        handleTaskInput('skip');
    }

    async function handleTaskInput(text) {
        if (!task || task.busy) return;
        var currentTask = task;
        var clean = String(text).trim();
        if (/^(cancel|stop|रद्द|band|बंद)\b/i.test(clean)) {
            cancelTask();
            return;
        }
        if (task.index >= task.steps.length) {
            handleTaskConfirm(clean);
            return;
        }
        var step = task.steps[task.index];
        if (/^(skip|छोड़ें|chhod|chhod do)\b/i.test(clean)) {
            var current = task.data[step.key] !== undefined ? task.data[step.key] : step.default;
            if (current === undefined || current === null || String(current).trim() === '') {
                if (step.optional) {
                    task.data[step.key] = step.emptyValue !== undefined ? step.emptyValue : '';
                    nextTaskStep();
                    return;
                }
                addMsg('bot', t('This one is required, please answer it.', 'ये ज़रूरी है, कृपया जवाब दीजिए.'));
                return;
            }
            task.data[step.key] = current;
            nextTaskStep();
            return;
        }
        task.busy = true;
        var result;
        try {
            result = await step.parse(clean);
        } catch (err) {
            if (task !== currentTask) return;
            task.busy = false;
            addMsg('bot', t('Something went wrong while checking that. Please try again.',
                'जाँच में कुछ गड़बड़ हुई. फिर कोशिश कीजिए.'));
            return;
        }
        if (task !== currentTask) return;
        task.busy = false;
        if (!result || typeof result !== 'object') {
            addMsg('bot', t('Something went wrong while checking that. Please try again.',
                'जाँच में कुछ गड़बड़ हुई. फिर कोशिश कीजिए.'));
            return;
        }
        if (result.error) {
            addMsg('bot', result.error);
            return;
        }
        task.data[step.key] = result.value;
        nextTaskStep();
    }

    function handleTaskConfirm(text) {
        if (/^(yes|y|confirm|post|save|submit|ok|okay|हाँ|हां|ठीक|पक्का|करो|कर दो)\b/i.test(text)) {
            submitTask();
            return;
        }
        if (/^(edit|change|बदलें|badal)\b/i.test(text)) {
            task.skipFilled = false;
            task.index = 0;
            askTaskStep();
            return;
        }
        if (/^(cancel|stop|रद्द|band)\b/i.test(text)) {
            cancelTask();
            return;
        }
        addMsg('bot', t('Please type *yes* to confirm, *edit* to change, or *cancel*.',
            '*yes* लिखिए पक्का करने के लिए, *edit* बदलने के लिए, या *cancel*.'));
    }

    async function uploadPendingJobFile(jobId) {
        if (!pendingJobFile) return null;
        var file = pendingJobFile;
        pendingJobFile = null;
        try {
            if (!window.GahonshDB || !window.GahonshDB.Files || !window.GahonshDB.Files.upload) {
                throw new Error('The file service is not loaded on this page.');
            }
            await window.GahonshDB.Files.upload({ jobId: jobId, scope: 'job', file: file });
            return { name: file.name };
        } catch (err) {
            return { name: file.name, error: err.message || 'unknown error' };
        }
    }

    async function submitTask() {
        if (!task || task.busy) return;
        var current = task;
        var epoch = chatEpoch;
        task.busy = true;
        addTyping();
        var success = false;
        try {
            if (task.type === 'profile') {
                var updates = {};
                ['full_name', 'title', 'location', 'skills', 'hourly_rate', 'bio'].forEach(function (key) {
                    if (task.data[key] !== undefined) updates[key] = task.data[key];
                });
                var saved = await window.GahonshDB.Profiles.updateMyProfile(updates);
                if (task !== current || epoch !== chatEpoch) return;
                success = true;
                killTyping();
                var shownTitle = saved.title || task.data.title || '';
                var titleLineEn = shownTitle ? ' Your public profile now shows <b>' + escapeHtml(shownTitle) + '</b>.' : '';
                var titleLineHi = shownTitle ? ' आपके public profile पर अब <b>' + escapeHtml(shownTitle) + '</b> दिखेगा.' : '';
                addMsg('bot', t('Profile saved.' + titleLineEn + '<br><br>' +
                    a(BASE + 'find-talent.html', 'See the talent directory') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'Open your portal') + '<br><br>Here is the updated check:',
                    'Profile सेव हो गया.' + titleLineHi + '<br><br>' +
                    a(BASE + 'find-talent.html', 'Talent directory देखें') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'Portal खोलें') + '<br><br>अब यह updated check है:'));
                showProfileAudit(saved);
            } else if (task.type === 'job') {
                var jobType = task.data.job_type || (task.target && task.target.job_type) || 'fixed';
                var payload = {};
                if (task.data.title !== undefined) payload.title = task.data.title;
                if (task.data.category !== undefined) payload.category = task.data.category;
                if (task.data.description !== undefined) payload.description = task.data.description;
                if (task.data.duration !== undefined) payload.estimated_duration = task.data.duration;
                if (task.data.experience !== undefined) payload.experience_level = task.data.experience;
                if (task.data.skills !== undefined) payload.required_skills = task.data.skills;
                if (task.data.job_type !== undefined) payload.job_type = task.data.job_type;
                if (task.data.budget !== undefined) {
                    payload.budget_min = jobType === 'fixed' ? task.data.budget.fixed : 0;
                    payload.hourly_rate_min = jobType === 'hourly' ? task.data.budget.min : null;
                    payload.hourly_rate_max = jobType === 'hourly' ? task.data.budget.max : null;
                }
                var isFix = task.mode === 'fix' && !!task.target;
                var job = isFix
                    ? await window.GahonshDB.Jobs.updateJob(task.target.id, payload)
                    : await window.GahonshDB.Jobs.createJob(payload);
                if (task !== current || epoch !== chatEpoch) return;
                var attached = await uploadPendingJobFile(job.id);
                if (task !== current || epoch !== chatEpoch) return;
                success = true;
                killTyping();
                var jobUrl = BASE + 'job-details.html?id=' + encodeURIComponent(job.id);
                var attachEn = attached
                    ? (attached.error
                        ? '<br>File <b>' + escapeHtml(attached.name) + '</b> attach nahi hui: ' + escapeHtml(attached.error)
                        : '<br>File attached: <b>' + escapeHtml(attached.name) + '</b>')
                    : '';
                var attachHi = attached
                    ? (attached.error
                        ? '<br>File <b>' + escapeHtml(attached.name) + '</b> attach नहीं हुई: ' + escapeHtml(attached.error)
                        : '<br>File attach हो गई: <b>' + escapeHtml(attached.name) + '</b>')
                    : '';
                addMsg('bot', t((isFix ? 'Job updated.' : 'Job posted.') + ' <b>' + escapeHtml(job.title) + '</b> ' +
                    (isFix ? 'now shows the changes.' : 'is now open for proposals.') + attachEn + '<br><br>' +
                    a(jobUrl, 'Open your job') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'See proposals in your portal') + '<br><br>Here is the updated check:',
                    (isFix ? 'Job update हो गया.' : 'Job post हो गया.') + ' <b>' + escapeHtml(job.title) + '</b> ' +
                    (isFix ? 'अब बदलाव दिख रहे हैं.' : 'अब proposals के लिए open है.') + attachHi + '<br><br>' +
                    a(jobUrl, 'अपना job खोलें') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'Portal में proposals देखें') + '<br><br>अब यह updated check है:'));
                showJobAudit(job);
            } else if (task.type === 'proposal') {
                await window.GahonshDB.Proposals.submitProposal(
                    task.data.job.id, task.data.cover, task.data.bid, task.data.days
                );
                if (task !== current || epoch !== chatEpoch) return;
                success = true;
                killTyping();
                var proposalUrl = BASE + 'job-details.html?id=' + encodeURIComponent(task.data.job.id);
                if (window.GahonshAlerts && window.GahonshAlerts.proposalSubmitted) {
                    window.GahonshAlerts.proposalSubmitted({
                        jobTitle: task.data.job.title,
                        bid: task.data.bid,
                        days: task.data.days,
                        jobUrl: proposalUrl
                    });
                }
                addMsg('bot', t('Proposal sent for <b>' + escapeHtml(task.data.job.title) + '</b>. The client can now review your bid.<br><br>' +
                    a(proposalUrl, 'View the job') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'Track it in your portal'),
                    '<b>' + escapeHtml(task.data.job.title) + '</b> के लिए proposal भेज दिया. अब client आपका bid देख सकता है.<br><br>' +
                    a(proposalUrl, 'Job देखें') + ' &middot; ' +
                    a(BASE + 'marketplace-dashboard.html', 'Portal में track करें')));
                setChips(['findWork', 'dashboard', 'human']);
            }
        } catch (err) {
            if (task !== current || epoch !== chatEpoch) return;
            killTyping();
            addMsg('bot', t('Could not save that: ' + escapeHtml(err.message || 'unknown error') + '<br><br>You can try again, or use the page form.',
                'सेव नहीं हो सका: ' + escapeHtml(err.message || 'unknown error') + '<br><br>फिर कोशिश कीजिए, या page form इस्तेमाल कीजिए.'));
            setChips(['confirmTask', 'cancelTask']);
        } finally {
            if (task === current) {
                task.busy = false;
                if (success) task = null;
            }
        }
    }

    function promptSignIn() {
        addMsg('bot', t('Please sign in first. I need your account to read or save this for you.<br><br>Tap *Sign in*, then *Continue*.',
            'पहले sign in कीजिए. यह पढ़ने या सेव करने के लिए आपका account चाहिए.<br><br>*Sign in* दबाइए, फिर *Continue*.'));
        setChips(['signIn', 'continueTask', 'cancelTask']);
    }

    function handleSignIn() {
        if (window.GahonshAuthUI && window.GahonshAuthUI.openAuthModal) {
            window.GahonshAuthUI.openAuthModal('signin');
        } else {
            window.location.href = BASE + 'marketplace-dashboard.html';
            return;
        }
        addMsg('bot', t('Sign in in the window that opened, then tap *Continue*.', 'खुली window में sign in कीजिए, फिर *Continue* दबाइए.'));
        setChips(['continueTask', 'cancelTask']);
    }

    async function handleContinue() {
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        killTyping();
        if (!user) {
            addMsg('bot', t('I still do not see a signed-in account. Please sign in first.', 'अभी भी sign-in नहीं दिख रहा. पहले sign in कीजिए.'));
            setChips(['signIn', 'continueTask', 'cancelTask']);
            return;
        }
        var next = pendingTask;
        var nextOptions = pendingTaskOptions;
        pendingTask = null;
        pendingTaskOptions = null;
        if (next) startTask(next, nextOptions);
    }

    function resumeLine(profile) {
        var name = String((profile && profile.resume_name) || '').trim();
        if (!name) return '';
        var size = Number(profile.resume_size_bytes) || 0;
        var when = String((profile && profile.resume_updated_at) || '').slice(0, 10);
        var bits = [name];
        if (size) bits.push((size / 1048576).toFixed(1) + ' MB');
        if (when) bits.push('updated ' + when);
        return bits.join(' \u00b7 ');
    }

    function hasResumeOnFile(profile) {
        return !!(profile && (profile.has_resume || String(profile.resume_name || '').trim()));
    }

    async function openMyResume() {
        var user = await ensureUser();
        if (!user) { promptSignIn(); return; }
        if (!window.GahonshDB || !window.GahonshDB.Profiles || !window.GahonshDB.Profiles.getResume) {
            addMsg('bot', t('The resume service is not available on this page. Open your portal instead: ' +
                a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal'),
                'इस page पर resume service उपलब्ध नहीं है. Portal खोलिए: ' + a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal')));
            setChips(['dashboard', 'human']);
            return;
        }
        // Open the tab before awaiting so the async signed-URL fetch is not
        // blocked as a popup.
        var popup = window.open('', '_blank');
        try {
            var resume = await window.GahonshDB.Profiles.getResume(user.id);
            if (!resume || !resume.url) {
                if (popup) popup.close();
                addMsg('bot', t('No resume is on file yet. Tap *Upload resume* to add the PDF.',
                    'अभी कोई resume नहीं है. PDF जोड़ने के लिए *Upload resume* दबाइए.'));
                setChips(['uploadResume', 'profileAudit', 'human']);
                return;
            }
            if (popup) popup.location.href = resume.url;
            else window.open(resume.url, '_blank', 'noopener');
            if (typeof resume.revoke === 'function') setTimeout(resume.revoke, 60000);
            addMsg('bot', t('Opening your resume in a new tab.',
                'आपका resume नए tab में खोल रहा हूँ.'));
            setChips(['uploadResume', 'profileAudit', 'dashboard']);
        } catch (err) {
            if (popup) popup.close();
            addMsg('bot', t('Could not open the resume: ' + escapeHtml(err.message || 'unknown error'),
                'Resume नहीं खुल सका: ' + escapeHtml(err.message || 'unknown error')));
            setChips(['uploadResume', 'dashboard', 'human']);
        }
    }

    // The file picker lives in the profile editor, so the bot cannot type a
    // path for the member. It opens the editor and then watches the profile:
    // when resume_updated_at changes the step is reported as done and the
    // check runs again, so the score visibly moves.
    function watchResumeUpload(epoch, before) {
        var started = Date.now();
        function tick() {
            if (epoch !== chatEpoch) return;
            if (Date.now() - started > 180000) return;
            Promise.resolve(fetchMyProfile(null)).then(function (profile) {
                if (epoch !== chatEpoch) return;
                var now = String((profile && profile.resume_updated_at) || '');
                if (hasResumeOnFile(profile) && now && now !== before) {
                    addMsg('bot', t('Resume saved: <b>' + escapeHtml(resumeLine(profile)) + '</b>. Clients now see a Resume button on your talent card and on your proposals.<br><br>Here is the updated check:',
                        'Resume सेव हो गया: <b>' + escapeHtml(resumeLine(profile)) + '</b>. अब clients को आपके talent card और proposals पर Resume button दिखेगा.<br><br>अब यह updated check है:'));
                    showProfileAudit(profile);
                    return;
                }
                setTimeout(tick, 2500);
            }).catch(function () {
                setTimeout(tick, 4000);
            });
        }
        setTimeout(tick, 2500);
    }

    async function startResumeUpload(force) {
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        killTyping();
        if (!user) {
            pendingTask = 'resume';
            promptSignIn();
            return;
        }
        var role = (user.profile && user.profile.role) || '';
        if (role !== 'freelancer' && role !== 'admin') {
            addMsg('bot', t('Resume upload is for worker profiles. Sign in with a worker account, or update your client profile instead.',
                'Resume upload worker profile के लिए है. Worker account से sign in कीजिए, या अपना client profile अपडेट कीजिए.'));
            setChips(['buildProfileBot', 'human']);
            return;
        }
        if (!window.GahonshDB || !window.GahonshDB.Profiles || !window.GahonshDB.Profiles.getMyProfile) {
            addMsg('bot', t('The profile service is not available on this page. Open your portal instead: ' +
                a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal'),
                'इस page पर profile service उपलब्ध नहीं है. Portal खोलिए: ' + a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal')));
            setChips(['dashboard', 'human']);
            return;
        }
        var profile = await fetchMyProfile(user);
        if (epoch !== chatEpoch) return;
        if (!force && hasResumeOnFile(profile)) {
            addMsg('bot', t('Your resume is already on file: <b>' + escapeHtml(resumeLine(profile)) + '</b>. That is the file clients open from your talent card.<br><br>View it, replace it, or check the rest of the profile:',
                'आपका resume पहले से है: <b>' + escapeHtml(resumeLine(profile)) + '</b>. Clients talent card से यही file खोलते हैं.<br><br>देखिए, बदलिए, या बाकी profile check कीजिए:'));
            setChips(['viewResume', 'uploadResume', 'profileAudit', 'dashboard']);
            return;
        }
        if (window.GahonshAuthUI && window.GahonshAuthUI.openProfileModal) {
            addMsg('bot', t('Opening your profile editor. Scroll to *Resume / CV (PDF)*, choose a PDF up to 5 MB, then press *Upload Resume*. I will confirm here as soon as the file is saved.',
                'आपका profile editor खोल रहा हूँ. *Resume / CV (PDF)* तक scroll कीजिए, 5 MB तक की PDF चुनिए, फिर *Upload Resume* दबाइए. File सेव होते ही मैं यहाँ confirm करूँगा.'));
            setChips(['profileAudit', 'dashboard', 'human']);
            var before = String((profile && profile.resume_updated_at) || '');
            // Watch first: openProfileModal() settles when the member closes
            // the editor, so awaiting it before polling would only start the
            // watch after the upload had already happened.
            watchResumeUpload(epoch, before);
            try {
                await window.GahonshAuthUI.openProfileModal();
            } catch (e) { /* the modal logs its own error */ }
        } else {
            addMsg('bot', t('Open your portal and use Edit Profile to add the PDF: ' + a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal'),
                'Portal खोलकर Edit Profile से PDF जोड़िए: ' + a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal')));
            setChips(['dashboard', 'human']);
        }
    }

    async function startTask(type, options) {
        var opts = options || {};
        if (task && task.busy) {
            addMsg('bot', t('One moment — I am still saving the previous step.', 'एक पल — पिछला step सेव हो रहा है.'));
            return;
        }
        if (task) {
            task = null;
            addMsg('bot', t('Switching tasks. The previous one was not saved.', 'नया काम शुरू कर रहा हूँ. पिछला सेव नहीं हुआ.'));
        }
        if (type !== 'job') pendingJobFile = null;
        pendingTask = null;
        pendingTaskOptions = null;
        jobPicker = null;
        flow = { step: 'idle', name: '', email: '', project: '' };
        if (type === 'resume') {
            await startResumeUpload();
            return;
        }
        if (type === 'profileAudit') {
            await startProfileAudit();
            return;
        }
        if (type === 'jobAudit') {
            await startJobAudit();
            return;
        }
        if (type === 'profileFix') {
            await startProfileFix();
            return;
        }
        if (type === 'jobFix') {
            await startJobFix();
            return;
        }
        var epoch = chatEpoch;
        addTyping();
        var user = await ensureUser();
        if (epoch !== chatEpoch) { killTyping(); return; }
        killTyping();
        if (!user) {
            pendingTask = type;
            pendingTaskOptions = opts;
            promptSignIn();
            return;
        }
        var profile = user.profile || {};
        var role = profile.role || '';
        if (type === 'job' && role !== 'client' && role !== 'admin') {
            addMsg('bot', t('Job posting is for client accounts. Sign in with a client account, or switch your role in the portal.',
                'Job post करना client account के लिए है. Client account से sign in कीजिए, या portal में role बदलिए.'));
            setChips(['dashboard', 'human']);
            return;
        }
        if (type === 'proposal' && role !== 'freelancer' && role !== 'admin') {
            addMsg('bot', t('Proposals are for worker accounts. Sign in with a worker account to apply.',
                'Proposal worker account के लिए है. Apply करने के लिए worker account से sign in कीजिए.'));
            setChips(['dashboard', 'human']);
            return;
        }
        var steps = type === 'profile' ? profileSteps(profile)
            : type === 'job' ? jobSteps(opts.seed)
            : type === 'proposal' ? proposalSteps()
            : null;
        if (!steps) return;
        task = { type: type, index: 0, steps: steps, data: {}, skipFilled: !!opts.smart };
        addMsg('bot', opts.smart
            ? t('I will ask only the missing details, then show a review before posting. Type *cancel* anytime.',
                'मैं सिर्फ बाकी details पूछूँगा, फिर post से पहले review दिखाऊँगा. कभी भी *cancel* लिख सकते हैं.')
            : t('Let us do it together. I will ask a few questions, then you confirm and I save it. Type *cancel* anytime.',
                'चलिए साथ में करते हैं. मैं कुछ सवाल पूछूँगा, फिर आप confirm करेंगे और मैं सेव कर दूँगा. कभी भी *cancel* लिख सकते हैं.'));
        askTaskStep();
    }

    var ACTION_HANDLERS = {
        postJobBot: function () { startTask('job'); },
        buildProfileBot: function () { startTask('profile'); },
        proposalBot: function () { startTask('proposal'); },
        uploadResume: function () { if (task) task = null; startResumeUpload(true); },
        viewResume: openMyResume,
        profileAudit: function () { startTask('profileAudit'); },
        jobAudit: function () { startTask('jobAudit'); },
        fixProfile: function () { startTask('profileFix'); },
        fixJob: function () { startTask('jobFix'); },
        dashboard: function () {
            addTyping();
            setTimeout(function () {
                killTyping();
                addMsg('bot', t('Your portal holds your profile, jobs, proposals and contracts:<br><br>' +
                    a(BASE + 'marketplace-dashboard.html', 'Open Marketplace Portal'),
                    'आपके portal में profile, jobs, proposals और contracts हैं:<br><br>' +
                    a(BASE + 'marketplace-dashboard.html', 'Marketplace Portal खोलें')));
                setChips(['profileAudit', 'buildProfileBot', 'postJobBot', 'uploadResume', 'human']);
            }, 300);
        },
        signIn: handleSignIn,
        continueTask: function () {
            if (task) { continueTaskStep(); return; }
            handleContinue();
        },
        cancelTask: cancelTask,
        skipTask: function () { handleTaskInput('skip'); },
        confirmTask: function () { handleTaskInput('yes'); },
        editTask: function () { handleTaskInput('edit'); }
    };

    /* ---------------------------------------------------------- quote capture */
    var FORMSPREE_ENDPOINT = 'https://formspree.io/f/xzdqnoez';

    function leadPayload() {
        return {
            name: flow.name.slice(0, 120),
            email: flow.email.slice(0, 160),
            service: 'Website chat enquiry',
            budget: 'To be confirmed',
            message: ('Website chat: ' + flow.project).slice(0, 2000),
            source: 'website-chat'
        };
    }

    function saveLeadToSupabase() {
        var cfg = window.GAHONSH_CONFIG || {};
        var url = cfg.SUPABASE_URL;
        var key = cfg.SUPABASE_ANON_KEY;
        if (!url || !key) return Promise.reject(new Error('supabase is not configured'));
        return fetch(url + '/rest/v1/contact_messages', {
            method: 'POST',
            headers: {
                'apikey': key,
                'Authorization': 'Bearer ' + key,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
            },
            body: JSON.stringify(leadPayload())
        }).then(function (r) {
            if (!r.ok) throw new Error('http ' + r.status);
            return true;
        });
    }

    function saveLeadToFormspree() {
        return fetch(FORMSPREE_ENDPOINT, {
            method: 'POST',
            headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(leadPayload())
        }).then(function (r) {
            if (!r.ok) throw new Error('http ' + r.status);
            return true;
        });
    }

    // An enquiry must still reach the owner when the database is unreachable
    // or has not been migrated yet, so the email fallback runs second. The
    // resolved value tells finishQuote() where the enquiry actually landed.
    function submitLead() {
        return saveLeadToSupabase().then(function () {
            return 'dashboard';
        }).catch(function (err) {
            console.warn('[chat] dashboard save failed, using Formspree:', err && err.message);
            return saveLeadToFormspree().then(function () {
                return 'email';
            });
        });
    }

    function finishQuote() {
        flow.step = 'done';
        addTyping();
        submitLead().then(function (via) {
            killTyping();
            leadSaved = true;
            store('gc_lead_saved', '1');
            var whereEn = via === 'dashboard'
                ? 'The team has your details and the enquiry is in the dashboard, so you will hear back'
                : 'The team has your details, so you will hear back';
            var whereHi = via === 'dashboard'
                ? 'Team के पास आपकी details पहुँच गई हैं और enquiry dashboard में है, जवाब'
                : 'Team के पास आपकी details पहुँच गई हैं, जवाब';
            addMsg('bot', t(
                'Saved. ' + whereEn + ' at <b>' + escapeHtml(flow.email) + '</b> normally within 1-3 hours.<br><br>Want to attach files or write more? ' + a(L.contact, 'Contact page') + ' &middot; ' + a(L.whatsapp, 'WhatsApp') + '<br><br>Meanwhile, the real samples are here: ' + a(L.bundle, 'download all 10 files'),
                'सेव हो गया. ' + whereHi + ' <b>' + escapeHtml(flow.email) + '</b> पर आम तौर पर 1-3 घंटे में आएगा.<br><br>File भेजनी हो या कुछ और लिखना हो: ' + a(L.contact, 'Contact page') + ' &middot; ' + a(L.whatsapp, 'WhatsApp') + '<br><br>तब तक असली sample देखिए: ' + a(L.bundle, 'दसों file download')
            ));
            setChips(['portfolio', 'pricing', 'human']);
        }).catch(function () {
            killTyping();
            addMsg('bot', t(
                'I could not save that just now. Please send it from the ' + a(L.contact, 'contact form') + ' or write to ' + a(L.email, 'gahonsh@gmail.com') + ', and it will reach the team directly.',
                'अभी सेव नहीं हो सका. ' + a(L.contact, 'contact form') + ' से भेज दीजिए या ' + a(L.email, 'gahonsh@gmail.com') + ' पर लिखिए, सीधे team तक पहुँच जाएगा.'
            ));
            setChips(['contactPage', 'human']);
        });
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
    }

    /* --------------------------------------------------------------- routing */
    /* ------------------------------------------------------------ privacy guard */
    // The assistant reads one record only: the account that is signed in. Any
    // question aimed at somebody else's profile, email, phone, resume or files
    // is refused before intent routing, so no phrasing can reach a lookup.
    var OTHER_PERSON = /(kisi aur|kisi dusre|kisi doosre|dusre user|doosre user|dusre member|uska|uski|unki|unka|किसी और|किसी दूसरे|उसका|उसकी|उनका|उनकी|someone else|someone's|some other|other user|another user|another member|that user|his profile|her profile)/i;
    var PRIVATE_FIELD = /(profile|email|e-mail|phone|mobile|number|contact|resume|cv|address|whatsapp|प्रोफाइल|प्रोफ़ाइल|ईमेल|नंबर|फोन|संपर्क|रिज्यूमे|सीवी|पता|व्हाट्सएप)/i;
    // "profile of <name>", "email for <name>" — a third party named directly.
    var THIRD_PARTY_OF = /\b(profile|email|e-mail|phone|contact|resume|cv)\s+(?:of|for)\s+(?!me\b|my\b|mine\b|myself\b|the team\b|team\b|gahonsh\b|a job\b|this job\b|the job\b|a project\b|this project\b)[a-z\u0900-\u097F]/i;

    function asksAboutSomeoneElse(text) {
        var clean = String(text || '');
        if (THIRD_PARTY_OF.test(clean)) return true;
        return OTHER_PERSON.test(clean) && PRIVATE_FIELD.test(clean);
    }

    function refuseThirdParty() {
        addMsg('bot', t(
            'I can only read the profile of the account that is signed in — never another member\'s email, phone, resume or files.<br><br>If you need to reach a freelancer or a client, use the message thread on the project page, or ask the team through ' + a(L.whatsapp, 'WhatsApp') + '.',
            'मैं सिर्फ उसी account की profile पढ़ सकता हूँ जो signed in है — किसी दूसरे member का email, phone, resume या file कभी नहीं.<br><br>किसी freelancer या client से बात करनी हो तो project page के message thread का इस्तेमाल कीजिए, या team से ' + a(L.whatsapp, 'WhatsApp') + ' पर पूछिए.'
        ));
        setChips(['profileAudit', 'jobAudit', 'human']);
    }

    function respond(text) {
        var clean = text.trim();
        if (!clean) return;

        // language follows the visitor's message
        lang = detectLang(clean) === 'hi' ? 'hi' : 'en';
        store('gc_lang', lang);

        // A guided task owns the next message, so "yes", "skip" and field
        // answers are not mistaken for a new question.
        if (task) {
            handleTaskInput(clean);
            return;
        }
        if (jobPicker) {
            handleJobPicker(clean);
            return;
        }

        if (flow.step === 'name') {
            if (/^(cancel|stop|रद्द)\b/i.test(clean)) {
                flow = { step: 'idle', name: '', email: '', project: '' };
                addMsg('bot', t('Cancelled. Ask me anything else.', 'रद्द कर दिया. और कुछ पूछिए.'));
                setChips();
                return;
            }
            flow.name = clean.slice(0, 80);
            flow.step = 'email';
            addTyping();
            setTimeout(function () {
                killTyping();
                addMsg('bot', t('Thanks, ' + escapeHtml(flow.name.split(' ')[0]) + '. What is your *email*? (The quote is sent there.)',
                    'धन्यवाद, ' + escapeHtml(flow.name.split(' ')[0]) + '. आपका *email* क्या है? (Quote वहीं भेजा जाएगा.)'));
            }, 320);
            return;
        }

        if (flow.step === 'email') {
            if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(clean)) {
                addTyping();
                setTimeout(function () {
                    killTyping();
                    addMsg('bot', t('That email does not look right. Please type it again, for example name@company.com.',
                        'ये email सही नहीं लग रहा. फिर से लिखिए, जैसे name@company.com.'));
                }, 280);
                return;
            }
            flow.email = clean;
            flow.step = 'project';
            addTyping();
            setTimeout(function () {
                killTyping();
                addMsg('bot', t('Last one: describe the work in one or two lines. For example: "Excel stock dashboard for 500 products" or "5-page company profile PDF".',
                    'आखिरी बात: काम एक-दो लाइन में बताइए. जैसे: "500 product का Excel stock dashboard" या "5-page company profile PDF".'));
            }, 320);
            return;
        }

        if (flow.step === 'project') {
            if (clean.toLowerCase() === 'cancel') {
                flow.step = 'idle';
                addMsg('bot', t('No problem, cancelled. Ask me anything else.', 'कोई बात नहीं, रद्द. और कुछ पूछिए.'));
                setChips();
                return;
            }
            if (clean.length < 4) {
                addMsg('bot', t('A little more detail, please. Even one line is enough.', 'थोड़ा और बताइए. एक लाइन भी काफी है.'));
                return;
            }
            flow.project = clean.slice(0, 1200);
            finishQuote();
            return;
        }

        if (asksAboutSomeoneElse(clean)) {
            refuseThirdParty();
            return;
        }

        // A long pasted brief is a job post, not a service question. Detect it
        // before keyword routing so "Full-Stack Web Development" does not get
        // answered with the website price card.
        if (looksLikeJobBrief(clean)) {
            startSmartJobBrief(clean, null).catch(function () {
                addMsg('bot', t('I could not read that brief. Please paste it again or use Post a job.',
                    'वो brief पढ़ नहीं सका. फिर paste कीजिए या Post a job इस्तेमाल कीजिए.'));
            });
            return;
        }

        // plain question routing
        var ranked = KB.map(function (i) { return { i: i, s: score(clean, i) }; })
            .filter(function (x) { return x.s >= 2; })
            .sort(function (x, y) { return y.s - x.s; });
        var intent = ranked.length ? ranked[0].i : null;
        var extra = '';
        if (intent) {
            // A question often covers a service and a price or a timeline at the
            // same time. Answer the main one fully, then add one compact line for
            // the other so nothing asked is left out.
            var topService = ranked.filter(function (x) { return SERVICEISH[x.i.id]; })[0];
            var topMod = ranked.filter(function (x) { return MODIFIER[x.i.id]; })[0];
            var other = null;
            if (SERVICEISH[intent.id] && topMod && topMod.i.id !== intent.id) other = topMod.i;
            else if (MODIFIER[intent.id] && topService && topService.i.id !== intent.id) other = topService.i;
            if (other && other.b_en) extra = lang === 'hi' ? other.b_hi : other.b_en;
        }
        if (intent) {
            // "price" while talking about excel should keep excel context, but the
            // pricing answer is complete on its own, so no special casing needed.
            answerIntent(intent, extra);
            return;
        }

        addTyping();
        setTimeout(function () {
            killTyping();
            addMsg('bot', t(
                'I did not catch that exactly. I can help with services, prices, timelines, samples and quotes.<br><br>Try: "Excel dashboard price", "show portfolio", "how long for a PDF", or tap a button below. For anything else, ' + a(L.whatsapp, 'WhatsApp the team') + ' or ' + a(L.email, 'email us') + '.',
                'ये ठीक से समझ नहीं आया. मैं service, कीमत, timeline, sample और quote में मदद कर सकता हूँ.<br><br>जैसे लिखिए: "Excel dashboard की कीमत", "portfolio दिखाओ", "PDF में कितना समय", या नीचे button दबाइए. बाकी किसी बात के लिए ' + a(L.whatsapp, 'WhatsApp कीजिए') + ' या ' + a(L.email, 'email कीजिए') + '.'
            ));
            setChips(['postJobBot', 'buildProfileBot', 'botHelp', 'services', 'pricing', 'human']);
        }, 360);
    }

    /* ------------------------------------------------------------- open/close */
    function openPanel() {
        panel.classList.add('open');
        $('#gc-badge').style.display = 'none';
        store('gc_seen', '1');
        setTimeout(function () { if (window.innerWidth > 480) input.focus(); }, 120);
        if (log.childElementCount === 0) {
            var saved = store('gc_hist');
            var restored = false;
            if (saved) {
                try {
                    var arr = JSON.parse(saved);
                    if (Array.isArray(arr) && arr.length) {
                        arr.forEach(function (m) { addMsg(m.who, m.html, { silent: true }); });
                        history = arr;
                        restored = true;
                    }
                } catch (e) { /* ignore */ }
            }
            if (!restored) {
                addMsg('bot', t(
                    'Hi! I am the Gahonsh assistant. I can answer questions, and I can also do tasks with you:<br><br>• *Check my profile* — score and missing details<br>• *Check my job post* — score and improvements (client)<br>• *Post a job* (client) — paste a brief or attach a file<br>• *Build or update your profile* (worker or client)<br>• *Upload a resume* (worker)<br>• *Submit a proposal* (worker)<br><br>Tap a button below, or just tell me what you need.',
                    'नमस्ते! मैं GAHONSH का assistant हूँ. सवालों के जवाब के साथ-साथ मैं काम भी कर सकता हूँ:<br><br>• *Profile check* — score और क्या कमी है<br>• *Job post check* — score और सुधार (client)<br>• *Job post करना* (client) — brief paste कीजिए या file attach कीजिए<br>• *Profile बनाना/अपडेट करना* (worker या client)<br>• *Resume upload* (worker)<br>• *Proposal भेजना* (worker)<br><br>नीचे button दबाइए, या सीधे बताइए क्या चाहिए.'
                ));
                setChips(['profileAudit', 'jobAudit', 'postJobBot', 'buildProfileBot', 'uploadResume', 'botHelp']);
                greetUser().catch(function () { /* keep the greeting visible */ });
            } else {
                setChips(['profileAudit', 'jobAudit', 'postJobBot', 'buildProfileBot', 'uploadResume', 'botHelp']);
                greetUser().catch(function () { /* refresh chips for a signed-in user */ });
            }
        }
    }

    function closePanel() {
        if (voiceSession && voiceSession.isActive()) cancelVoice();
        panel.classList.remove('open');
    }

    launch.addEventListener('click', function () {
        if (panel.classList.contains('open')) closePanel(); else openPanel();
    });
    $('#gc-close').addEventListener('click', closePanel);
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && panel.classList.contains('open')) closePanel();
    });

    /* ----------------------------------------------------------- voice input */
    var voiceSession = null;
    var voiceModulePromise = null;
    var voicePendingText = '';
    var voiceOriginalInput = '';
    var voiceStarting = false;
    var voiceLevelAt = 0;
    var voiceLang = store('gc_voice_lang') || defaultVoiceLang();

    function defaultVoiceLang() {
        if (lang === 'hi') return 'hi-IN';
        var nav = String((navigator && navigator.language) || 'en-IN');
        if (/^hi\b/i.test(nav)) return 'hi-IN';
        if (/^en\b/i.test(nav)) return 'en-IN';
        return nav;
    }

    function ensureVoiceModule() {
        if (window.GahonshVoice) return Promise.resolve(window.GahonshVoice);
        if (voiceModulePromise) return voiceModulePromise;
        voiceModulePromise = new Promise(function (resolve, reject) {
            var script = document.createElement('script');
            script.src = 'assets/js/voice-input.js?v=3';
            script.async = true;
            script.onload = function () {
                if (window.GahonshVoice) resolve(window.GahonshVoice);
                else { voiceModulePromise = null; reject(new Error('The voice module did not load.')); }
            };
            script.onerror = function () {
                voiceModulePromise = null;
                reject(new Error('The voice module could not load.'));
            };
            document.head.appendChild(script);
        });
        return voiceModulePromise;
    }

    function populateVoiceLanguages(V) {
        if (!voiceLangSelect || voiceLangSelect.options.length) return;
        V.LANGUAGES.forEach(function (item) {
            var option = document.createElement('option');
            option.value = item.code;
            option.textContent = item.label;
            voiceLangSelect.appendChild(option);
        });
        var known = V.LANGUAGES.some(function (item) { return item.code === voiceLang; });
        if (!known) voiceLang = 'en-IN';
        voiceLangSelect.value = voiceLang;
    }

    var VOICE_REASON = {
        no_audio: { en: 'No sound reached the microphone.', hi: 'माइक तक आवाज़ नहीं पहुँची.' },
        too_short: { en: 'The recording is too short. Speak for at least one second.', hi: 'रिकॉर्डिंग बहुत छोटी है. कम से कम एक सेकंड बोलिए.' },
        too_quiet: { en: 'The voice is too quiet. Move closer to the microphone.', hi: 'आवाज़ बहुत धीमी है. माइक के पास आइए.' },
        quiet: { en: 'The voice is a little quiet; check the text before using it.', hi: 'आवाज़ थोड़ी धीमी है; text इस्तेमाल करने से पहले जाँच लें.' },
        clipped: { en: 'The voice is too loud or clipped. Move back a little.', hi: 'आवाज़ बहुत तेज़ या clipped है. थोड़ा पीछे हटिए.' },
        choppy: { en: 'The recording is cut or choppy. Record again in one go.', hi: 'रिकॉर्डिंग कट रही है. एक बार में फिर बोलिए.' },
        gaps: { en: 'There are long gaps in the recording. Keep the sentence together.', hi: 'रिकॉर्डिंग में लंबे gap हैं. वाक्य एक साथ बोलिए.' },
        too_long: { en: 'The recording is longer than one minute. Use a shorter sentence.', hi: 'रिकॉर्डिंग एक मिनट से लंबी है. छोटा वाक्य बोलिए.' },
        no_speech: { en: 'No speech was recognised. Try again and speak clearly.', hi: 'कोई आवाज़ समझ नहीं आई. फिर बोलिए और साफ़ बोलिए.' },
        too_short_text: { en: 'Only a word or two was recognised. Add a little more detail.', hi: 'सिर्फ एक-दो शब्द मिले. थोड़ा और बताइए.' },
        too_long_text: { en: 'The text is long; review it before sending.', hi: 'Text लंबा है; भेजने से पहले जाँच लें.' },
        low_confidence: { en: 'The speech service was not confident. Record again or type it.', hi: 'Speech service को भरोसा नहीं था. फिर रिकॉर्ड कीजिए या लिखिए.' },
        uncertain: { en: 'Some words may be wrong. Check the text before sending.', hi: 'कुछ शब्द गलत हो सकते हैं. भेजने से पहले जाँच लें.' },
        unclear_speech: { en: 'The words are unclear. Speak slowly and closer to the microphone.', hi: 'शब्द साफ़ नहीं हैं. धीरे और माइक के पास बोलिए.' },
        unsupported_script: { en: 'The recognised script is not supported here. Type the text instead.', hi: 'यह script यहाँ support नहीं है. Text लिखिए.' }
    };

    function voiceReasonList(reasons) {
        return (reasons || []).map(function (code) {
            var copy = VOICE_REASON[code];
            return copy ? t(copy.en, copy.hi) : code;
        });
    }

    function voiceLevelLabel(level) {
        if (level === 'good') return t('good', 'अच्छी');
        if (level === 'fair') return t('check needed', 'जाँच ज़रूरी');
        return t('not usable', 'इस्तेमाल लायक नहीं');
    }

    function voiceVolumeLabel(metrics) {
        if (!metrics || !metrics.avgSpeechRms) return t('no sound', 'आवाज़ नहीं');
        if (metrics.avgSpeechRms < 0.02) return t('too quiet', 'बहुत धीमी');
        if (metrics.avgSpeechRms < 0.035) return t('quiet', 'धीमी');
        if (metrics.peakRms > 0.995 || metrics.clippingRatio > 0.08) return t('too loud', 'बहुत तेज़');
        return t('good', 'अच्छी');
    }

    function voiceErrorCopy(code) {
        if (!code) return '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
            return t('Microphone permission was blocked. Allow it in the browser and try again.', 'माइक की permission बंद है. Browser में allow करके फिर कोशिश कीजिए.');
        }
        if (code === 'audio-capture') return t('No microphone was found.', 'कोई माइक नहीं मिला.');
        if (code === 'speech-recognition-unavailable') {
            return t('This browser cannot transcribe speech. Try Chrome or Edge, or type the text.', 'यह browser आवाज़ को text नहीं बदल सकता. Chrome या Edge आज़माइए, या text लिखिए.');
        }
        if (code === 'no-speech') return t('No speech was heard. Check the selected language and speak after the mic starts.', 'आवाज़ नहीं मिली. चुनी हुई भाषा जाँचें और माइक शुरू होने के बाद बोलें.');
        if (code === 'network') return t('The browser speech service could not connect. Check your internet connection, allow Chrome/Edge speech services through VPN or firewall, then try again. You can also focus the message box and use Windows voice typing (Win + H).', 'Browser की speech service से connection नहीं हुआ. Internet जाँचें, VPN/Firewall में Chrome/Edge की speech service को अनुमति दें और फिर कोशिश करें. विकल्प के तौर पर message box में क्लिक करके Windows voice typing (Win + H) इस्तेमाल करें.');
        return t('Voice error: ', 'Voice error: ') + code;
    }

    function finishVoice(result) {
        micBtn.classList.remove('recording');
        micBtn.setAttribute('aria-pressed', 'false');
        voiceLangSelect.disabled = false;
        voiceStatus.textContent = t('Voice check ready', 'Voice check तैयार');
        var V = window.GahonshVoice;
        if (!V) return;
        var assessment = V.assessVoice(result);
        voicePendingText = assessment.text || '';
        var level = assessment.level;
        var html = '<div class="gc-voice-card"><b>' + t('Voice check', 'Voice check') + ': <span class="gc-voice-' + level + '">' + escapeHtml(voiceLevelLabel(level)) + '</span></b>';
        if (assessment.text) {
            html += '<div class="gc-voice-transcript">“' + escapeHtml(assessment.text) + '”</div>';
        }
        var reasons = voiceReasonList(assessment.reasons);
        if (result.error) {
            var errorCopy = voiceErrorCopy(result.error);
            if (errorCopy) reasons.push(errorCopy);
        }
        if (reasons.length) {
            html += '<div class="gc-voice-meta">' + reasons.map(escapeHtml).join('<br>') + '</div>';
        }
        var metrics = assessment.metrics || {};
        html += '<div class="gc-voice-meta">' + escapeHtml(
            t('Length', 'लंबाई') + ' ' + (metrics.durationSec || 0) + 's · ' +
            t('Volume', 'आवाज़') + ' ' + voiceVolumeLabel(metrics) + ' · ' +
            t('Cuts', 'कट') + ' ' + (metrics.cutCount || 0) + ' · ' +
            t('Confidence', 'भरोसा') + ' ' + (assessment.confidence ? Math.round(assessment.confidence * 100) + '%' : t('not reported', 'नहीं मिला'))
        ) + '</div>';
        html += '<div class="gc-voice-actions">' +
            '<button type="button" data-gc-voice="retry">' + t('Record again', 'फिर रिकॉर्ड') + '</button>' +
            (assessment.text ? '<button type="button" data-gc-voice="use">' + t('Use text', 'Text इस्तेमाल करें') + '</button>' : '') +
            '<button type="button" data-gc-voice="cancel">' + t('Cancel', 'रद्द') + '</button>' +
            '</div></div>';
        addMsg('bot', html);
        if (assessment.ok && assessment.text) {
            input.value = assessment.text;
            input.focus();
            voiceStatus.textContent = t('Text is in the box. Review it, then press Send.', 'Text box में है. जाँच करके Send दबाइए.');
        } else if (assessment.text) {
            voiceStatus.textContent = t('Check the text, or record again.', 'Text जाँचिए, या फिर रिकॉर्ड कीजिए.');
        } else {
            input.value = voiceOriginalInput;
            if (result.error) {
                var diagnostic = voiceErrorCopy(result.error);
                voiceStatus.textContent = diagnostic || t('Audio was captured, but speech-to-text returned no words. Check your browser speech service or use the keyboard microphone.', 'आवाज़ रिकॉर्ड हुई, लेकिन speech-to-text ने शब्द नहीं दिए. Browser की speech सेवा या keyboard microphone जाँचिए.');
            } else {
                voiceStatus.textContent = t('No words were returned. Check the selected language, try again, or type the message.', 'शब्द नहीं मिले. चुनी हुई भाषा जाँचिए, फिर कोशिश कीजिए या लिखिए.');
            }
        }
    }

    function cancelVoice() {
        if (voiceSession) {
            try { voiceSession.cancel(); } catch (e) { /* ignore */ }
            voiceSession = null;
        }
        voicePendingText = '';
        micBtn.classList.remove('recording');
        micBtn.setAttribute('aria-pressed', 'false');
        voiceLangSelect.disabled = false;
        voiceStatus.textContent = '';
        voiceBar.classList.remove('open');
    }

    async function startVoice() {
        if (voiceSession && voiceSession.isActive()) {
            voiceSession.stop();
            return;
        }
        if (voiceStarting) return;
        voiceStarting = true;
        try {
            var V = await ensureVoiceModule();
            populateVoiceLanguages(V);
            voiceBar.classList.add('open');
            if (!V.isSupported()) {
                addMsg('bot', t('Voice input needs microphone support. This browser cannot record audio; please type instead.',
                    'Voice input के लिए microphone support चाहिए. यह browser audio record नहीं कर सकता; text लिखिए.'));
                return;
            }
            if (!V.canTranscribe()) {
                addMsg('bot', t('This browser can record but cannot turn speech into text. Use Chrome or Edge, or type the message.',
                    'यह browser record कर सकता है पर आवाज़ को text नहीं बदल सकता. Chrome या Edge इस्तेमाल कीजिए, या message लिखिए.'));
                return;
            }
            voicePendingText = '';
            voiceOriginalInput = input.value;
            micBtn.classList.add('recording');
            micBtn.setAttribute('aria-pressed', 'true');
            voiceLangSelect.disabled = true;
            voiceStatus.textContent = t('Listening… speak now', 'सुन रहा हूँ… बोलिए');
            voiceSession = V.createSession({
                lang: voiceLang,
                onStart: function (info) {
                    var maxSec = info.maxSeconds || 15;
                    voiceStatus.textContent = t('Recording in ' + V.languageLabel(info.locale) + ' — up to ' + maxSec + 's…', V.languageLabel(info.locale) + ' में recording — अधिकतम ' + maxSec + ' सेकंड…');
                },
                onLevel: function (level) {
                    if (!voiceSession || !voiceSession.isActive()) return;
                    if (Date.now() - voiceLevelAt < 400) return;
                    voiceLevelAt = Date.now();
                    voiceStatus.textContent = t('Recording… ', 'recording… ') + (level.remaining != null ? level.remaining + 's left · ' : '') +
                        (level.rms < 0.012 ? t('too quiet', 'बहुत धीमी') : level.rms > 0.98 ? t('too loud', 'बहुत तेज़') : t('good level', 'आवाज़ ठीक'));
                },
                onInterim: function (info) {
                    if (!voiceSession || !voiceSession.isActive()) return;
                    var liveText = String(info.text || '').trim();
                    if (liveText) {
                        input.value = liveText;
                        try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* unsupported input type */ }
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        voiceStatus.textContent = t('Typing: ', 'लिख रहा है: ') + liveText.slice(0, 70);
                    } else {
                        voiceStatus.textContent = t('Listening… speak now', 'सुन रहा हूँ… बोलिए');
                    }
                },
                onResult: finishVoice,
                onCancel: function () {
                    micBtn.classList.remove('recording');
                    micBtn.setAttribute('aria-pressed', 'false');
                    voiceLangSelect.disabled = false;
                    voiceStatus.textContent = '';
                }
            });
            await voiceSession.start();
        } catch (err) {
            micBtn.classList.remove('recording');
            micBtn.setAttribute('aria-pressed', 'false');
            voiceLangSelect.disabled = false;
            voiceStatus.textContent = '';
            addMsg('bot', t('The microphone could not start: ' + escapeHtml(err.message || 'unknown error') + '<br>Check browser permission, or type the message.',
                'माइक शुरू नहीं हो सका: ' + escapeHtml(err.message || 'unknown error') + '<br>Browser permission जाँचिए, या message लिखिए.'));
        } finally {
            voiceStarting = false;
        }
    }

    micBtn.addEventListener('click', function () { startVoice(); });
    voiceLangSelect.addEventListener('change', function () {
        voiceLang = voiceLangSelect.value;
        store('gc_voice_lang', voiceLang);
        voiceStatus.textContent = t('Voice language: ', 'Voice भाषा: ') + (window.GahonshVoice ? window.GahonshVoice.languageLabel(voiceLang) : voiceLang);
        if (voiceSession && voiceSession.isActive()) voiceSession.cancel();
    });
    log.addEventListener('click', function (event) {
        var button = event.target && event.target.closest ? event.target.closest('[data-gc-voice]') : null;
        if (!button) return;
        var action = button.getAttribute('data-gc-voice');
        if (action === 'retry') { startVoice(); return; }
        if (action === 'cancel') { cancelVoice(); return; }
        if (action === 'use' && voicePendingText) {
            input.value = voicePendingText;
            input.focus();
            voiceStatus.textContent = t('Text is in the box. Review it, then press Send.', 'Text box में है. जाँच करके Send दबाइए.');
        }
    });

    function send() {
        if (voiceSession && voiceSession.isActive()) cancelVoice();
        var v = input.value.trim();
        if (!v) return;
        addMsg('me', escapeHtml(v));
        input.value = '';
        respond(v);
    }

    input.addEventListener('pointerdown', function () { if (document.activeElement !== input) input.focus(); });
    sendBtn.addEventListener('click', send);
    input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); send(); }
    });
    fileBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
        var picked = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (picked) {
            handleBriefFile(picked).catch(function (err) {
                addMsg('bot', t('I could not use that file: ' + escapeHtml(err.message || 'unknown error'),
                    'वो file इस्तेमाल नहीं कर सका: ' + escapeHtml(err.message || 'unknown error')));
            });
        }
    });

    // Draw attention once for a new visitor, without stealing focus.
    if (store('gc_seen') !== '1') {
        setTimeout(function () {
            if (!panel.classList.contains('open')) $('#gc-badge').style.display = 'flex';
        }, 6000);
    }

    // Profile and job audits put private details in the chat log. Clear the
    // log and its localStorage copy when the account signs out or changes, so
    // a shared browser does not show the previous user's data.
    var chatUserId = null;

    function clearPrivateChat(messageEn, messageHi) {
        chatEpoch += 1;
        task = null;
        pendingTask = null;
        pendingTaskOptions = null;
        pendingJobFile = null;
        cancelVoice();
        jobPicker = null;
        lastProfileAudit = null;
        lastJobAudit = null;
        greetedUserId = null;
        flow = { step: 'idle', name: '', email: '', project: '' };
        history = [];
        store('gc_hist', '[]');
        log.innerHTML = '';
        addMsg('bot', t(messageEn, messageHi));
        setChips();
    }

    function watchPrivateChatAuth() {
        if (!window.GahonshDB || !window.GahonshDB.Auth) return;
        var auth = window.GahonshDB.Auth;
        if (typeof auth.getCurrentUser === 'function') {
            try {
                Promise.resolve(auth.getCurrentUser()).then(function (user) {
                    if (user && user.id) chatUserId = user.id;
                }).catch(function () {});
            } catch (e) { /* auth state is optional */ }
        }
        if (typeof auth.onAuthStateChange !== 'function') return;
        try {
            var sub = auth.onAuthStateChange(function (event, sessionOrUser, maybeUser) {
                var user = maybeUser || (sessionOrUser && sessionOrUser.user) || sessionOrUser || null;
                var userId = user && user.id ? user.id : null;
                if (event === 'SIGNED_OUT') {
                    // A guest has no private chat to clear. Only clear when a
                    // signed-in user was active in this tab.
                    if (!chatUserId) return;
                    chatUserId = null;
                    clearPrivateChat(
                        'You are signed out. The previous chat was cleared. Ask me anything, or sign in to check your profile.',
                        'आप sign out हैं. पिछली chat clear कर दी गई. कुछ भी पूछिए, या profile check करने के लिए sign in कीजिए.'
                    );
                    return;
                }
                if (event === 'SIGNED_IN' && chatUserId && userId && chatUserId !== userId) {
                    clearPrivateChat(
                        'Signed in with a different account. The previous chat was cleared.',
                        'दूसरे account से sign in हुए. पिछली chat clear कर दी गई.'
                    );
                }
                if (userId) chatUserId = userId;
                // If the visitor signs in while the chat is open, refresh the
                // role-specific chips. Do not disturb a running task, a pending
                // task's Continue chip, a job picker, or a quote form.
                if (event === 'SIGNED_IN' && !task && !jobPicker && !pendingTask &&
                    flow.step === 'idle' && panel.classList.contains('open')) {
                    greetUser().catch(function () {});
                }
            });
            if (sub && typeof sub.catch === 'function') sub.catch(function () {});
        } catch (e) { /* auth state is optional */ }
    }

    watchPrivateChatAuth();

    // Public opener so page buttons and links can start a conversation.
    window.openGahonshChat = openPanel;
    document.addEventListener('click', function (e) {
        var trigger = e.target.closest ? e.target.closest('[data-gahonsh-chat]') : null;
        if (trigger) {
            e.preventDefault();
            openPanel();
        }
    });

    // Optional deep link: any page can open the chat with ?chat=1 or #chat
    try {
        if (/[?&]chat=1/.test(location.search) || location.hash === '#chat') {
            openPanel();
        }
    } catch (e) { /* ignore */ }
})();
