# RLS Mobile — Privacy Policy

**Effective date:** 2026-12-13
**App:** [RLS Mobile](../README.md) (`com.reallifespark.opencode`)
**Operator:** Real Life Spark (personal project, Germany)

> **Summary:** RLS Mobile does not collect your code, prompts, AI responses, server URLs, or any
> chat content. All AI traffic goes directly from the app to your own opencode server. There is no
> crash-reporting SDK in the build. Anonymous usage analytics are **opt-in** and can be revoked at
> any time. A diagnostic report leaves your device only when you deliberately tap **Share Report**.

---

## 1. Who we are

RLS Mobile is a personal, non-commercial fork of the MIT-licensed OpenCode Mobile client. It is
distributed as a self-hosted F-Droid repository and as a directly installable signed APK.

- Contact: https://github.com/reallifespark/rls-mobile/issues
- Source code: https://github.com/reallifespark/rls-mobile (MIT licence)

---

## 2. Data we do not collect

We never collect, transmit to our servers, or share with third parties:

- Your code, files, or repository content
- Your prompts, chat messages, or AI responses
- Your opencode server URL, IP address, or hostname
- Authentication tokens, API keys, or credentials you enter
- Account information, names, location data, contacts, calendar data
- Photos, microphone recordings, or camera data — these go only to your own server, and only when
  you attach them to a message

All communication between the app and your AI coding agent travels directly between your device and
your self-hosted opencode server. The operator of this app never sees that traffic.

---

## 3. Crash reporting: not built in

This build contains **no crash-reporting SDK**. Crashes are rendered by a local error screen, and
nothing about them is transmitted. The previous crash-reporting integration was removed with the
re-identification of this app as RLS Mobile.

---

## 4. Usage analytics (opt-in)

On first launch the app asks whether you want to share anonymous usage analytics. Until you say
**Allow**, no analytics SDK is initialised and no analytics event is sent.

| What is sent | What is not sent |
|---|---|
| Event name (app opened, connection attempt, message sent) | Your code, prompts, or messages |
| Coarse typed properties (booleans, enums, counts) | Server URLs, tokens, or file contents |
| App version and platform | Device identifiers such as IMEI or advertising ID |

Analytics is delivered to a **PostHog** instance. The app has no analytics key compiled in by
default: without a configured key the analytics module is a strict no-op.

You can turn analytics off at any time in **Settings → Privacy**. When you revoke consent, the SDK
is shut down and any buffered-but-unsent events are discarded without being transmitted.

---

## 5. Diagnostic reports you choose to share

When a connection fails or the app hits an error, you may tap **Share Report**. That opens your
device's normal share sheet with a locally built report (logs, device info, app version).

If — and only if — a support inbox is configured for the build and you have granted analytics
consent, a copy of that report is also delivered to a **Chatwoot** inbox operated by the app owner.
Host identification, server URLs, tokens and query parameters are redacted before the report is
built. Sharing is always a deliberate action; nothing is sent in the background.

---

## 6. Waitlist

The connection screen contains an optional waitlist form. In this build no waitlist endpoint is
configured, so the form cannot submit anything: no email address leaves your device. If an endpoint
is configured in a future build, this policy will be updated first.

---

## 7. Permissions

| Permission | Why |
|---|---|
| Internet | Talk to your own opencode server |
| Microphone / speech recognition | Dictate prompts, only while you hold the dictation control |
| Camera / photos | Attach images to a message, only when you pick one |
| Biometric | Unlock the app; the check happens on-device |
| Notifications | Tell you a session needs attention |

---

## 8. Storage and retention

Credentials and consent state are stored on-device in the operating system's secure storage
(Android Keystore-backed). Analysts events, when enabled, are retained per the PostHog instance's
own retention settings. Shared support reports are retained until the related conversation is
resolved and purged periodically afterwards.

Uninstalling the app removes all locally stored data.

---

## 9. Your choices

- **Analytics:** toggle in **Settings → Privacy**; revoking stops all transmission.
- **Deletion:** open an issue at https://github.com/reallifespark/rls-mobile/issues and any
  analytics or support-report data attributable to your device will be deleted.
- **Uninstall:** removes all on-device data.

---

## 10. Changes

Material changes to this policy will be recorded in this file's git history and noted in the release
notes for the version that introduces them.

---

## 11. No tracking beyond the above

There is no advertising SDK, no attribution SDK, no fingerprinting, and no data sale or rental. The
only network destinations the app contacts by default are the opencode server you configure and,
if you opt in, the analytics endpoint.
