/* GAHONSH marketplace trust layer: star ratings, reviews and contract messaging.
   Loaded on find-talent.html, marketplace-dashboard.html and messages.html.
   Uses the existing Supabase client from supabase-client.js (window.GahonshDB). */
(function () {
  'use strict';
  var cache = null;

  // The rating text and the review modal used to carry literal colours, so a
  // reader who picked light mode got a dark modal and #C9922E stars at 2.8:1 on
  // white. The styles live here with a light-mode variant of each literal.
  var STYLE_ID = 'mt-style';
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.mt-rating[data-mt-styled]{display:inline-block;font-size:0.78rem;letter-spacing:0.02em;color:#C9922E;margin-top:2px;}',
      'body.light-mode .mt-rating[data-mt-styled]{color:#8a5a00;}',
      '.mt-modal{position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;}',
      '.mt-modal-card{background:#12181f;border:1px solid #26333f;border-radius:14px;max-width:420px;width:100%;padding:20px;color:#e6edf3;font-family:inherit;}',
      'body.light-mode .mt-modal-card{background:#ffffff;border-color:rgba(15,23,42,0.15);color:#0f172a;}',
      '.mt-modal-card h3{margin:0 0 4px;font-size:1.05rem;}',
      '.mt-modal-card p.mt-hint{margin:0 0 12px;font-size:0.85rem;opacity:0.75;}',
      '.mt-star-pick{font-size:1.6rem;letter-spacing:0.15em;cursor:pointer;color:#C9922E;margin-bottom:12px;}',
      'body.light-mode .mt-star-pick{color:#8a5a00;}',
      '.mt-modal-card textarea{width:100%;background:#0b1117;color:#e6edf3;border:1px solid #26333f;border-radius:8px;padding:10px;font-family:inherit;}',
      'body.light-mode .mt-modal-card textarea{background:#f8fafc;color:#0f172a;border-color:rgba(15,23,42,0.2);}',
      '.mt-modal-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;}',
      '.mt-modal-card .mt-cancel{background:transparent;color:#9fb0bf;border:1px solid #26333f;border-radius:8px;padding:8px 14px;cursor:pointer;}',
      'body.light-mode .mt-modal-card .mt-cancel{color:#475569;border-color:rgba(15,23,42,0.2);}',
      '.mt-modal-card .mt-save{background:#12776A;color:#fff;border:0;border-radius:8px;padding:8px 16px;cursor:pointer;font-weight:700;}'
    ].join('\n');
    document.head.appendChild(style);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectStyle);
  } else {
    injectStyle();
  }

  function client() {
    return (window.GahonshDB && window.GahonshDB.getClient) ? window.GahonshDB.getClient() : Promise.resolve(null);
  }

  function starText(avg, count, score) {
    // The success score is the completion rate mixed with the rating (see the
    // worker_ratings table). It is null until a member has history, so a new
    // profile reads "New" rather than "0%".
    var hasScore = score !== null && score !== undefined && isFinite(Number(score));
    var suffix = hasScore ? ' · ' + Math.round(Number(score)) + '% success' : '';
    if (!count) return (hasScore ? Math.round(Number(score)) + '% success' : 'New');
    var full = Math.round(avg);
    return '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full) + ' ' + avg.toFixed(1) + ' (' + count + ')' + suffix;
  }

  async function loadRatings() {
    if (cache) return cache;
    var c = await client();
    cache = {};
    if (!c) return cache;
    var res = await c.from('worker_ratings').select('reviewee_id,avg_rating,review_count,success_score');
    if (!res.error && res.data) {
      res.data.forEach(function (r) { cache[r.reviewee_id] = r; });
    }
    return cache;
  }

  var painting = false;

  async function paintRatings() {
    if (window.__GAHONSH_STUDIO_PREVIEW__) return;
    // Only the dedicated placeholder is painted. The same data-rating-uid
    // attribute also sits on the parent card for styling, so selecting every
    // match would overwrite the whole card with the star text.
    var nodes = document.querySelectorAll('.mt-rating[data-rating-uid]');
    if (!nodes.length || painting) return;
    painting = true;
    try {
      var map = await loadRatings();
      nodes.forEach(function (el) {
        var uid = el.getAttribute('data-rating-uid');
        var r = map[uid];
        var text = r ? starText(Number(r.avg_rating), Number(r.review_count), r.success_score) : 'New';
        var title = r ? (r.review_count + ' reviews') : 'No reviews yet';
        // Write only when the value actually changes. Assigning textContent
        // always replaces the text node, which the MutationObserver below
        // would read as a new change and re-enter this function forever.
        if (el.textContent !== text) el.textContent = text;
        if (el.title !== title) el.title = title;
        if (!el.hasAttribute('data-mt-styled')) {
          el.classList.add('mt-rating');
          el.setAttribute('data-mt-styled', '');
        }
      });
    } finally {
      painting = false;
    }
  }

  function modal(html) {
    var m = document.createElement('div');
    m.className = 'mt-modal';
    m.innerHTML = html;
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    document.body.appendChild(m);
    return m;
  }

  async function openReview(contractId, revieweeId, jobId) {
    // Reviews go through the shared service so the same rules apply against
    // Supabase and against the offline engine. The reviewee is derived from
    // the contract server-side; the argument is kept for callers only.
    if (!window.GahonshDB || !window.GahonshDB.Reviews) return;
    var current = window.GahonshAuthUI && window.GahonshAuthUI.getCurrentUser
      ? window.GahonshAuthUI.getCurrentUser() : null;
    if (!current) { alert('Please sign in to leave a review.'); return; }
    void revieweeId;
    void jobId;
    var m = modal(
      '<div class="mt-modal-card">' +
      '<h3>Leave a review</h3>' +
      '<p class="mt-hint">How did this engagement go?</p>' +
      '<div id="mt-stars" class="mt-star-pick">☆☆☆☆☆</div>' +
      '<textarea id="mt-comment" rows="3" placeholder="What went well? (optional)"></textarea>' +
      '<div class="mt-modal-actions">' +
      '<button id="mt-cancel" class="mt-cancel" type="button">Cancel</button>' +
      '<button id="mt-save" class="mt-save" type="button">Submit</button>' +
      '</div></div>'
    );
    var rating = 0;
    var stars = m.querySelector('#mt-stars');
    stars.addEventListener('click', function (e) {
      var rect = stars.getBoundingClientRect();
      var idx = Math.ceil((e.clientX - rect.left) / (rect.width / 5));
      rating = Math.min(5, Math.max(1, idx));
      stars.textContent = '★★★★★'.slice(0, rating) + '☆☆☆☆☆'.slice(0, 5 - rating);
    });
    m.querySelector('#mt-cancel').onclick = function () { m.remove(); };
    m.querySelector('#mt-save').onclick = async function () {
      if (!rating) { alert('Please pick a star rating.'); return; }
      try {
        await window.GahonshDB.Reviews.create({
          contractId: contractId,
          rating: rating,
          comment: (m.querySelector('#mt-comment').value || '').trim()
        });
        alert('Thank you, your review is live.');
        m.remove();
        cache = null;
        paintRatings();
      } catch (err) {
        alert('Could not save the review: ' + (err && err.message ? err.message : 'please try again.'));
      }
    };
  }

  // The portal owns the review form (it knows whether the contract is completed
  // and whether this member has already reviewed), so this layer only adds the
  // message shortcut. A second review button here would let a member review an
  // active contract and hit the unique constraint with a raw error.
  function decorateContracts() {
    document.querySelectorAll('[data-contract-id]').forEach(function (card) {
      if (card.querySelector('.mt-actions')) return;
      var cid = card.getAttribute('data-contract-id');
      var bar = document.createElement('div');
      bar.className = 'mt-actions';
      bar.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap;margin-top:12px;';
      bar.innerHTML =
        '<a class="mt-msg-link" href="messages.html?contract=' + encodeURIComponent(cid) + '">Message</a>';
      card.appendChild(bar);
    });
  }

  function boot() {
    if (window.__GAHONSH_STUDIO_PREVIEW__) return;
    paintRatings();
    decorateContracts();
    var target = document.querySelector('#tabListingsContainer') || document.body;
    if (window.MutationObserver && target) {
      new MutationObserver(function () {
        paintRatings();
        decorateContracts();
      }).observe(target, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.GahonshTrust = { paintRatings: paintRatings, openReview: openReview };
})();
