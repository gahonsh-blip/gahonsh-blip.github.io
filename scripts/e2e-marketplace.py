"""End-to-end marketplace test: client posts, worker delivers, client downloads.

Run:  python3 scripts/e2e-marketplace.py
It creates two throwaway accounts, walks the whole flow and prints PASS/FAIL per
step. Run it after any change to jobs, proposals, contracts, storage or RLS.

KNOWN BLOCKER (measured 4 Dec 2026): step 1 and 2 fail with
  429 over_email_send_rate_limit
because the project still uses Supabase's built-in mailer, which allows only a
handful of signups per hour. Until custom SMTP is configured (or confirmations
are turned off), new visitors cannot register at all, so this test cannot pass.
Fix in the Supabase dashboard: Authentication -> Emails -> SMTP settings, or
Authentication -> Providers -> Email -> disable "Confirm email".
"""

URL = "https://evdpmombgymthzqegqwr.supabase.co"
KEY = "sb_publishable_2r2qEViIYoChRsXGFvpGqg__PeH8GFy"

def call(method, path, body=None, token=None, headers=None, raw=False):
    h = {"apikey": KEY, "Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if headers: h.update(headers)
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            txt = r.read().decode()
            return r.status, (txt if raw else (json.loads(txt) if txt.strip() else None))
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]
    except Exception as e:
        return 0, str(e)[:200]

ts = int(time.time())
results = []

def step(name, ok, detail=""):
    results.append((name, ok, str(detail)[:180]))
    print(("PASS " if ok else "FAIL ") + name + ("  -> " + str(detail)[:180] if detail else ""))

# 1. signup client
st, res = call("POST", "/auth/v1/signup", {"email": f"e2eclient{ts}@gahonsh.test", "password": "TestPass!" + str(ts)})
ctok = res.get("access_token") if isinstance(res, dict) else None
cuid = res.get("user", {}).get("id") if isinstance(res, dict) else None
step("1 client signup", bool(ctok), st)

st, res = call("POST", "/auth/v1/signup", {"email": f"e2eworker{ts}@gahonsh.test", "password": "TestPass!" + str(ts)})
wtok = res.get("access_token") if isinstance(res, dict) else None
wuid = res.get("user", {}).get("id") if isinstance(res, dict) else None
step("2 worker signup", bool(wtok), st)

if not (ctok and wtok):
    print("ABORT: no session"); raise SystemExit

# 3. client posts a job
st, job = call("POST", "/rest/v1/jobs", {
    "client_id": cuid, "title": "Fix a small Excel formula and format a table",
    "description": "One workbook, one broken SUMIFS formula and a table to format. Deliver the fixed file.",
    "category": "Excel Automation", "job_type": "fixed", "budget_min": 25, "budget_max": 25,
    "experience_level": "entry", "estimated_duration": "Less than 1 month", "status": "open"
}, token=ctok, headers={"Prefer": "return=representation"})
job_id = job[0]["id"] if isinstance(job, list) and job else None
step("3 client posts job", bool(job_id), st if not job_id else job_id)

# 4. worker proposes
st, prop = call("POST", "/rest/v1/proposals", {
    "job_id": job_id, "freelancer_id": wuid,
    "cover_letter": "I can fix the SUMIFS and format the table today.", "bid_amount": 25, "delivery_time_days": 1
}, token=wtok, headers={"Prefer": "return=representation"})
prop_id = prop[0]["id"] if isinstance(prop, list) and prop else None
step("4 worker proposes", bool(prop_id), st if not prop_id else prop_id)

# 5. client accepts -> contract via RPC
st, con = call("POST", "/rest/v1/rpc/accept_proposal_and_create_contract", {"p_proposal_id": prop_id}, token=ctok)
con_id = None
if isinstance(con, dict): con_id = con.get("id") or con.get("contract_id")
elif isinstance(con, list) and con: con_id = con[0].get("id")
elif isinstance(con, str) and len(con) == 36: con_id = con
step("5 client accepts -> contract", bool(con_id), st if not con_id else con_id)

# 6. worker uploads the deliverable
content = b"id,amount\n1,100\n2,250\n"
path = f"{job_id}/deliverable-{ts}.csv"
st, up = call("POST", f"/storage/v1/object/job-attachments/{path}", body=None, token=wtok,
              headers={"Content-Type": "text/csv", "x-upsert": "true"}, raw=True)
if st not in (200, 201):
    import urllib.parse
    req = urllib.request.Request(f"{URL}/storage/v1/object/job-attachments/{path}", data=content,
        headers={"apikey": KEY, "Authorization": "Bearer " + wtok, "Content-Type": "text/csv", "x-upsert": "true"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=40) as r: st = r.status
    except urllib.error.HTTPError as e: st, up = e.code, e.read().decode()[:200]
step("6 worker uploads file", st in (200, 201), st)

# 7. register the transfer row
st, ft = call("POST", "/rest/v1/file_transfers", {
    "job_id": job_id, "proposal_id": prop_id, "uploaded_by": wuid,
    "file_name": f"deliverable-{ts}.csv", "storage_path": path, "file_type": "text/csv",
    "file_size_bytes": len(content), "scope": "delivery"
}, token=wtok, headers={"Prefer": "return=representation"})
step("7 transfer row", st in (200, 201), st if st not in (200,201) else "ok")

# 8. client downloads (signed url)
st, su = call("POST", "/storage/v1/object/sign/job-attachments/" + path, {"expiresIn": 300}, token=ctok)
signed = su.get("signedURL") if isinstance(su, dict) else None
step("8 client gets download link", bool(signed), st if not signed else "ok")
if signed:
    try:
        with urllib.request.urlopen(URL + "/storage/v1" + signed if signed.startswith("/object") else signed, timeout=30) as r:
            got = r.read()
        step("9 client downloads file", got == content, f"{len(got)} bytes")
    except Exception as e:
        step("9 client downloads file", False, str(e)[:120])

print("\nSUMMARY", sum(1 for _,ok,_ in results if ok), "/", len(results), "passed")
