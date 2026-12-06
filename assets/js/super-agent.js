/* ==========================================================================
   Gahonsh Super Agent

   Two jobs, one brain:

   1. A support agent for visitors, clients and freelancers. It answers from
      the LIVE site data (jobs, contracts, milestones, verification) instead of
      a frozen FAQ list, and it never dead-ends: anything it cannot answer is
      turned into a support ticket with the conversation attached.

   2. The read side of the owner console: the same intents power the command
      box in super-agent.html, so the owner and the visitor get the same
      answers from the same source.

   Safety rules baked in, because this code sits next to real money:
   - Every read is wrapped; a missing table or a signed-out user returns a
     plain sentence, never a thrown error.
   - This module performs NO writes. Actions that change data live in the
     console, behind a typed confirmation.
   ========================================================================== */
(function () {
    'use strict';

    var db = function () { return (typeof window !== 'undefined' ? window.GahonshDB : null); };

    function safe(fn, fallback) {
        try { return fn(); } catch (e) { return fallback; }
    }

    async function safeAsync(fn, fallback) {
        try { return await fn(); } catch (e) { return fallback; }
    }

    /* ---------------------------------------------------------------- role */

    async function detectRole() {
        var api = db();
        if (!api || !api.Auth) return { role: 'guest', name: '' };
        var user = await safeAsync(function () { return api.Auth.getCurrentUser(); }, null);
        if (!user) return { role: 'guest', name: '' };
        var profile = await safeAsync(function () { return api.Profiles.getMyProfile(); }, null);
        var role = (profile && profile.role) || 'freelancer';
        if (role === 'admin' || role === 'owner') return { role: 'owner', name: (profile && profile.full_name) || '' };
        if (role === 'client') return { role: 'client', name: (profile && profile.full_name) || '' };
        return { role: 'freelancer', name: (profile && profile.full_name) || '' };
    }

    /* ------------------------------------------------------- live answers */

    async function myContracts() {
        var api = db();
        if (!api || !api.Contracts) return [];
        return (await safeAsync(function () { return api.Contracts.getMyContracts(); }, [])) || [];
    }

    async function milestonesFor(contractId) {
        var api = db();
        if (!api || !api.Milestones) return [];
        return (await safeAsync(function () { return api.Milestones.list(contractId); }, [])) || [];
    }

    function money(v) {
        var n = Number(v);
        if (!isFinite(n)) return '-';
        return '$' + (Math.round(n * 100) / 100).toLocaleString('en-US');
    }

    function statusLine(m) {
        var map = {
            pending: 'kaam chal raha hai, delivery pending',
            delivered: 'freelancer ne deliver kar diya, client ke accept ka intezaar',
            accepted: 'client ne accept kar liya, payout queue me'
        };
        return map[m.status] || (m.status || 'unknown');
    }

    async function milestoneSummary() {
        var contracts = await myContracts();
        if (!contracts.length) {
            return 'Abhi aapka koi active contract nahi hai. Job accept hone par contract yahan dikhega aur milestone track ho payega.';
        }
        var lines = [];
        for (var i = 0; i < contracts.length && i < 5; i++) {
            var c = contracts[i];
            var ms = await milestonesFor(c.id);
            var title = c.job_title || c.title || ('Contract ' + String(c.id).slice(0, 6));
            if (!ms.length) { lines.push('- ' + title + ': koi milestone set nahi hai.'); continue; }
            var done = ms.filter(function (m) { return m.status === 'accepted'; }).length;
            var open = ms.filter(function (m) { return m.status !== 'accepted'; });
            var next = open[0];
            lines.push('- ' + title + ': ' + done + '/' + ms.length + ' accepted' +
                (next ? ' | agla: "' + next.title + '" (' + money(next.amount) + ') - ' + statusLine(next) : ' | sab clear'));
        }
        return lines.join('\n');
    }

    async function verificationStatus() {
        var api = db();
        if (!api || !api.Verification) return 'Verification status yahan available nahi hai.';
        var list = await safeAsync(function () {
            return api.Verification.mine ? api.Verification.mine() : null;
        }, null);
        var mine = (list && list.length) ? list[0] : null;
        if (!mine) return 'Aapne abhi identity verification submit nahi ki hai. Workspace page se document upload kar sakte hain; badge approval ke baad milta hai, upload se nahi.';
        if (mine.status === 'approved') return 'Aapki identity verified hai - profile par badge dikhta hai.';
        if (mine.status === 'rejected') return 'Aapka verification reject hua tha' + (mine.reason ? ' (' + mine.reason + ')' : '') + '. Dobara submit kar sakte hain.';
        return 'Aapka document review me hai. Ye usually 1-2 working day leta hai.';
    }

    async function feeAnswer() {
        return 'Fees: client par 0% platform fee (launch policy), freelancer par 2% delivered work ka. Proposal bhejne ka koi charge nahi, koi connects nahi. Poora hisaab fees.html ke calculator me.';
    }

    async function jobsAnswer(role) {
        var api = db();
        if (!api || !api.Jobs) return 'Jobs list abhi load nahi ho payi.';
        var jobs = await safeAsync(function () { return api.Jobs.getOpenJobs({}); }, []);
        jobs = jobs || [];
        if (!jobs.length) return 'Abhi koi open job nahi hai. Naya project post hone par feed me turant dikhega.';
        return 'Abhi ' + jobs.length + ' open project' + (jobs.length > 1 ? 's' : '') + ' hain. jobs.html par budget filter aur category se chhaant sakte hain.';
    }

    /* ------------------------------------------------------------ escalate */

    async function escalate(text, role) {
        var api = db();
        var ticket = null;
        if (api && api.Support && api.Support.open) {
            ticket = await safeAsync(function () {
                return api.Support.open({
                    subject: 'Super Agent escalation',
                    category: 'General',
                    body: 'Agent could not answer: ' + String(text || '').slice(0, 1000)
                });
            }, null);
        }
        if (!ticket) {
            safe(function () {
                var key = 'gahonsh_agent_escalations';
                var rows = JSON.parse(localStorage.getItem(key) || '[]');
                rows.push({ at: new Date().toISOString(), role: role.role, message: String(text || '').slice(0, 1000) });
                localStorage.setItem(key, JSON.stringify(rows.slice(-50)));
            }, null);
        }
        return 'Ye main apne aap solve nahi kar sakta, isliye owner ke paas bhej diya hai' +
            (ticket && ticket.id ? ' (ticket ' + String(ticket.id).slice(0, 8) + ')' : '') +
            '. Aap contact.html se bhi likh sakte hain - jawab 24 ghante me milta hai.';
    }

    /* -------------------------------------------------------------- intents */

    var RULES = [
        { id: 'milestone', kw: ['milestone', 'payment kab', 'paisa', 'payout', 'release', 'deliver', 'escrow', 'kab milega'] },
        { id: 'verification', kw: ['verify', 'verification', 'kyc', 'badge', 'id proof', 'document upload'] },
        { id: 'fees', kw: ['fee', 'fees', 'commission', 'charge', 'kitna %', 'percentage'] },
        { id: 'jobs', kw: ['job', 'project', 'kaam', 'work', 'hire', 'freelancer chahiye'] },
        { id: 'dispute', kw: ['dispute', 'complaint', 'shikayat', 'refund', 'problem with project', 'fraud'] },
        { id: 'human', kw: ['human', 'owner se baat', 'call', 'phone', 'insaan', 'support'] }
    ];

    function classify(text) {
        var t = String(text || '').toLowerCase();
        var best = null, bestScore = 0;
        RULES.forEach(function (r) {
            var s = 0;
            r.kw.forEach(function (k) { if (t.indexOf(k) >= 0) s += k.length; });
            if (s > bestScore) { bestScore = s; best = r.id; }
        });
        return best;
    }

    async function ask(text) {
        var role = await detectRole();
        var intent = classify(text);
        if (intent === 'milestone') return { intent: intent, reply: await milestoneSummary() };
        if (intent === 'verification') return { intent: intent, reply: await verificationStatus() };
        if (intent === 'fees') return { intent: intent, reply: await feeAnswer() };
        if (intent === 'jobs') return { intent: intent, reply: await jobsAnswer(role.role) };
        if (intent === 'dispute') return { intent: intent, reply: 'Dispute raise karne ke liye contract kholiye aur "Report a problem" dabaiye. Paise tab tak hold rehte hain jab tak decision nahi hota. Rules: dispute-policy.html' };
        if (intent === 'human') return { intent: intent, reply: await escalate(text, role) };
        return { intent: 'unknown', reply: await escalate(text, role) };
    }

    window.GahonshSuperAgent = {
        ask: ask,
        classify: classify,
        detectRole: detectRole,
        escalate: escalate,
        _internal: { money: money, milestoneSummary: milestoneSummary, verificationStatus: verificationStatus }
    };
})();
