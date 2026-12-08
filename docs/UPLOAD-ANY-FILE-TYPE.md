# Upload button dead, and any-file-type support

Date: 8 December 2026

## Why the upload button did nothing

The build in the browser was still the cached one (v=15). In that build the
busy flag was never cleared after a failed batch, so every later click was
silently ignored. Fixed earlier and now force-loaded via ?v=17.

## Duplicate option never appeared

The checkbox was appended to host, but mount() clears host right after
(host.textContent = "") and then appends the panel. The toggle was removed
from the DOM every time. Now appended to panel.

## Any file type

The R2 worker rejected extensions outside a fixed allow-list (415). Removed:
a client may need fonts, design files, data dumps, builds, archives. Content is
never executed; unknown types are stored and served as
application/octet-stream. Archive structural checks stay.

NOTE: the worker is deployed separately with wrangler; this change needs
wrangler deploy to take effect on the live upload endpoint.
