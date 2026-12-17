# Signing Key Fingerprints — RLS Mobile

All distribution channels for this app use the same signing key:

- the self-hosted F-Droid repo at `https://real-life.dev/fdroid/repo`
- direct signed APKs published on `reallifespark/rls-mobile` releases

There is no Play Store build and no Play App Signing. If a Play listing is ever added, this key becomes the
upload key and Google's own app signing key would carry the update chain.

Keystore: `keystores/production-release.jks` (gitignored)
Key alias: `upload`
Store/key password: not in the tree — see the Bitwarden item for this repo (see "Key backup" below)

---

## SHA-256 certificate fingerprint

**Colon-separated (keytool / apksigner display format):**

```
A2:18:D2:3F:66:2E:3B:A2:64:09:95:86:9A:60:0F:D7:6C:66:FB:50:2D:2D:D2:98:94:86:A9:F8:2C:0F:FD:C6
```

**Lowercase without colons (F-Droid `AllowedAPKSigningKeys` format):**

```
a218d23f662e3ba2640995869a600fd76c66fb502d2dd2989486a9f82c0ffdc6
```

(One continuous 64-character hex string — no spaces.)

---

## Certificate subject

```
CN=Android Release, OU=Android, O=Real Life Spark, C=US
```

Valid 2026-12-13 → 2054-04-30 (10 000 days), RSA 2048, SHA256withRSA, PKCS12 store.

---

## How to verify

```bash
# From the keystore
keytool -list -v -keystore keystores/production-release.jks \
  -storepass:file keystores/.password | grep "SHA256:"

# From a signed APK
/opt/android-sdk/build-tools/36.0.0/apksigner verify --print-certs \
  android/app/build/outputs/apk/release/app-release.apk | grep SHA-256
```

Both must print the fingerprint above. A different value means the APK was not signed with this key.

---

## History

This fingerprint is the **first** key of the `com.reallifespark.opencode` lineage (ADR 0014). It is unrelated
to the upstream app's key (`0C:25:9D:94:…`), which signed `cc.agentlabs.opencode` builds and is not part of
this app. There is no rotation: a new lineage, a new key.

---

## Key backup

`keystores/` is gitignored. Every copy of the keystore and its password must come from the owner's password
manager; this repo never stores either. Keep at least one offline copy — losing this key forfeits the ability
to update existing installs in place.

Generate the CI secret value with:

```bash
base64 -w0 keystores/production-release.jks
```

**Never commit the keystore or its password to git.**

---

## F-Droid repository signing key (separate key)

The self-hosted F-Droid repo index is signed with its **own** key, unrelated to the app
signing key above (an F-Droid repo signature authenticates the repo index; the app key
authenticates installs). Losing it only means clients must remove and re-add the repo.

Keystore: `keystores/fdroid-repo.jks` (gitignored, JKS)
Alias: `fdroidrepo`
Subject: `CN=RLS Mobile F-Droid Repo, O=Real Life Spark, C=US`
Password file: `keystores/.fdroid-repo.password`

SHA-256:

```
AA:B0:F8:1F:F8:62:4D:48:72:57:89:C6:D9:BD:FE:D8:8A:5D:F2:AF:BF:65:40:2E:60:E2:9D:89:26:4F:AD:B2
```

Lowercase without colons: `aab0f81ff8624d48725789c6d9bdfed88a5df2afbf65402e60e29d89264fadb2`

Repo URL: `https://real-life.dev/fdroid/repo` — served from `megasrv:/var/www/spark/fdroid/repo`
(nginx web root `/var/www/spark`). Publish with `scripts/publish-fdroid-repo.sh`; metadata lives in
`distribution/fdroid-repo/`.
