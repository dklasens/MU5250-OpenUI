# Agent and dashboard readiness review

**12 December 2026 · v2.5.0 · commit `07025fd`** (same tracked tree as tag `v2.5`)

**Decision — keep the architecture and start with a reliability pass.** The
existing suite passes. Additional checks reproduced five gaps, including a
dashboard timeout and an incorrect save confirmation. Address those gaps before
building on the affected data. Verify a matched release on hardware before using
the modem for performance comparisons. See the [v2.6–v2.8 rollout](ROADMAP.md).

## What to fix first

The observations below come from isolated copies of the source using synthetic
inputs. The extra checks describe behaviour present today. Turn the acceptance
criteria into permanent regression tests alongside the fixes.

### R1 · High · A slow service can outlast the entire dashboard request

With empty caches and a local stand-in for `ubus` that slept for five seconds
on each call, the [dashboard handler](../agent/src/handlers.rs#L387) took
**21.05 seconds** to return HTTP 200. The [browser](../web-app/src/data/client.ts#L42)
abandons the request after **15 seconds**. Even healthy local readings are lost
to that browser. The timing measures a simulated service stall.

Each [poll read](../agent/src/ubus.rs#L11) has a three-second limit, but several
can run in series. Usage also has [UCI fallbacks](../agent/src/handlers.rs#L285)
with the [ten-second default](../agent/src/process.rs#L5). Cache backoff helps
subsequent requests.

**Acceptance.** Give the batch a shared deadline with margin below 15 seconds.
Bound fallback work by the remaining time. Preserve healthy readings, mark
skipped or failed sources stale, and recover on the next eligible refresh.
Test cold and warm caches, multiple readers and recovery with a fake clock or
short injectable deadlines. Keep the number of subprocesses bounded.

### R2 · High · A reset-day change can be falsely confirmed

Requested day 20 with automatic reset initially off. A successful setter
followed by a readback of day 16 and enabled flag 0 produced HTTP 200.
With that reply the browser simultaneously announced day 20 and automatic
reset on, and displayed “Automatic reset disabled”.

The [agent](../agent/src/handlers.rs#L239) accepts any successful usage read.
The [Data tab](../web-app/src/features/modem/DataTab.tsx#L82) builds the success
message from the request and the old state. A plan allowance would inherit a
misleading billing boundary.

**Acceptance.** Confirm only when the observed day matches and automatic reset
is enabled. For mismatched, missing or failed readback, preserve the draft,
explain that the change is unconfirmed, and offer a fresh read without
automatically repeating the write. Cover those cases and a matching response
in the agent, mock and [browser suite](../web-app/tests/browser/usage.spec.ts).

### R3 · Medium · Missing client data looks like an empty network

With station, ARP and bridge data unavailable, the local agent returned HTTP
200 with an empty client list. In a separate browser check, a successful empty
object also rendered “No clients connected”. Both paths hide collection failure.

[Station reads](../agent/src/network_ext.rs#L133), [bridge and ARP reads](../agent/src/network_ext.rs#L203)
and [assembly](../agent/src/network_ext.rs#L364) lose failure information.
[The mapper](../web-app/src/data/api.ts#L472) also treats absent lists as empty.
The [Clients page](../web-app/src/features/network/ClientsTab.tsx#L95) already
has a stale state when a request actually fails.

**Acceptance.** Distinguish confirmed empty, partial and unavailable inventory.
Check command exit statuses. Preserve useful partial readings with a warning,
retain the last good list on total failure and recover automatically. Missing
DHCP names alone should not hide clients. Test genuine empty, one failed band,
all sources failed, malformed payloads and recovery before adding rates.

### R4 · Medium · Invalidated observations can briefly appear fresh

In an isolated [cache](../agent/src/cache.rs#L136) test, invalidating an
`Observed` value during refresh still let that refresh publish its result with
`stale: false`. The next reader did refresh correctly. The generation check
resets the retry time after the old value and timestamp have been stored.
That window matters for WAN and usage readings after a network change.

**Acceptance.** Suppress or explicitly mark superseded samples stale until a
current refresh succeeds. Check the racing response, concurrent readers and
the next successful refresh. Keep the existing single-refresh and panic
recovery guarantees. Exclude superseded samples from charts and budget alerts.

### R5 · Medium · A delayed response can sign out a new session

Held a Clients request, replaced the synthetic session through the client
module, then returned a 401 for the old request. The login screen appeared
and the replacement token was cleared. The [JSON client](../web-app/src/data/client.ts#L74)
and [CSV client](../web-app/src/data/client.ts#L119) both expire the current
session without checking which session issued the request. The poll scheduler
cannot discard a side effect that has already happened in the HTTP client.

**Acceptance.** Tie expiry to the session that sent the request. A delayed
401 from a previous session must leave a new login intact. A current 401 must
still clear the token and reading cache. Test both JSON and CSV paths.

## What passed

| Check | Result |
|---|---|
| Rust workspace formatting and Clippy with warnings denied | Formatting passed across the workspace. Clippy passed on the four runtime packages checked by CI. |
| Locked Rust tests | 248 passed across agent (122), process runner (11), eSIM helper (30) and eUICC library (85) |
| Locked ARM64 musl release build | Agent and eSIM helper built in a clean target directory |
| Python discovery | 81 passed |
| API contract | Agent, dashboard and mock agree on 74 method/path pairs over 69 paths |
| Dashboard clean install, TypeScript/Vite production build and ESLint | Passed |
| Dashboard unit tests | 269 passed |
| Playwright with synthetic API | 230 passed in Chromium, four workers, no retries |
| Repository checks | Device-secret scan, release consistency and CI shell syntax checks passed |

The **828** tests above exclude the additional diagnostic cases. The route
checker verifies method and path coverage. It cannot detect a contradictory
success payload. Local tooling was Rust/Cargo 1.100.1, Node 26.15.0, npm 12.2.3
and Python 3.15.2 on macOS. CI uses Node 22 on Linux for this job. npm blocked
the optional `fsevents` install script. Build and browser tests completed.

## Hardware evidence and limits

On the pinned B04 MU5250 the startup log for the running process reported
**agent 2.4.0**. The running executable matched the installed file and differed
from the fresh v2.5 build. **All 19 dashboard files matched** the local v2.5
build by checksum. File equality does not establish the deployment history.
The version was bumped late in development, so the log alone cannot identify
which individual fixes are present.

Boot synchronisation reported success. The dashboard returned HTTP 200 and
the API returned the expected HTTP 401 without credentials. The sample was
taken less than five minutes after boot. This establishes reachability only.
No authenticated measurements, extended load run, reboot, live fault injection,
deployment, eSIM operation or configuration change was performed. The
[November hardware results](releases/v2.5.md#validation-and-limits) are
historical. Native installer builds and non-Chromium browsers were outside
this review.

## Preserve during expansion

- Keep the [shared heartbeat](../web-app/src/app/HomeContext.tsx), visibility
  handling, source ages, last-good samples and bounded subprocess runner.
  Chart gaps should remain visible when the modem stops reporting.
- Keep [LAN rollback](../agent/src/lan.rs), guarded changes, capped logs,
  password-only sensitive operations and the [device safety rules](SAFETY.md).
  Use synthetic failures for risky paths.
- The dashboard and API still use plain HTTP on the local network.
  Keep access on a trusted LAN. Revisit transport and certificate recovery
  before expanding access. This review covered reliability and selected
  safeguards. A full security assessment remains outside its scope.
