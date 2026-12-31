# Baari Live — Real Full-Stack Salon Booking & Queue Platform (MongoDB Atlas)

Production-ready **Express + MongoDB Atlas + JWT RBAC + SSE Realtime + React/Vite** platform.

## Key Architecture
- **Database**: Dedicated **`baari_salon`** database on your MongoDB Atlas cluster (configured ONLY inside `server/.env` — never exposed to frontend or git).
- **Zero Fake Seed Data**: Only the **4 Subscription Plans** (`Demo` ₹0, `Starter` ₹199, `Pro` ₹349, `Advance` ₹599) and the **1 Super Admin account** are auto-created on server boot. You add real salons, services, employees (with 4-digit PIN login), and holidays through the live portals!
- **Real Role-Based Login & Registration**:
  - **Super Admin** (`admin@baari.app` / `Baari@2026` — change immediately in `server/.env`): Manages Plans, Feature Access Control flags, custom salon prices, overrides, dues & renewals.
  - **Salon Owner**: Register New Salon (with real GPS capture!) / Login. Manages services, prices, staff PINs, attendance, leave approvals, holiday calendar, cash approvals, private ratings, QR poster & swap alarms.
  - **Staff (Karigar)**: Login with `Salon + Mobile + 4-digit PIN`. Strict **name-only customer privacy** — shows services done & total earning given to salon today.
  - **Customer**: Login / Sign Up / **QR Quick Join** (no password). Real `navigator.geolocation.watchPosition` live GPS distance tracking synced to MongoDB + automatic post-service private rating popup.
- **Realtime**: Server-Sent Events (`/api/events`) pushes instant queue/alarm/rating updates across all connected browsers/phones.

## Run Locally (Single Command!)

### 1. Install Everything Once (Root Folder)
```powershell
cd c:\Users\Abhishek\Desktop\Projects\baari-salon-live
npm install
```

### 2. Start BOTH Backend (MongoDB Atlas + API :4000) & Frontend (Vite :5173)
```powershell
npm run dev
```
Open `http://localhost:5173`. Logs appear cleanly prefixed with `[API]` and `[WEB]`. Vite automatically proxies `/api/*` → `http://localhost:4000`.

## Production Deployment (Single Server / Render / Railway / VPS)
```powershell
npm run build
npm start
```
`server/index.js` serves both `/api/*` AND the built `dist/` React app on one port!
> Security reminder: Rotate `JWT_SECRET`, `SUPER_ADMIN_PASSWORD`, and your MongoDB Atlas password if shared publicly.
