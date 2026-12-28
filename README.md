# Waypost

A private trip planner that installs on Windows, Mac, iPhone and iPad. It holds many trips and keeps them in sync. Saved trips open without internet.

Your trips are never in this code. They live on your devices and in your own Firebase account.

## What it costs

Nothing. No step below needs a payment card. If a page asks for one, stop: you are on the wrong option.

| Job | Service | Plan |
| --- | --- | --- |
| Sign-in and sync | Firebase | Spark (free) |
| Web address | GitHub Pages | Free with a public repository |
| Map, search, opening hours | OpenStreetMap services | Free, for light personal use |
| Drive times | OSRM, run by FOSSGIS | Free, for light personal use |
| Directions | Google Maps links | Free, no account key |

## Set it up once

### 1. Private sign-in and sync

1. Go to console.firebase.google.com and create a project. Keep the Spark plan. Google Analytics is not needed.
2. Open **Authentication**, choose **Get started**, and turn on **Email/Password**.
3. Under **Users**, choose **Add user**. Enter your email and a strong password. This is your sign-in.
4. Under **Settings**, **User actions**, turn off **Enable create (sign-up)**, so nobody else can make an account.
5. Open **Firestore Database** and create a database in production mode, in a region near you.
6. Under **Rules**, replace everything with the contents of `firestore.rules` and publish.
7. In **Project settings**, **Your apps**, add a web app. Copy the `firebaseConfig` values into `public/config.js`:

```js
window.WAYPOST_CONFIG = {
  firebase: { apiKey: '…', authDomain: '…', projectId: '…', appId: '…' },
};
```

These values only name your project. The password and the rules in step 6 protect your trips.

### 2. Web address

1. Put this folder in a **public** GitHub repository. Free accounts can only publish a web address from a public one. It holds the app, never your trips.
2. In the repository, open **Settings**, **Pages**, and set **Source** to **GitHub Actions**.
3. Each change to `main` is tested and published to `https://<your name>.github.io/<repository>/`.

### 3. Install it

- **iPhone and iPad:** open the address in Safari, tap **Share**, then **Add to Home Screen**.
- **Windows:** open it in Edge or Chrome and choose **Install** in the address bar.
- **Mac:** in Safari choose **File**, **Add to Dock**. In Chrome choose **Install** in the address bar.

Sign in once on each device while online.

## Compare routes

- **Options** save different versions of one trip. Tap **Option A** or **Option B** to switch the whole app. **Compare** shows nights, hotel dates, drive times, days and problems side by side.
- **Compare** also has **Delete** for any option you are not using. Your route, hotels and costs stay.
- A new start date in **Edit route** asks whether only the first city changes, or the whole trip moves.
- Each option keeps its own nights, city order and day plan. Flights, hotels, the car and saved places are shared.
- **Lock** a city in **Edit route** to stop any change that would move its dates. Flights can be locked too.
- **Hotel ideas** stay marked “Idea, not booked” until you say you booked one. Parking shows as yes, no or unconfirmed, with its source.

## Add a hotel from Booking.com

In **Add hotel** or **Edit**, paste what Booking.com gives you when you share a hotel. The app reads the name from the message, and the dates from a full link, then looks up the address on the map. Booking.com does not let other apps read its pages, so prices, parking and check-in times are typed by hand. Confirmation pages are refused.

## Remove suggestions

Hotels that are not booked have a **Remove** button, and a city with several ideas has one button for all of them. Saved places without a day have an **✕** in the plan and the map list. For anything planned or booked, open it and choose **Remove**. **Undo** shows for a few seconds.

## Costs

- Put what you paid on each hotel, flight and car, and add other spending such as food and tickets. The **Costs** page adds it all up. It tracks one person's spending and never divides it by the number of people.
- **Paid partially** takes the full amount and what you have paid so far, and works out what is left. The total counts only what is paid, with what is still to pay shown under it.
- **Also show in** puts a second currency under every amount, using the rate you typed. `home` in `public/config.js` sets the usual one.
- Hotels that are only ideas never count.
- Amounts can be in different currencies. You type the exchange rate; the app never guesses one, and shows the amounts apart until it has it.

## How it checks things

- **Places** come from OpenStreetMap listings, each with a link. You can also type one in.
- **Halal status** is “Unconfirmed” until you record how you checked, the web page if there is one, and the date. A map tag alone never counts as confirmed.
- **Opening hours** show their source and date checked. Every planned place is tested against its actual date, including public holidays. Missing hours show as “to check”, never as open.
- **Left out:** bars, pubs, clubs, casinos, places that sell or are listed as serving alcohol, and names that suggest them. Many listings do not mention alcohol, so ask if it matters.
- **Booking references and ticket numbers** are refused when you save a form and removed from trip files you open.

## Copy from Money Tracker

If `money` is set in `public/config.js`, **Costs** can copy trip spending from the owner's separate Money Tracker app.

- Sign in once per device with that app's login. Its password is never stored here.
- It only reads trip spending, and never writes to Money Tracker.
- It copies by itself when Costs opens. Every entry has a fixed id, so it cannot be copied twice.
- Entries that match a hotel, flight, car or spending already in the trip are left out and listed under **left out**, with **Add anyway**.
- Edits and deletions in Money Tracker follow. A copy you remove here stays removed.

The rules are in `src/core/moneycopy.js`. `npm run e2e:money` needs a second emulator, see the top of `test/e2e-money.mjs`.

## If it does not say Synced

Tap the message for the reason. **Offline** means no request gets through. **Sync is blocked** means the internet works but something on the device, usually an ad blocker or VPN, stops live updates. The app keeps your changes and keeps trying.

## Limits

- The background map needs internet. OpenStreetMap does not allow saving it for offline use. Pins, plans and details still work.
- Drive times ignore traffic.
- Changing the route does not change real bookings. The app tells you which ones to change.

## For developers

`npm ci`, then `npm test` (logic), `npm run build` (output in `dist`), `npm run serve` (local copy).

The two-device test needs the Firebase emulators and Playwright: run `firebase emulators:start --project demo-waypost`, then `EMULATOR=1 OUT=dist-emu npm run build` then `npm run e2e`, `npm run e2e:options`, `npm run e2e:costs` and `npm run e2e:sync`.
