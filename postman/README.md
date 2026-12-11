# GAHONSH Postman API Collection

## Import

1. In Postman, choose **Import**.
2. Import `GAHONSH-Marketplace.postman_collection.json`.
3. Open the collection variables and set `supabase_url` and `supabase_anon_key` from the project's safe client configuration.
4. Use dedicated disposable test accounts only. Set `test_email` and `test_password` locally in Postman; do not commit real credentials or export them into source control.
5. Sign in with a client account for the job-creation request. Sign in separately with a freelancer account for the proposal request. Set `client_id`, `freelancer_id`, `recipient_id`, `job_id`, and `conversation_id` from the test records before exercising the messaging requests.

## Included request groups

- Authentication: sign-up, password sign-in, current user.
- Public marketplace: open jobs and public freelancer profiles.
- Jobs and proposals: create a test job and submit a test proposal.
- Private messaging: list conversations, start an eligible job conversation, read messages, send a participant-only message.
- Payment: inspect checkout configuration and create an order only with approved Razorpay **test-mode** configuration.

## Safety and expected behavior

- The collection contains placeholders only. Never store service-role keys, access tokens, refresh tokens, Razorpay secrets, production passwords, or customer data in this repository.
- Postman stores tokens in the active local environment at runtime; clear them after testing and do not share exported environments containing secrets.
- The database's Row Level Security remains authoritative. A `401`, `403`, or empty result for a non-participant is an expected security outcome, not a reason to weaken policies.
- The conversation-create and message-send requests require two valid test profiles and a job/proposal/invitation relationship allowed by the database rules.
- Payment requests are not a substitute for a full two-account Razorpay test lifecycle. Do not use live credentials or real money.
- File-transfer multipart upload and Cloudflare Worker scan routes are intentionally excluded until a dedicated, verified request contract and safe test fixture are published.

## Verification

The collection is an API test aid, not evidence that every endpoint is live or production-ready. Run the repository's CI suite and the documented authenticated two-account acceptance checks before release.