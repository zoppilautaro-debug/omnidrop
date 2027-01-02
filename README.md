# OmniDrop π

Hyperlocal delivery, quick shopping and neighborhood errands inside **Pi Browser**. The pilot runs in Mar del Plata, Argentina, on **Pi Testnet**.

**Contest entry (Pi Mainnet):** <https://omnidrop9610.pinet.com>
Pi sign-in and browsing are open; orders and payments are blocked.

**Try the pilot (Pi Testnet):** <https://omnidrop-git-testnet-taro-36e3.vercel.app>
Open it in Pi Browser to sign in and pay with Test-Pi.

Both sites have an open demo of the four roles, with a simulated balance and local data. It works in any browser.

### Quick tour for evaluators: under 2 minutes

Open the contest entry and start the demo. In Pi Browser, use the card on Home. Then change roles with the tabs at the top; the username and PIN are already filled in.

1. **Customer:** open a store, add a product, open the cart and pay with the simulated balance.
2. **Merchant:** accept the order and mark it as ready.
3. **Rider:** turn on high demand in the tools and start the shift. Accept the order, then confirm the pickup and the delivery with their codes.
4. **Admin:** open the order audit to see the calculated share of the store, the rider and the platform.

> OmniDrop does not move real Pi. Mainnet orders and payments are blocked in the server code until they are reviewed and explicitly enabled.

## What it does

A customer buys from a nearby store or asks for an errand. The store prepares the order and a rider from the area delivers it. Each handover is confirmed with a PIN or a QR code.

| Module | For | Main features |
|---|---|---|
| **Customer** | Neighbors | Stores and products, cart, delivery point confirmed on the map, Pi payment, order tracking in four stages with the rider on the map after pickup, chat with the rider, errands between two addresses |
| **Merchant** | Local stores (owner and counter) | Own store from the sign-up, shown to customers once it is approved, order board, preparation times, pauses and opening hours, catalog and promotions, pickup code |
| **Rider** | Couriers | Shifts, available orders, route map, earnings; the OmniRider app for Android keeps GPS and the order alarm working with the screen off |
| **Admin** (`/admin`) | OmniDrop team (owner and support) | Review of each new store and rider, access revocation, fees and platform settings, promotions, order and system monitoring |

The interface is available in 51 languages, including right-to-left scripts. Prices are shown in local currency next to their amount in Pi, and the exchange rate is locked for each order.

## Architecture

```text
Pi Browser ── Next.js app (Vercel) ── API routes ──┬── Supabase (PostgreSQL)
                                                   └── Pi Platform API (Testnet)
OmniRider (Android) ── /api/rider-device/poll ─────┘
```

| Layer | Technology |
|---|---|
| Web app | Next.js 15 (App Router), React 19, strict TypeScript, Tailwind CSS 4 |
| Maps | Leaflet and OpenStreetMap; address search through the server |
| Server | Next.js API routes, the only code that reads or writes the database |
| Data | Supabase, with row level security closed to public clients |
| Payments | Pi SDK in the browser, approval and completion on the server |
| Android apps | Three apps from one codebase in `rider-companion/`: the web app in an isolated WebView and, for riders, a native GPS service |

```text
app/                    Pages (/ and /admin) and API routes
components/omnidrop/    Screens of each role and shared pieces
contexts/               Pi session, platform settings, store and rider operations
lib/omnidrop/           State, order rules, pricing, opening hours, sync
lib/i18n/               Translations (51 languages)
rider-companion/        The three Android apps
supabase/schema.sql     Database schema
scripts/                Automated checks and server simulations
```

### How a store purchase works

1. The server calculates the quote: products, delivery fee and exchange rate.
2. The customer approves the payment in Pi Browser.
3. Before approving it, the server checks the amount, the quote and that the store is open.
4. The store accepts and prepares the order. From that moment a rider on an active shift can take it and head to the store.
5. The customer follows four stages: the store prepares the order, the rider picks it up, it is on the way, delivered. The live map opens only after the pickup.
6. The pickup and the delivery are confirmed with codes that the server verifies.

## How OmniDrop earns

| Who | From a store order |
|---|---|
| Store | The products, minus OmniDrop's commission |
| Rider | The whole delivery fee: by default 0.50 π up to 2 km, 0.75 π up to 4 km, then 1 π plus 0.15 π per extra km |
| OmniDrop | A commission on the products: 5 % by default |

The owner changes these values in `/admin`, without a new release.

**No order paid with Pi leaves OmniDrop in the red.** The two things it gives away come out of its commission, so each one is limited by it:

- **Free delivery** applies only when the commission of that purchase covers the rider's fee. The app shows the minimum purchase next to the offer: 10 π for a trip of up to 2 km with the default values.
- **The rider's level bonus** never goes over what OmniDrop keeps of that order. Errands leave no commission, so they have no bonus.

The rider's delivery fee is never cut. `scripts/test-critical-rules.mjs` checks the rule for every product of the base catalog, with several quantities, distances, offers and rider levels. It covers each order on its own, before fixed costs such as servers and support.

## OmniDrop for Android (optional)

Everything can be evaluated in Pi Browser without installing anything. The Android apps add what a browser cannot do. OmniRider keeps sending the location with the screen off during an active shift and sounds an alarm when there is a new order. OmniStore keeps the screen on at the counter.

There are three apps, one per role. Each one opens the same web app, fixed on its own module:

- [OmniDrop, for customers](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-cliente.apk)
- [OmniStore, for merchants](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-comercios.apk)
- [OmniRider, for riders](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-pi-rider.apk)

How they work with Pi Browser (v1.5.4):

- **Pi account:** it is linked in two taps. The app opens Pi Browser, the person confirms there, and the app gets a session of its own. A one-time code, valid for 5 minutes, is the fallback.
- **Payment:** the customer fills the cart in the app and pays for it in Pi Browser, on a screen that shows only that payment, and then goes back to the app.
- **Rider GPS:** the rider links the phone from the Rider profile with a temporary credential, separate from the Pi session.
- **Updates:** from v1.5.4 each app downloads its new version, checks it and installs it from a small notice with one button, without going through the browser. The first time Android asks for a permission. The notice waits while the person is on a shift, answering an order or buying, and the session is kept.
- **Demo:** without a Pi account, each app also opens the free demo.
- Build instructions: [rider-companion/README.md](rider-companion/README.md)

## Security

- **Identity:** the Pi access token is verified with the Pi Platform API. The server then issues its own signed session. An Android app gets one only after an explicit confirmation in Pi Browser: it ends after 30 days without using the app, or at once by signing out on every device. The admin panel never opens with it: it needs a Pi Browser session, which lasts 12 hours.
- **Roles:** the server reads the role and its status from the database on every request. Hiding a button is never the only control.
- **Prices:** amounts, distances and delivery fees are calculated on the server. Values sent by the device are ignored.
- **Orders:** each role can change only its own part of an order. During a delivery, customers, stores and riders cannot change the address, the phone or another person's events.
- **Riders:** a paused, suspended or off-shift rider cannot take orders. No shift lasts more than 8 hours.
- **Privacy:** a rider sees an approximate area until taking the order. The customer sees the rider's position only after pickup.
- **Stores:** a new store stays hidden until the owner of OmniDrop approves it. The email, the phone and the proof photo of its merchant never reach the customers.
- **Custody:** pickup and delivery codes are limited to five attempts and checked on the server.
- **Secrets:** keys live only in the environment variables of the server. Operator passwords are stored as scrypt hashes.

Please report a vulnerability privately to the repository owner instead of opening a public issue with the details.

## Run it locally

You need Node.js 22.15 or later and pnpm.

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

With `NEXT_PUBLIC_OMNIDROP_ENV=demo_local` the app runs with demo data and needs no keys. `.env.example` explains the variables for the Testnet pilot.

| `NEXT_PUBLIC_OMNIDROP_ENV` | Behavior |
|---|---|
| `demo_local` | Demo with a simulated balance |
| `pi_testnet` | Pilot: Pi sign-in and Test-Pi payments |
| `pi_mainnet` | Exploration only: Pi sign-in and browsing; orders and payments are blocked |

### Checks

```bash
pnpm exec tsc --noEmit --incremental false
node --no-warnings --test scripts/test-critical-rules.mjs
node --no-warnings --experimental-strip-types scripts/simulations/run-all.mjs
node --no-warnings --experimental-strip-types --test scripts/test-i18n.mjs
node --no-warnings --experimental-strip-types scripts/check-i18n.mjs
```

The simulations run the real API routes against an in-memory database and a simulated Pi API, without network access.

## Current limits

- Store purchases are paid with real Test-Pi from the Pi wallet. Errands still use a simulated balance, shown in the app as "Demo balance", and do not charge the wallet.
- The split between store, rider and platform is a calculation. OmniDrop does not offer escrow or automatic settlement, and refunds are processed by hand.
- Distances are measured in a straight line, not along the streets, so arrival times are estimates.
- Customers and stores do not receive notifications while the app is closed.
- Product photos added by a store stay on the phone that added them.
- The Android apps are distributed as APK files, outside Google Play. There is no iPhone version.
