import json, urllib.request, urllib.error, time, os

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
st, res = call("POST", "/auth/v1/signup", {"email": f"e2eclient{ts}@gahonsh.test", "password": "TestPass!" + str(ts), "data": {"full_name": "E2E Client", "role": "client"}})
ctok = res.get("access_token") if isinstance(res, dict) else None
cuid = res.get("user", {}).get("id") if isinstance(res, dict) else None
step("1 client signup", bool(ctok), st)

st, res = call("POST", "/auth/v1/signup", {"email": f"e2eworker{ts}@gahonsh.test", "password": "TestPass!" + str(ts), "data": {"full_name": "E2E Worker", "role": "freelancer"}})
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
st, con = call("POST", "/rest/v1/rpc/accept_proposal_and_create_contract", {"target_proposal_id": prop_id}, token=ctok)
con_id = None
if isinstance(con, dict): con_id = con.get("id") or con.get("contract_id")
elif isinstance(con, list) and con: con_id = con[0].get("id")
elif isinstance(con, str) and len(con) == 36: con_id = con
step("5 client accepts -> contract", bool(con_id), st if not con_id else con_id)

# 6. worker uploads the deliverable (bytes must be sent on the first request;
# an empty POST creates a 0-byte object and looks like a successful upload)
content = b"id,amount\n1,100\n2,250\n"
path = f"{job_id}/deliverable-{ts}.csv"
req = urllib.request.Request(
    f"{URL}/storage/v1/object/job-attachments/{path}",
    data=content,
    headers={"apikey": KEY, "Authorization": "Bearer " + wtok,
             "Content-Type": "text/csv", "x-upsert": "true"},
    method="POST")
try:
    with urllib.request.urlopen(req, timeout=40) as r:
        st = r.status
except urllib.error.HTTPError as e:
    st = e.code; up = e.read().decode()[:160]
step("6 worker uploads file", st in (200, 201), st)

# 7. register the transfer row
st, ft = call("POST", "/rest/v1/file_transfers", {
    "job_id": job_id, "proposal_id": prop_id, "uploaded_by": wuid,
    "file_name": f"deliverable-{ts}.csv", "storage_path": path, "file_type": "text/csv",
    "file_size_bytes": len(content), "scope": "job"
}, token=wtok, headers={"Prefer": "return=representation"})
step("7 transfer row", st in (200, 201), (str(st) + " " + str(ft)[:180]) if st not in (200,201) else "ok")

# 8. client downloads (signed url)
st, su = call("POST", "/storage/v1/object/sign/job-attachments/" + path, {"expiresIn": 300}, token=ctok)
signed = su.get("signedURL") if isinstance(su, dict) else None
step("8 client gets download link", bool(signed), st if not signed else "ok")
if signed:
    url = (URL + "/storage/v1" + signed) if signed.startswith("/object") else signed
    try:
        req = urllib.request.Request(url, headers={"apikey": KEY, "Authorization": "Bearer " + ctok})
        with urllib.request.urlopen(req, timeout=30) as r:
            got = r.read()
            code = r.status
        if got == content:
            step("9 client downloads file", True, f"{code} {len(got)} bytes")
        else:
            alt = URL + "/storage/v1/object/authenticated/job-attachments/" + path
            req2 = urllib.request.Request(alt, headers={"apikey": KEY, "Authorization": "Bearer " + ctok})
            with urllib.request.urlopen(req2, timeout=30) as r2:
                got2 = r2.read()
            step("9 client downloads file", got2 == content, f"signed {len(got)}B, authenticated {len(got2)}B of {len(content)}")
    except urllib.error.HTTPError as e:
        step("9 client downloads file", False, f"{e.code} {e.read().decode()[:120]}")
    except Exception as e:
        step("9 client downloads file", False, str(e)[:120])

print("\nSUMMARY", sum(1 for _,ok,_ in results if ok), "/", len(results), "passed")
