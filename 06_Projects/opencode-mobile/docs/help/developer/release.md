---
title: Build and release
audience: developer
order: 3
summary: Build signed Android releases, update the F-Droid repository and keep versions and documentation in step.
keywords: release, build, apk, android, fdroid, signing, version, keystore, publish
---

# Build and release

RLS Mobile is distributed through direct signed APKs and the self-hosted F-Droid repository. There is no Play Store release.

## Before a release

1. Update the app version and keep the version in `package.json`, `app.json` and the Android project in step. `npm run check:versions` enforces parity.
2. Run the full app checks from `06_Projects/opencode-mobile`: `npm run check`.
3. Run `npm run check:help` after any help-page change so the in-app reader and Local AI help match this release.
4. Check the app identity and package changes with `npm run check:identity`.

## Build and sign

Release builds use the repository's Android build setup and the signing material under the gitignored `keystores/` directory. Do not put keys or passwords in the tree. Follow the existing release scripts and Android build instructions rather than inventing a new signing path.

## Publish

- The F-Droid repository metadata lives under `distribution/fdroid-repo/`, with the publishing script at `scripts/publish-fdroid-repo.sh`. Publishing updates the repository at `https://real-life.dev/fdroid/repo`.
- Direct APKs are attached to the release page. Keep the signing key consistent so installed copies update in place.

## After publishing

Verify the published artifact, version and signing fingerprint through the real release channel. Do not treat a local build as a published release. Record the release and any device-only verification still pending in the owning repository's session notes and Gitea issues.
