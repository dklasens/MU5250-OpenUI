# Proposed rollout for v2.6–v2.8

**Planning baseline · 12 December 2026**

Start from the [v2.5 readiness review](BASELINE-v2.5.md). The sequence below
adapts ideas from OpenU60 2.4.0 to our Rust agent, Cobalt dashboard and desktop
installer. The reference project describes CN B27. Verify each firmware
capability independently on HK B04. These are proposed milestones, with no
release dates or hardware compatibility promises.

| Version | What the owner gains | First item to defer if testing falls short |
|---|---|---|
| v2.6 | See signal trends, usage warnings and Wi-Fi traffic. Diagnose the local link. | LAN throughput test if it competes with the API |
| v2.7 | Manage guest access, mobile data and roaming with verified feedback. | Operator selection if it disrupts service or cannot be reversed reliably |
| v2.8 | Identify installed versions and verify signed updates through the installer. | On-device installation and HTTPS if recovery remains unproven |

## Before feature work

**Completed in [v2.5.1](releases/v2.5.1.md).** The five fixes, matched
deployment and initial hardware measurements are recorded in the release
notes. Repeat the comparison below for each candidate.

1. Reproduce and fix **R1–R5** from the [review](BASELINE-v2.5.md#what-to-fix-first)
   in small changes with permanent tests. Start with the aggregate dashboard
   deadline and reset-day confirmation. Then protect inventory, cache freshness
   and session ownership. Keep this work separate from feature changes.
2. Establish a matched agent, helper and dashboard baseline on a designated
   test unit with deployment approval. The reviewed unit reported agent 2.4.0
   beside dashboard files matching v2.5. Record the release, firmware and
   artifact hashes. Check boot sync, SSH, stock UI, WAN, dashboard and an
   authenticated heartbeat. Retain the previous working snapshot.
3. Record a repeatable comparison run. Use the same radio conditions as far as
   practical, then sample idle, one visible dashboard, two dashboards and a
   hidden tab. Record request counts, median and 95th-percentile heartbeat
   latency, agent CPU, resident memory, threads and source failures. Repeat
   after each milestone. Investigate sustained growth, new timeouts, excess
   polling or connectivity loss before promotion.

## v2.6 · Monitoring and diagnostics

Implement in the order below. The first two changes reuse data the browser
already receives. The remaining changes need agent work.

| Order | Deliverable | Acceptance checks |
|---|---|---|
| 1 | **Signal history** on Signal. Keep bounded, in-memory RSRP, RSRQ and SINR samples for LTE and NR with 5, 15 and 60 minute views. | Reuse the heartbeat. Deduplicate samples, mark cell changes, show gaps for stale or hidden intervals and clear history at sign-out. Provide numeric summaries alongside charts. |
| 2 | **Allowance warnings** on Modem → Data. Let the owner set a browser-local allowance and warning percentage. Show used and remaining data. | Label the scope. Use the modem's cycle and counters. Cover zero, missing data, overage, reset, plan changes and month boundaries. Suppress misleading warnings when the cycle is unknown. Never disconnect data. |
| 3 | **Wi-Fi client traffic** on Network → Clients. Show observed upload, download and peak rates alongside negotiated link rates. | Reuse cached station dumps. Measure byte deltas over actual elapsed time. Reset on roam, disconnect, rollback of counters or long gaps. A 15-second client poll needs a gap tolerance longer than the fork's 10 seconds. Leave wired traffic unavailable without evidence. |
| 4 | **SMS storage** on Modem → SMS. Show remaining capacity when the modem reports it. | Distinguish unknown, empty and full. Cache the read, avoid fetching message content for the indicator and never delete messages automatically. |
| 5 | **Local link test** in System → Tools. Offer an explicit latency and transfer test between this browser and the modem. | No Internet traffic. Start with latency, then cap bytes, duration and concurrency. Respect the 1 MiB request limit. Verify cancellation, idle cleanup and responsive heartbeat during a test. Label results as local only. |

**Release decision.** Demonstrate the first four features on supported hardware
and verify graceful fallback when a source is absent. Compare an hour of
history with the baseline, including tab suspension and reconnection. Ship the
transfer test only if it stays within the measured resource budget.

## v2.7 · Network controls

1. **Guest Wi-Fi.** Begin with status, per-band availability and time remaining.
   Then add credentials, duration and isolation only where stock firmware
   supports them. Reuse Wi-Fi validation, masked fields, readback and rollback.
   Test expiry and primary-network continuity before exposing writes.
2. **Mobile data and roaming.** Show reported state first. Confirm connectivity
   and roaming-cost consequences before a change. Verify the resulting state,
   preserve APN and manual mode, and distinguish a pending change from a failed
   one. A deliberate data-off choice must survive refresh.
3. **Operator selection.** Show current registration and automatic/manual mode.
   Assess operator discovery separately on a test unit. Require explicit action
   and a tested return to automatic selection. Exclude neighbour-cell scans,
   which [interrupt data on B04](releases/v2.5.md#tooling).

**Release decision.** Test unsupported firmware, stalled writes, dropped
responses, stale readbacks and interrupted recovery in fixtures first. For
each supported control, demonstrate a reversible change on an approved test
unit with an independent management connection. Omit unverified controls.
No unattended reconnect loop or SIM profile changes.

## v2.8 · Update integrity and local access

1. **Version visibility.** Display agent, helper and dashboard versions and
   explain mismatches. Exercise mixed versions and older agents that omit
   fields. Keep repair available through the desktop installer.
2. **Signed releases.** Start in the installer. Verify a signed manifest that
   binds compatible component versions, sizes and hashes before staging.
   Cover offline bundles, corrupt downloads, unknown or rotated signing keys,
   incompatible components and recovery to a known-good set. Document how
   release signing and key rotation work before enabling enforcement.
3. **Dashboard update experience.** Start with version status and guided handoff
   to the installer. Evaluate an opt-in local update trial using the existing
   file snapshots and dashboard releases. Require a health check across all
   components and exercise interrupted staging and automatic recovery in
   isolation. Keep installation user-initiated. No partition changes, new
   boot services or firmware updates.
4. **HTTPS and installable dashboard trial.** Evaluate a separate local
   transport that protects both UI and API while keeping TLS out of the
   agent. Test certificate trust, renewal, reset, changed LAN addresses and
   installer recovery on desktop and phone. Keep the trial independent of
   signed releases.

**Release decision.** Ship version reporting and installer verification once
failure tests pass. Keep on-device updates and HTTPS experimental until each
has a proven recovery path. Reconsider streaming telemetry only if comparison
runs show a clear benefit over the shared poller. Native apps remain separate
projects outside this sequence.

## How each release rolls out

- **Development.** Use the [Cobalt rules](../web-app/design.md), bounded
  subprocesses, cached reads and the shared dashboard heartbeat. Change the
  agent route, client binding, mock and [API reference](AGENT.md) together.
  Keep compatibility with older responses. Review dependencies and attribution
  before reusing code. Keep local reference material out of releases.
- **Candidate.** Run [CI checks](../.github/workflows/checks.yml), regression
  cases above, phone and desktop layouts in both themes, and the ARM64 build.
  Follow [device safety](SAFETY.md) and [deployment guidance](DEPLOYMENT.md)
  for an approved pilot. Use dry runs before deployment tooling changes.
- **Promotion or rollback.** Compare with the recorded baseline. Stop for lost
  management access, incorrect success messages, unexplained WAN disruption
  or failed health checks. Use the recorded transaction recovery procedure to
  restore the previous compatible set and repeat the health checks. Publish
  tested firmware, limitations and recovery instructions with each release.
