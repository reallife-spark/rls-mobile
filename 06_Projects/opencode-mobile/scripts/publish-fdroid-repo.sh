#!/usr/bin/env bash
# Build and publish the self-hosted F-Droid repository for RLS Mobile.
#
# Generates the signed repo index from the release APK (fdroidserver 2.4.4 in
# a container) and deploys it to megasrv:/var/www/spark/fdroid/repo, which
# serves https://real-life.dev/fdroid/repo.
#
# Usage:
#   scripts/publish-fdroid-repo.sh                  build + deploy + verify
#   scripts/publish-fdroid-repo.sh --build-only     generate into a temp dir, keep it
#   scripts/publish-fdroid-repo.sh --apk PATH       use a specific APK
#   scripts/publish-fdroid-repo.sh --skip-verify    skip the post-deploy curl checks
#
# Requirements: docker, java (JDK 17 at /opt/jdk17), Android SDK build-tools at
# /opt/android-sdk/build-tools/36.0.0, ssh access to megasrv with passwordless
# sudo, and the gitignored keystores/fdroid-repo.jks + keystores/.fdroid-repo.password.
#
# Notes learned the hard way:
#   - docker containers on this host have no DNS on the default bridge ->
#     every fdroidserver run uses --network host.
#   - fdroidserver refuses a repo_url that does not end in /repo, hence the
#     public URL is https://real-life.dev/fdroid/repo.
#   - the fdroid index is signed with the repo key (keystores/fdroid-repo.jks),
#     separate from the app signing key.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
IMAGE="fdroidserver:2.4.4"
APK="$ROOT/android/app/build/outputs/apk/release/app-release.apk"
BUILD_ONLY=0
SKIP_VERIFY=0
DEPLOY_HOST="megasrv"
DEPLOY_ROOT="/var/www/spark/fdroid"
PUBLIC_URL="https://real-life.dev/fdroid/repo"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build-only) BUILD_ONLY=1; shift ;;
    --skip-verify) SKIP_VERIFY=1; shift ;;
    --apk) APK="$2"; shift 2 ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

KEYSTORE="$ROOT/keystores/fdroid-repo.jks"
KEYPASS_FILE="$ROOT/keystores/.fdroid-repo.password"
[[ -f "$APK" ]] || { echo "APK not found: $APK" >&2; exit 1; }
[[ -f "$KEYSTORE" && -f "$KEYPASS_FILE" ]] || { echo "missing $KEYSTORE or $KEYPASS_FILE" >&2; exit 1; }
[[ -x /opt/jdk17/bin/java ]] || { echo "JDK 17 not found at /opt/jdk17" >&2; exit 1; }
[[ -d /opt/android-sdk/build-tools/36.0.0 ]] || { echo "build-tools 36.0.0 not found" >&2; exit 1; }

if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "building $IMAGE (pip install fdroidserver==2.4.4 androguard==4.1.3)..."
  docker pull -q python:3.11-slim >/dev/null
  docker run --name fdroid-tools-build --network host python:3.11-slim \
    pip install --quiet --no-cache-dir fdroidserver==2.4.4 androguard==4.1.3
  docker commit fdroid-tools-build "$IMAGE" >/dev/null
  docker rm -f fdroid-tools-build >/dev/null
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/rls-fdroid.XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT
umask 077
mkdir -p "$WORK/repo" "$WORK/metadata" "$WORK/keystore"
cp "$KEYSTORE" "$WORK/keystore/fdroid-repo.jks"
cp "$ROOT/distribution/fdroid-repo/com.reallifespark.opencode.yml" "$WORK/metadata/"
cp "$APK" "$WORK/repo/app-release.apk"

{
  echo "repo_url: $PUBLIC_URL"
  echo "repo_name: RLS Mobile"
  echo "repo_description: RLS Mobile — Android client for your own opencode server"
  echo "keystore: /data/keystore/fdroid-repo.jks"
  echo "repo_keyalias: fdroidrepo"
  printf 'keystorepass: %s\n' "$(cat "$KEYPASS_FILE")"
  printf 'keypass: %s\n' "$(cat "$KEYPASS_FILE")"
} > "$WORK/config.yml"

echo "generating F-Droid repo index..."
docker run --rm --network host --user "$(id -u):$(id -g)" \
  -v "$WORK:/data" \
  -v /opt/android-sdk:/opt/android-sdk:ro \
  -v /opt/jdk17:/opt/jdk17:ro \
  -e JAVA_HOME=/opt/jdk17 -e ANDROID_HOME=/opt/android-sdk -e ANDROID_SDK_ROOT=/opt/android-sdk \
  -e GIT_PYTHON_REFRESH=quiet -e HOME=/tmp \
  "$IMAGE" sh -c 'export PATH=/opt/jdk17/bin:/opt/android-sdk/build-tools/36.0.0:$PATH; cd /data && fdroid update -v' \
  >"$WORK/fdroid-update.log" 2>&1 || { tail -30 "$WORK/fdroid-update.log" >&2; exit 1; }

for f in index-v2.json index-v1.json entry.json app-release.apk; do
  [[ -f "$WORK/repo/$f" ]] || { echo "fdroid update did not produce repo/$f" >&2; exit 1; }
done
sha256sum "$WORK/repo/app-release.apk" | awk '{print "repo APK sha256:", $1}'

if [[ "$BUILD_ONLY" == 1 ]]; then
  DEST="${TMPDIR:-/tmp}/rls-fdroid-repo-build"
  rm -rf "$DEST"; cp -r "$WORK/repo" "$DEST"
  echo "built repo kept at $DEST (not deployed)"
  exit 0
fi

echo "deploying to $DEPLOY_HOST:$DEPLOY_ROOT ..."
tar czf "$WORK/repo.tgz" -C "$WORK" repo
scp -q "$WORK/repo.tgz" "$DEPLOY_HOST:/tmp/rls-fdroid-repo.tgz"
scp -q "$ROOT/distribution/fdroid-index.html" "$DEPLOY_HOST:/tmp/rls-fdroid-index.html"
ssh -o BatchMode=yes "$DEPLOY_HOST" "sudo -n install -d -o www-data -g www-data -m 755 '$DEPLOY_ROOT' \
  && sudo -n rm -rf '$DEPLOY_ROOT/repo' \
  && sudo -n tar xzf /tmp/rls-fdroid-repo.tgz -C '$DEPLOY_ROOT' \
  && sudo -n install -o www-data -g www-data -m 644 /tmp/rls-fdroid-index.html '$DEPLOY_ROOT/index.html' \
  && sudo -n chown -R www-data:www-data '$DEPLOY_ROOT' \
  && sudo -n find '$DEPLOY_ROOT' -type d -exec chmod 755 {} + \
  && sudo -n find '$DEPLOY_ROOT' -type f -exec chmod 644 {} + \
  && rm -f /tmp/rls-fdroid-repo.tgz /tmp/rls-fdroid-index.html"

if [[ "$SKIP_VERIFY" == 0 ]]; then
  for path in index-v2.json index-v1.json entry.json; do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$PUBLIC_URL/$path")"
    [[ "$code" == 200 ]] || { echo "verify failed: $PUBLIC_URL/$path returned $code" >&2; exit 1; }
    echo "ok $PUBLIC_URL/$path"
  done
fi
echo "done: $PUBLIC_URL"
