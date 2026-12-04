# 13 · Releasing on Google Play

The shortest path from this repository to a public Play Store listing. It has
three parts: put the server online, build the Android app against it, and
take the app through Google's review. Each step says who does it. The steps
marked **you** need your own accounts, payment or identity, so nobody can do
them for you.

**How long it takes:** about three weeks, almost all of it waiting. Google
requires a new personal developer account to run a closed test with at least
12 testers for 14 days in a row before it can publish to everyone. An
organization account (needs a D-U-N-S number) skips that rule.

---

## 0 · Accounts (you, day 1)

| Account | Cost | Why |
| --- | --- | --- |
| [Google Play Console](https://play.google.com/console/signup) | $25 once, plus ID verification | Publishes the app. Verification can take a few days, so start here. |
| [Render](https://render.com) | about $7 to $20 a month | Runs the server, the database and the autopilot timer. |
| [Expo (EAS)](https://expo.dev/signup) | free tier is enough | Builds the Android app in the cloud. No Android Studio needed. |
| An email-sending service, e.g. [Resend](https://resend.com) | free tier is enough | Sends the sign-in codes. Any SMTP provider works. |
| Anthropic API key (optional) | pay per use | Turns on the AI features. Without it everything runs on the built-in rules. Every user's AI use is billed to this key. |

Also line up **12 people with Android phones** who will install the test build
and keep it installed for 14 days.

## 1 · Put the server online (you, about 15 minutes)

1. Render dashboard → **New → Blueprint** → pick this repository. It reads
   `render.yaml` and creates three things: `careeros-api` (the server and the
   web app), `careeros-db` (Postgres) and `careeros-autopilot` (runs a pass
   for every account that turned the autopilot on, every 4 hours).
2. It asks for the values it can't make up:
   - `CAREEROS_SMTP_HOST`, `CAREEROS_SMTP_USER`, `CAREEROS_SMTP_PASSWORD`,
     `CAREEROS_SMTP_FROM`: from your email service (for Resend:
     `smtp.resend.com`, user `resend`, the API key as the password, and a
     from-address on a domain you verified there).
   - `CAREEROS_CONTACT_EMAIL`: where people can ask for their data to be
     deleted. It appears on the privacy page.
   - `ANTHROPIC_API_KEY`: optional, see above.
3. When the deploy is green, open `https://<your-service>.onrender.com/api/health`.
   It should say `"auth_required": true`. Then open `/privacy` and check the
   contact address.
4. If the address is not `https://careeros-api.onrender.com`, put yours in
   `clients/app/eas.json` (both `EXPO_PUBLIC_CAREEROS_API_URL` lines).

`CAREEROS_HOSTED=1` is set for you. It makes every request sign in, turns off
the shared-mailbox and load-a-server-file features that only make sense on
your own laptop, and keeps each account's rankings separate.

## 2 · Build the Android app (you run three commands)

```bash
cd clients/app
npm install -g eas-cli
eas login
eas init                                   # links the project; adds its id to app.json
eas build -p android --profile production  # about 15 minutes, in Expo's cloud
```

The build page gives you an `.aab` file. Download it.

Before the **first** upload, decide on two things that can't change afterwards:

- **The package name.** `app.json` says `com.careeros.app`. Play rejects a
  name someone else already uses, and you can never rename it. Something like
  `com.<yourname>.careeros` is safe.
- **The icon.** `assets/images/icon.png` and the `android-icon-*` files are
  still the Expo starter images. Play also wants a 512×512 icon and a
  1024×500 feature graphic for the listing.

To try it on your own phone first: `eas build -p android --profile preview`
gives an `.apk` you can install directly.

## 3 · Play Console (you)

1. **Create app** → name *CareerOS* (or yours), app, free.
2. **App content** (left menu, bottom). Each item has a form:
   - *Privacy policy*: `https://<your-service>.onrender.com/privacy`
   - *App access*: "All or some functionality is restricted". Give reviewers a
     test email and explain that the sign-in code arrives by email. The
     simplest route is an inbox you control, which you then share with them.
   - *Ads*: no.
   - *Content rating*: fill in the questionnaire (utility/productivity, no
     user-generated content shared publicly).
   - *Target audience*: 18 and over.
   - *Data safety*: see the answers below.
   - *Account deletion*: yes, accounts can be created. In-app path:
     Settings → Account → Delete account. Web link:
     `https://<your-service>.onrender.com/delete-account`
3. **Store listing**: paste the text below, then upload the icon, the feature
   graphic and at least two phone screenshots.
4. **Testing → Closed testing → Create track.** Upload the `.aab`, add your
   12 testers' Gmail addresses, send them the opt-in link. Keep it running
   14 days.
5. After 14 days, **Apply for production** (Dashboard). Google asks a few
   questions about the test. Approval usually takes a few days.

Later updates: `eas build -p android --profile production`, then
`eas submit -p android` uploads it for you (it goes to the internal track as
a draft, per `eas.json`).

### Data safety answers

| Question | Answer |
| --- | --- |
| Collects or shares user data? | Yes, collects. |
| Encrypted in transit? | Yes. |
| Users can request deletion? | Yes. |
| **Personal info → Email address** | Collected. Required. Purpose: account management, app functionality. |
| **Personal info → Name** | Collected (read from the résumé). Purpose: app functionality. |
| **Personal info → Other info** (work history, work authorization) | Collected. Purpose: app functionality. |
| **Files and docs** | Collected (the résumé). Purpose: app functionality. |
| Shared with third parties? | Yes, *Personal info* and *Files and docs* are shared with the employers you apply to, at your request. Processing by service providers (hosting, email, Anthropic) doesn't count as sharing under Play's definition. |
| Location, contacts, photos, device IDs, analytics | Not collected. |

### Store listing text

**Short description** (80 characters max)

> Your job search on autopilot: finds roles, tailors your résumé, applies, tracks.

**Full description**

> CareerOS runs your job search for you.
>
> Add your résumé once and tell it where you can work. From then on it:
>
> • Finds roles across job boards and company career pages, and ranks them by how well you fit.
> • Tailors a résumé for each role, using only facts you've confirmed, and fact-checks every line before it goes anywhere.
> • Applies for you, inside daily limits you set. By default every application waits for your yes.
> • Tracks each application and tells you what needs you next.
>
> You stay in charge:
> • It starts in a dry run, so you see what it would send before anything goes out.
> • "Ask before each send" is on until you switch it off.
> • It never invents experience, never guesses your visa status, and never gets around a CAPTCHA or a login. Postings that need one are prepared for you to submit yourself.
>
> Sign in with your email. No passwords. Delete your account and everything in it from Settings at any time.

**Category:** Business (or Productivity). **Tags:** job search, résumé, careers.

---

## What v1 leaves out on purpose

- **Reading replies from Gmail.** Reading someone's inbox is a restricted
  Google scope, which needs Google's paid security assessment before a public
  app can use it. The hosted server turns it off. Application status still
  updates from what the app sends and from what you mark.
- **iOS.** The same code builds for iPhone (`eas build -p ios`) once you have
  an Apple developer account ($99 a year).

## Before you invite strangers

- **AI cost.** With `ANTHROPIC_API_KEY` set, every user's agent chat and
  résumé tailoring is billed to your key. There is no per-user quota yet.
  Leave the key unset for the closed test if that matters.
- **Backups.** Check what your Render database plan backs up before real
  people rely on it; `render.yaml` starts on the smallest paid plan.
