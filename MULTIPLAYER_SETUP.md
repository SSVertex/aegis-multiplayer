# AEGIS Online Multiplayer Fan Mod — Setup & Deployment Guide

> **Live Demo:** [https://aegis-multiplayer.vercel.app](https://aegis-multiplayer.vercel.app)  
> **Attribution & License:** Original game: **AEGIS by Mnilax** — Non-commercial multiplayer fan mod.  
> Source: [https://github.com/Mnilax/aegis](https://github.com/Mnilax/aegis) · Author: [https://x.com/mnilax](https://x.com/mnilax)  
> The original `LICENSE` file is preserved.

## Features
- **Online Multiplayer:** Real-time player sync via Supabase Realtime (with automatic local multi-tab fallback when Supabase credentials are not configured).
- **Unique Pilot Names:** Duplicate usernames are rejected; names are released automatically on sign-out, tab close, or disconnect.
- **Name Tag Rule:** Only other pilots' name tags are displayed above their suits — your own name is never shown on your screen.
- **Armor Skins & Abilities:** Default suit, Mark XLII, and Grey are cosmetic only. Seven patterned skins (Cyber Neon, Gold Obsidian, Arctic Camo, Crimson Carbon, Solar Flare, Stealth Hex, Plasma Cobalt) add distinct special abilities on key **8** with cooldown hints on the HUD and in the picker. Abilities and their effects sync to all players and respect Safe Zones. Unknown skin ids fall back to Default.
- **5-Minute UTC World Reset:** Fixed UTC 300-second cycle keeps the countdown synchronized across all clients and resets world damage/debris cleanly without disconnecting or moving players.
- **Visible Safe Zones & PvP Damage:** Thin translucent green ground/deck rings mark the exact Safe Zone boundaries (including the moving Meridian Skyport deck). Outside Safe Zones, players can damage each other and the environment; inside, all player damage and environment destruction are blocked in both directions with a minimal shield badge. Defeated pilots respawn after a short delay at a random grounded spawn point with brief spawn protection.
- **Non-Freezing Online ESC Menu:** Opening the pause menu online releases local input while keeping the simulation, world reset timer, and remote players running live in the background.
- **Fire-Mode Scaling & Balanced Destruction:** Damage and crater radius scale by firing mode (single pulse, twin beam, rotary burst, explosive orb, shock wave, dive slam, heavy fracture) tuned to a balanced middle ground without permanent indestructible rim sections.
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
4. Deploy and attach your custom domain (e.g. `aegis-multiplayer.vercel.app`).

## Local Development
```sh
npm ci --ignore-scripts --include=dev --no-audit --no-fund
npm run build
npm run check
npm test
npm start