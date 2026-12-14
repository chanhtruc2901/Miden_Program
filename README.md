# Miden Fit — Track it for Mi

An English-language multi-client workout tracking, **RPE / Est. 1RM Autoregulation**, **117-Exercise Movement Science & Mobility Library**, and 2-way Google Sheets PWA built for Coach Aiden and trainees.

## What's New

- **Rebrand & Logo (`Track it for Mi`):**
  - Updated PWA (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`) and header branding with the double-line `M` + terracotta dot emblem on `#F5EEE4` warm cream, paired with the **`Track it for Mi`** slogan.
- **Full English Interface & Timer-Free Streamlined Flow:**
  - Every view, modal, status pill, coaching cue, toast, and synced weekday/week display label runs in clean English.
  - Removed the floating rest timer and `ntfy` timer alerts so set logging is distraction-free with a single tap.
- **117-Exercise Movement Science V3 Library & Live Coach Controls:**
  - Embedded **117 exercises (`EX-01` → `EX-88` & `MOB-01` → `MOB-29`)** — **86 Resistance / Corrective / Conditioning** + **31 Mobility** (including `EX-55`, `EX-56`) — with biomechanics notes, technique cues & common faults, muscle-group filters, **Phase 1–3**, and **5 Audience Presets** (*Office Posture, Postpartum Recovery, Women 40+, Injury Rehab, Runners / Flat Feet*).
  - **Live Floor Coaching:** Tap **`📚 Browse Library (117)`** to multi-select exercises (or save custom templates locally); tap **`✏️ Edit / Remove`** to reorder (`▲ / ▼`), **Swap in-place (`🔄 Swap`)**, **2-tap Quick Delete**, or **Bulk Multi-Delete**. Mobility sets are automatically separated from Hypertrophy Working Sets in Weekly Training Volume.
- **Multi-Client Management:** Tap the trainee chip (`👤 Bé Mi ▾`) below `Track it for Mi` to switch clients, add a new client (blank schedule, clone template, or smart scan a Google Sheet tab), edit settings, or delete from device.
  - **Bé Mi** (default client) keeps her existing tabs (`App_State_DB!A1` & `App_Workout_Logs`).
  - **New clients** support shared-sheet (`App_Clients_DB` / `Logs - <Client>`), dedicated Apps Script Web App URL, or local-only storage, with Smart Scanner tab isolation and a bridge `BRIDGE_VERSION = 6` safety check.
- **Zero-CDN Offline Performance:** Pure Vanilla CSS in **Pantone Warm Neutrals** (`#E6DCCC` / `#3A2819`), `manifest.json`, `sw.js` (`miden-fit-pwa-v7.0`), and `≥ 16px` input font sizes to prevent iOS Safari auto-zoom.

## Installing on iPhone (PWA)

1. Open the GitHub Pages URL in **Safari** on iPhone.
2. Tap **Share** in the bottom toolbar → **Add to Home Screen**.
3. Launch the new **Miden Fit** `M` icon from the Home Screen for full-screen offline use.
