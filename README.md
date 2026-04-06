# SpendLens 💸

> **Your finances. On your phone. Offline. Private.**

SpendLens automatically reads your Indian bank SMS messages and turns them into a clean, actionable spending dashboard — no bank login, no data upload, no subscription. Everything happens on your device.

---

## Why SpendLens?

Most finance apps ask you to share your bank credentials or upload statements. SpendLens doesn't.

It reads SMS messages your bank already sends you, parses them intelligently, and gives you a real-time picture of where your money is going — all without ever leaving your phone.

---

## Features

### 📲 Automatic SMS Parsing
- Supports **10+ Indian banks** — ICICI, HDFC, SBI, Kotak, Axis, IndusInd, Yes Bank, Paytm, PhonePe and more
- Detects debits, credits, refunds, and transfers
- Filters out OTPs, promotions, and noise automatically
- Deduplication — re-scanning never creates duplicate entries

### 🧠 Dual-Layer Intelligence
- **Rule-based parser** — regex patterns for instant, reliable extraction of amount, merchant, bank, channel, date
- **On-device AI** — Qwen local LLM for classifying ambiguous messages, no internet required

### 💹 3-Panel Swipe UI
| Swipe Right | Centre | Swipe Left |
|-------------|--------|------------|
| **Categories** | **Transactions** | **Analytics** |
| Breakdown by category with % bars | Full transaction list with filters | Period charts, run rate, trend vs previous period |
| Top merchants per category | Time filter: 1M / 3M / 6M / ALL | Week / Month / 3M / YTD tabs |
| Tap to filter main list | Category chips filter | Top merchants chart |

### 🏷️ Manual Tagging (TagSheet)
Tap any transaction to:
- Assign a category (Rent, Groceries, Food, Shopping, Transport, Health, Bills, Transfer, and more)
- Mark as **Expense**, **Received**, or **Don't Count** (for friend transfers, loans, rent forwarded)
- Read the full original SMS to make informed decisions

### 💱 Multi-Currency
- Automatically converts USD, EUR, GBP, AED, SGD, AUD and more to INR
- Foreign transactions show both original amount and INR equivalent
- Fixed rate table — no internet needed

### 🌑 Premium Dark UI
- Deep navy dark mode (CRED / Apple Card aesthetic)
- Elevated cards with subtle borders and shadows
- Neon green accent (`#00E87A`) for received/refund amounts
- Unclassified transactions visually distinct with dashed borders

---

## How It Works

```
Bank sends SMS
      ↓
isFinancialSMS() gate — drops OTPs, promos, alerts
      ↓
Rule-based parser — extracts amount, merchant, bank, date, type
      ↓
normalizeMerchant() — "BLKTSUPE" → "Blinkit"
      ↓
SQLite (expo-sqlite) — INSERT OR IGNORE deduplication
      ↓
On-device AI (optional) — category + scarcity nudge
      ↓
UI — FlatList + Analytics + Categories
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | React Native + Expo SDK 55 |
| Database | expo-sqlite (synchronous, on-device) |
| SMS Access | react-native-get-sms-android |
| Local AI | llama.rn + Qwen1.5-0.5B-Instruct |
| Language | JavaScript + TypeScript |
| Parsing | Named-group regex patterns |
| State | React hooks (useState, useMemo, useCallback) |

---

## Supported Banks

| Bank | Debit | Credit | Refund |
|------|-------|--------|--------|
| ICICI Bank | ✅ | ✅ | ✅ |
| HDFC Bank | ✅ | ✅ | ✅ |
| SBI | ✅ | ✅ | — |
| Kotak Mahindra | ✅ | ✅ | ✅ |
| Axis Bank | ✅ | ✅ | — |
| IndusInd Bank | ✅ | ✅ | — |
| Yes Bank | ✅ | ✅ | — |
| Paytm | ✅ | ✅ | — |
| PhonePe | ✅ | — | — |
| Generic UPI | ✅ | ✅ | — |

---

## Getting Started

### Prerequisites
- Node.js 18+
- Expo CLI
- Android device or emulator (iOS not supported — Apple restricts SMS access)

### Install

```bash
git clone https://github.com/mstdabla/SpendLensApp.git
cd SpendLensApp
npm install
npx expo run:android
```

### Permissions
The app requests `READ_SMS` permission on first launch. This is the only permission required.

---

## Project Structure

```
SpendLensApp/
├── App.js                          # Root component, 3-panel pager, state
├── src/
│   ├── db/
│   │   └── database.ts             # SQLite schema, migrations, CRUD
│   ├── parser/
│   │   └── MobileParser.ts         # Rule-based SMS parser, bank patterns
│   ├── screens/
│   │   ├── AnalyticsPanel.js       # Swipe-left: charts, run rate, trends
│   │   ├── CategoryPanel.js        # Swipe-right: category breakdown
│   │   └── TagSheet.js             # Bottom sheet for manual tagging
│   ├── services/
│   │   ├── aiService.js            # Local LLM integration (llama.rn)
│   │   └── BackgroundProcessor.ts  # Dynamic Power Strategy processor
│   └── utils/
│       ├── smsGatekeeper.ts        # Financial SMS filter
│       └── normalizeMerchant.ts    # Brand name normalisation (50+ rules)
└── script_parser/                  # Python prototype (reference only)
```

---

## Privacy

- ✅ Zero data sent to any server
- ✅ No account required
- ✅ No analytics or tracking
- ✅ SMS data never leaves your device
- ✅ SQLite database stored in app sandbox

---

## Roadmap

- [ ] Rule-based merchant → category mapping (remove AI dependency for categorisation)
- [ ] Monthly budget targets per category
- [ ] Google Drive backup / restore
- [ ] Search transactions
- [ ] Recurring transaction detection (Netflix, rent, subscriptions)
- [ ] CSV / PDF export
- [ ] Month-over-month comparison view
- [ ] Home screen widget

---

## License

MIT

---

*Built with ♥ for privacy-conscious Indians tired of giving their bank credentials to finance apps.*
