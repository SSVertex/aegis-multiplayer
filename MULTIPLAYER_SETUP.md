# AEGIS Online Multiplayer Fan Mod — Setup & Deployment Guide

> **Attribution & License:** Original game: **AEGIS by Mnilax** — Non-commercial multiplayer fan mod.
> Source: [https://github.com/Mnilax/aegis](https://github.com/Mnilax/aegis) · Author: [https://x.com/mnilax](https://x.com/mnilax)
> The original `LICENSE` file is preserved.

## Features
- **Online Multiplayer:** Real-time player sync via Supabase Realtime (with automatic local multi-tab fallback when Supabase credentials are not configured).
- **Unique Pilot Names:** Duplicate usernames are rejected; names are released automatically on sign-out, tab close, or disconnect.
- **Name Tag Rule:** Only other pilots' name tags are displayed above their suits — your own name is never shown on your screen.
- **Cosmetic Armor Skins (No Stat Changes):** Mark IV, Mark VI, Mark VII, Mark XLII, Mark XLVI, Mark L, Mark LXXXV, Superior Iron Man, and Ultimate Iron Man palettes, synced across multiplayer.
- **5-Minute World Reset:** Synchronized 300-second countdown resets world damage/debris back to initial state without disconnecting or moving players.
- **Safe Zones & PvP Damage:** Outside Safe Zones, players can damage each other and the environment. Inside Safe Zones, all player damage and environment destruction are blocked in both directions, displaying a minimal shield badge. A defeated pilot respawns after a short delay at a random grounded spawn point with brief spawn protection.
- **Fire-Mode Scaling & Balanced Destruction:** Damage and crater radius scale by firing mode (single pulse, twin beam, rotary burst, explosive orb, shock wave, dive slam, heavy fracture), suppressing excessive ground shattering.
- **Persistent Settings:** Preferences (username, skin, HUD options, optional backend override) are saved in browser `localStorage`.

## Supabase Setup (Free Tier)
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Open **Project Settings → API** and copy your **Project URL** and **anon public** key. (Never expose `service_role` in frontend env vars.)

## Vercel Deployment
1. Import your GitHub fork into [vercel.com](https://vercel.com).
2. `vercel.json` is preconfigured (`buildCommand: npm run build`, `outputDirectory: dist`).
3. Add Environment Variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy and attach your custom domain (e.g. `aegismultiplayer.vercel.app`).

## Local Development
```sh
npm ci --ignore-scripts --include=dev --no-audit --no-fund
npm run build
npm run check
npm test
npm start
```
Open `http://127.0.0.1:4173/` (or double-click `dist/AEGIS.html`).
