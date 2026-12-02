/* Report a suspicious project, or raise a dispute, from the page itself.
 *
 * Why a script and not just a link: a report that only opens an email client
 * gets lost. This writes a real row first (job_reports when the migration is
 * applied, otherwise the contact_messages table the owner dashboard already
 * reads) and only then shows the confirmation, so the reporter never believes
 * something was sent that was not.
 */
(function () {
  'use strict';
  if (window.__gahonshReportLoaded) return;
  window.__gahonshReportLoaded = true;

  var CFG = window.GAHONSH_CONFIG || {};
  var URL_ = CFG.SUPABASE_URL || window.GAHONSH_PRODUCTION_URL || '';
  var KEY = CFG.SUPABASE_ANON_KEY || window.GAHONSH_PUBLISHABLE_KEY || '';

  function jobId() {
    var p = new URLSearchParams(location.search);
    return p.get('id') || p.get('job') || '';
  }

  function post(table, payload) {
    return fetch(URL_ + '/rest/v1/' + table, {
      method: 'POST',
      headers: {
        apikey: KEY,
        Authorization: 'Bearer ' + KEY,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(payload)
    });
  }

  async function send(kind, reason) {
    var id = jobId();
    var email = (window.GAHONSH_USER_EMAIL || '').trim();
    if (kind === 'job-report') {
      // The marketplace service validates the report and writes the same row
      // the admin Reports tab reads. It also works on the offline engine, so a
      // report is never lost just because the live project is unreachable.
      if (window.GahonshDB && window.GahonshDB.Reports && typeof window.GahonshDB.Reports.create === 'function') {
        try {
          await window.GahonshDB.Reports.create({ jobId: id, reason: reason, email: email || null });
          return { ok: true, via: 'job_reports' };
        } catch (err) {
          console.warn('[GahonshReport] job_reports write failed:', err && err.message);
        }
      }
      var direct = await post('job_reports', { job_id: id, reason: reason, reporter_email: email || null });
      if (direct.ok) return { ok: true, via: 'job_reports' };
    }
    // Fallback that works on the current schema: the owner dashboard already
    // lists contact_messages, and every insert there emails the owner.
    var fb = await post('contact_messages', {
      name: email ? email.split('@')[0] : 'Anonymous visitor',
      email: email || 'no-reply@gahonsh.local',
      service: kind === 'job-report' ? 'Project report' : 'Dispute raised',
      budget: 'n/a',
      message: '[' + kind + '] project ' + (id || '(no id)') + ': ' + reason,
      source: kind
    });
    return { ok: fb.ok, via: 'contact_messages', detail: fb.ok ? '' : (await fb.text()).slice(0, 160) };
  }

  function dialog(kind) {
    var title = kind === 'job-report' ? 'Report this project' : 'Raise a dispute';
    var hint = kind === 'job-report'
      ? 'Tell us what looks wrong: asks for money upfront, off-platform payment, fake client, copied text, or a budget that cannot buy the work.'
      : 'Describe what went wrong with the delivery or the payment. Both sides of the contract can raise this.';
    var back = document.createElement('div');
    back.style.cssText = 'position:fixed;inset:0;background:rgba(4,8,16,.72);z-index:9999;display:grid;place-items:center;padding:18px';
    back.innerHTML = '' +
      '<div style="background:#121a2b;border:1px solid #24304a;border-radius:14px;max-width:520px;width:100%;padding:20px;color:#e8eefc;font:15px/1.55 system-ui,sans-serif">' +
      '<h3 style="margin:0 0 6px;font-size:1.15rem">' + title + '</h3>' +
      '<p style="margin:0 0 10px;color:#93a4c4;font-size:13.5px">' + hint + '</p>' +
      '<textarea id="ri-reason" rows="5" style="width:100%;background:#0d1526;border:1px solid #24304a;border-radius:10px;color:#e8eefc;padding:10px;font:inherit" placeholder="At least 10 characters"></textarea>' +
      '<input id="ri-email" type="email" placeholder="Your email (optional, so we can reply)" style="width:100%;margin-top:10px;background:#0d1526;border:1px solid #24304a;border-radius:10px;color:#e8eefc;padding:10px;font:inherit">' +
      '<p id="ri-status" style="font-size:13px;min-height:18px;margin:10px 0 0"></p>' +
      '<div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">' +
      '<button id="ri-cancel" style="background:transparent;border:1px solid #24304a;color:#e8eefc;border-radius:10px;padding:10px 14px;cursor:pointer">Cancel</button>' +
      '<button id="ri-send" style="background:#22d3ee;color:#04202a;font-weight:700;border:0;border-radius:10px;padding:10px 16px;cursor:pointer">Send</button>' +
      '</div></div>';
    document.body.appendChild(back);
    var status = back.querySelector('#ri-status');
    back.querySelector('#ri-cancel').onclick = function () { back.remove(); };
    back.querySelector('#ri-send').onclick = async function () {
      var reason = back.querySelector('#ri-reason').value.trim();
      var email = back.querySelector('#ri-email').value.trim();
      if (reason.length < 10) { status.textContent = 'Please write at least 10 characters.'; status.style.color = '#f87171'; return; }
      if (email) window.GAHONSH_USER_EMAIL = email;
      this.disabled = true;
      status.style.color = '#93a4c4';
      status.textContent = 'Sending…';
      try {
        var res = await send(kind, reason);
        if (res.ok) {
          status.style.color = '#34d399';
          status.textContent = 'Received. This is logged and the owner is notified.';
          setTimeout(function () { back.remove(); }, 1400);
        } else {
          status.style.color = '#f87171';
          status.textContent = 'Could not save the report (' + (res.detail || 'network error') + '). Please email gahonsh@gmail.com.';
          this.disabled = false;
        }
      } catch (e) {
        status.style.color = '#f87171';
        status.textContent = 'Could not reach the server. Please email gahonsh@gmail.com.';
        this.disabled = false;
      }
    };
  }

  window.GahonshReport = { open: dialog };
})();
