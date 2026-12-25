# OmniDrop π

Hyperlocal delivery, quick shopping and neighborhood errands inside **Pi Browser**. The pilot runs in Mar del Plata, Argentina, on **Pi Testnet**.

**Try the pilot:** <https://omnidrop-git-testnet-taro-36e3.vercel.app>

Open the link in Pi Browser to sign in and pay with Test-Pi. In any other browser you can explore the four roles with the open demo, which uses a simulated balance and local data.

> OmniDrop does not move real Pi. Mainnet orders and payments are blocked in the server code until they are reviewed and explicitly enabled.

## What it does

A customer buys from a nearby store or asks for an errand. The store prepares the order and a rider from the area delivers it. Each handover is confirmed with a PIN or a QR code.

| Module | For | Main features |
|---|---|---|
| **Customer** | Neighbors | Stores and products, cart, delivery point confirmed on the map, Pi payment, live order tracking, chat with the rider, errands between two addresses |
| **Merchant** | Local stores (owner and counter) | Order board, preparation times, pauses and opening hours, catalog and promotions, pickup code |
| **Rider** + **OmniDrop GPS** | Couriers | Shifts, available orders, route map, earnings; the Android companion keeps GPS and the order alarm working with the screen off |
| **Admin** (`/admin`) | OmniDrop team (owner and support) | Operator approval and revocation, fees and platform settings, promotions, order and system monitoring |

The interface is available in 51 languages, including right-to-left scripts. Prices are shown in local currency next to their amount in Pi, and the exchange rate is locked for each order.

## Architecture

```text
Pi Browser ── Next.js app (Vercel) ── API routes ──┬── Supabase (PostgreSQL)
                                                   └── Pi Platform API (Testnet)
OmniDrop GPS (Android) ── /api/rider-device/poll ──┘
```

| Layer | Technology |
|---|---|
| Web app | Next.js 15 (App Router), React 19, strict TypeScript, Tailwind CSS 4 |
| Maps | Leaflet and OpenStreetMap; address search through the server |
| Server | Next.js API routes, the only code that reads or writes the database |
| Data | Supabase, with row level security closed to public clients |
| Payments | Pi SDK in the browser, approval and completion on the server |
| Android companion | Native Android service in `rider-companion/` |

```text
app/                    Pages (/ and /admin) and API routes
components/omnidrop/    Screens of each role and shared pieces
contexts/               Pi session, platform settings, store and rider operations
lib/omnidrop/           State, order rules, pricing, opening hours, sync
lib/i18n/               Translations (51 languages)
rider-companion/        OmniDrop for Android
supabase/schema.sql     Database schema
scripts/                Automated checks and server simulations
```

### How a store purchase works

1. The server calculates the quote: products, delivery fee and exchange rate.
2. The customer approves the payment in Pi Browser.
3. Before approving it, the server checks the amount, the quote and that the store is open.
4. The store accepts and prepares the order. A rider on an active shift takes it.
5. The pickup and the delivery are confirmed with codes that the server verifies.

## OmniDrop for Android (optional)

Everything can be evaluated in Pi Browser without installing anything. Pi Browser cannot keep sending the location with the screen off: the Android app does it during an active shift, and sounds an alarm when there is a new order.

Since v1.3.0 the app also opens the whole OmniDrop web in an isolated WebView, with the free demo of the four roles. Since v1.3.1 the person can connect their Pi account once: the app shows a code (5 minutes, one use), they confirm it in Pi Browser, and the app gets a session of its own for Customer, Merchant, Rider and Admin on Testnet. Test-Pi is still paid in Pi Browser.

Three apps, one per role (the same web, fixed on its module):

- [OmniDrop, for customers](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-cliente.apk)
- [OmniStore, for merchants](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-comercios.apk)
- [OmniRider, for riders](https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-pi-rider.apk)

- The rider links the phone from the Rider profile with a temporary credential.
- Build instructions: [rider-companion/README.md](rider-companion/README.md)

## Security

- **Identity:** the Pi access token is verified with the Pi Platform API. The server then issues its own signed session. The Android app gets one only after an explicit confirmation in Pi Browser: it lasts 30 days (12 hours for platform staff) and is closed by signing out on every device.
- **Roles:** the server reads the role and its status from the database on every request. Hiding a button is never the only control.
- **Prices:** amounts, distances and delivery fees are calculated on the server. Values sent by the device are ignored.
- **Orders:** each role can change only its own part of an order. During a delivery, customers, stores and riders cannot change the address, the phone or another person's events.
- **Riders:** a paused, suspended or off-shift rider cannot take orders.
- **Privacy:** a rider sees an approximate area until taking the order. The customer sees the rider's position only after pickup.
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

- Store purchases use real Test-Pi payments. Errands still use a simulated balance and do not charge the Pi wallet.
- The split between store, rider and platform is a calculation. OmniDrop does not offer escrow or automatic settlement, and refunds are processed by hand.
- Distances are measured in a straight line, not along the streets.
- Customers and stores do not receive notifications while the app is closed.
- The Android companion is distributed as an APK. There is no iPhone version.
