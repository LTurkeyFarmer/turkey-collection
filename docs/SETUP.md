# One-off setup (owner) — about 20 minutes, no card needed

Do this signed in with the **farm's Google account** (the same one that owns Farm Jobs).
This app gets its **own** Firebase project, so its security rules can never overwrite Farm Jobs' rules.

Firebase's menus moved in 2026, so the links below go straight to each page. Replace `PROJECT-ID` with the
project ID from step 1 (or send Claude the ID and ask for the exact links).

1. **Create the project**: https://console.firebase.google.com/ → **Create a project** → name `Turkey Collection`
   → note the **Project ID** it shows under the name (e.g. `turkey-collection-ab12c`) → turn **off** Google Analytics
   → Create. Stay on the free **Spark** plan (never add a card).
2. **Turn on Google sign-in**: https://console.firebase.google.com/project/PROJECT-ID/authentication/providers →
   Get started → **Google** → Enable → pick a support email → Save.
3. **Allow the website address**: https://console.firebase.google.com/project/PROJECT-ID/authentication/settings →
   Authorised domains → Add domain → `lturkeyfarmer.github.io` → Add.
4. **Create the database**: https://console.firebase.google.com/project/PROJECT-ID/firestore → Create database →
   Standard edition → location **europe-west2 (London)** (can't be changed later) → **Production mode** → Create.
5. **Lock it down**: same page → **Rules** tab → delete what's there → paste the whole of
   [`firestore.rules`](../firestore.rules) → **Publish**.
6. **Register the web app**: https://console.firebase.google.com/project/PROJECT-ID/settings/general → Your apps →
   **Web icon `</>`** (NOT Android/iOS — those ask for SHA fingerprints, which this doesn't need) → nickname
   `Turkey Collection web` → leave "Firebase Hosting" **unticked** → Register app. Send Claude the `apiKey`,
   `appId`, `messagingSenderId` and project ID shown (public identifiers, not passwords).
**Done 19 Dec 2026:** project created — ID `turkey-collection-5f783`, number `481172829238` — and the web-app
values from step 6 are already in `src/config.js`.

7. **Google button for iPhones/iPads**:
   https://console.cloud.google.com/apis/credentials?project=turkey-collection-5f783 →
   OAuth 2.0 Client IDs → **Web client (auto created by Google Service)** → Authorised JavaScript origins →
   **Add URI** → `https://lturkeyfarmer.github.io` → **Save**. Send Claude the **Client ID** (starts with
   `481172829238-` and ends in `.apps.googleusercontent.com`; public, not a secret). Never send the client *secret*.
   If that client isn't listed yet, do step 2 (turn on Google sign-in) first — enabling it creates the client.
8. **Turn on the website**: https://github.com/LTurkeyFarmer/turkey-collection/settings/pages →
   Source: **GitHub Actions**. Then re-run the last deploy:
   https://github.com/LTurkeyFarmer/turkey-collection/actions → latest run → **Re-run all jobs**
   (the first deploy failed only because Pages wasn't on yet).

Once Claude has put the Client ID in `src/config.js` and the deploy has run (~2 min):

9. Open https://lturkeyfarmer.github.io/turkey-collection/ , sign in with the **farm's Google account**, and press
   **"I'm the owner"** straight away (the first person to press it becomes the owner, and it can't be changed
   from the app).
10. Admin → **Customers** → upload the customer spreadsheet → check the problems list → **Save this list**.
11. Check the data landed: https://console.firebase.google.com/project/turkey-collection-5f783/firestore/data
    should show `settings`, `customers` (and later `staff`, `orders`).

If sign-in says **"API key not valid"**: compare `apiKey` in `src/config.js` with
https://console.firebase.google.com/project/turkey-collection-5f783/settings/general (typed from a screenshot;
the characters checked were the `0` 7th from the end, and `I`, `O` 3rd and 2nd from the end).
If it says **"unauthorized domain"**: redo step 3.

## Adding staff
1. Send staff the link. They sign in with Google and see "An admin needs to let you in".
2. Admin → **Staff** → pick their job (**Check-in**, **Pickup** or **Admin**) → **Let in**.
3. Pickup iPad: sign it in with one farm Google account set to **Pickup**. Open the link in Safari, tap
   Share → **Add to Home Screen**, then on the day open it and tap **Start** (turns on the ping and keeps the
   screen awake). Turn the iPad's silent switch / volume up.

## Test mode (every year)
The app starts in **TEST MODE** (striped banner on every screen). Everything works normally, but check-ins are
marked as test and the dashboard only shows test data.
1. Rehearse with real phones and the iPad: check in made-up cars, load them on the iPad.
2. Re-upload the final customer spreadsheet if it changed.
3. Admin → **Settings** → **Finish testing** → type DELETE. Test check-ins are deleted; real ones (and past years)
   are never touched. From now on everything is recorded for real.
4. Next year: Admin → Settings → **Turn test mode on**, upload the new list, rehearse, Finish testing.

## Comparing years
Admin → **Years**: each year's pickup days side by side (Day 1 = first date with check-ins, Day 2 = second — the
dates can move). Busiest 15 minutes, first/last car, average wait, and a chart per day on the same scale.
If a year was run on WhatsApp instead: Admin → **WhatsApp import** → upload the export → **Save as history**.

## Try it with no setup at all
https://lturkeyfarmer.github.io/turkey-collection/?demo — runs entirely in one browser with made-up customers.
Open check-in and pickup in two tabs of the same browser (or use the Admin / Check-in / Pickup links at the top).
Nothing is shared between devices in demo mode.

## Handing the app to a new owner (and them on to the next)
There are three layers. The in-app step is enough for running collection day; the other two matter if the new
owner should also control the code and the Firebase project.

**1. In the app (owner role)** — no codes or links to leak; the new owner proves who they are by signing in.
1. New owner opens https://lturkeyfarmer.github.io/turkey-collection/ and signs in with **their own** Google account.
2. You: Admin → **Staff** → let them in (any job).
3. You: Admin → **Settings** → **Owner** → pick them → tick/untick "Keep me as an admin" → **Offer ownership**.
4. They open the app (or refresh) → **"Become the owner?"** → **Accept**. The offer expires after 7 days and you
   can cancel it until they accept. Only the person you picked can accept (enforced by `firestore.rules`).
5. They can then remove you on the Staff tab, and later hand it on the same way.

**2. Firebase project** (`turkey-collection-5f783`): https://console.firebase.google.com/project/turkey-collection-5f783/settings/iam →
Add member → their Google account → role **Owner**. (Lets them publish rules and recover the app.)
Remove yourself afterwards if you should no longer have access.

**3. Code** (GitHub `LTurkeyFarmer`): only needed if they will change the app. The repo lives on the farm's GitHub
account, so whoever holds that account controls the code.

**Lost owner (left, lost their Google account):** someone with Firebase project access opens
https://console.firebase.google.com/project/turkey-collection-5f783/firestore/data → `settings` → `app` → edit
`ownerUid` to the new person's user ID (Firebase console → Authentication → Users → User UID column).
