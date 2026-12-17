---
status: accepted
date: 2026-12-13
---

# 0014 — Re-identify the app as RLS Mobile with its own signing key

## Context

ADR 0001 imported the upstream OpenCode Mobile client verbatim, so the app carried the upstream operator's
distribution identity: `applicationId cc.agentlabs.opencode`, a Play Console under VIBE TECHNOLOGIES, LLC,
a Sentry organisation (`vibetechnologies`), a Play service account, an Apple enrollment runbook and store
submissions addressed to that operator. The release keystore for that identity was never in the tree
(`keystores/`, `*.jks` are gitignored) and did not exist anywhere on the cluster — only a Bitwarden item
referenced by documentation did.

Two problems followed. The owner has no access to those accounts, and any APK built for that identity is a
continuation of someone else's app lineage: its signature, package id and store listings are not ours.

## Decision

Re-identify the app as a **separate, self-distributed app** owned by this repo:

- `applicationId` / `namespace` → `com.reallifespark.opencode`; iOS `bundleIdentifier` likewise.
- Display name `RLS Mobile`, slug `rls-mobile`, deep-link scheme `rlspark`.
- `versionCode` resets to `1` for the new lineage; `versionName` stays `0.4.29` for code continuity.
- A **new** signing key is generated for this lineage (alias `upload`, PKCS12, RSA-2048, 10 000 days,
  `CN=Android Release, OU=Android, O=Real Life Spark, C=US`). The previous key is not recoverable and is not
  needed: this is a new app, not an upgrade of the old one.
- Distribution is **self-hosted only**: the F-Droid repo at `https://real-life.dev/fdroid/repo` and direct signed
  APKs from `reallifespark/rls-mobile` releases. Play Store publishing is removed (`publish-play-store.yml`,
  `play-rollout.yml`, the Play scripts and listings).
- **Sentry is removed** from the build: the plugin, the native `sentry.gradle` hook, the metro wrapper, the
  `src/lib/sentry*` modules and the release-health pipelines that read Sentry's API. Optional PostHog usage
  analytics remain, consent-gated, and are inert without a key.
- The upstream operator's live endpoints are severed: the waitlist ingest (`opencode.agentlabs.cc`) is now
  env-driven with **no default**, so no email can leave the device unless an endpoint is configured.

## Consequences

- **No upgrade path.** The old package stays installed with its own data; the new app coexists. Users of the
  old build must uninstall it. F-Droid/IzzyOnDroid users of the upstream build cannot update in place.
- **MIT attribution is retained.** `LICENSE` keeps the upstream copyright notice and gains a second line for
  this fork; `README.md` credits the upstream project. Removing the notice would violate the licence.
- **The old fingerprint is dead.** `distribution/SIGNING-KEY-FINGERPRINTS.md` now records only the new key;
  the previous `0C:25:9D:…` fingerprint and every store metadata entry that referenced it are gone.
- **Secrets are fresh.** `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` must be written to
  the forge by a human; the local keystore and its password live in the gitignored `keystores/`.
- Sentry-dependent reporting (`product-intelligence`, `release-uptake`, noise-gate) is deleted rather than
  rewritten: with no crash SDK there is no release-health data source, and the uptake question can be answered
  from F-Droid repo statistics if it is needed again.
