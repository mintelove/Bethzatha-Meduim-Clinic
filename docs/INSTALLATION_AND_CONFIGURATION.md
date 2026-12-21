# Betezata Medium Clinic Management System — Installation & Configuration Guide

## 1. Prerequisites
- **Node.js**: v20.0.0 or newer (`node -v`)
- **npm**: v10+ (`npm -v`)
- **Database**: MongoDB Atlas M0/Dedicated cluster with TLS enabled and IP Access List configured
- **Browser**: Modern Chromium / Chrome / Edge / Firefox / Safari

## 2. Repository Structure
```text
backend/        # Express.js + Mongoose + Socket.IO REST API & Backup scripts
frontend/       # React 19 + Vite + Glassmorphism SPA
docs/           # Installation, API/Database, Training, Backup/Deployment, Final Report
```

## 3. Environment Configuration

### Backend (`backend/.env` — excluded from Git)
Copy `backend/.env.example` to `backend/.env` and set real secrets:
- `NODE_ENV=development` (or `production` behind HTTPS reverse proxy)
- `PORT=5000`
- `MONGODB_URI=<MongoDB Atlas TLS connection string>`
- `DB_NAME=betezata_clinic`
- `JWT_ACCESS_SECRET=<random 64+ char secret>`
- `JWT_REFRESH_SECRET=<random 64+ char secret>`
- `JWT_ACCESS_EXPIRES_IN=15m`
- `JWT_REFRESH_EXPIRES_IN=7d`
- `CORS_ORIGINS=http://localhost:5173` (set production origin URL(s) in production)
- `SEED_INITIAL_USERS=true` (seeds initial 4 accounts strictly if absent)
- Optional SMS Gateway (`NONE` default): `SMS_PROVIDER=CUSTOM_WEBHOOK|TWILIO`, `SMS_WEBHOOK_URL`, `SMS_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`

### Frontend (`frontend/.env` — excluded from Git)
Copy `frontend/.env.example` to `frontend/.env`:
- `VITE_API_BASE_URL=http://localhost:5000/api/v1` (or `https://api.yourdomain.com/api/v1`)
- `VITE_SOCKET_URL=http://localhost:5000`

Never put MongoDB URIs, JWT secrets, or SMS API keys inside `frontend/.env`.

## 4. Running Locally
1. Install dependencies:
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```
2. Verify Atlas connection:
   ```bash
   cd backend && node scripts/verifyAtlasConnection.js
   ```
3. Start backend & frontend:
   ```bash
   cd backend && npm run dev   # or npm start
   cd frontend && npm run dev  # or npm run build && npm run preview
   ```

## 5. Initial Accounts & First-Login Security Policy
On first startup (`SEED_INITIAL_USERS=true`), four initial accounts are seeded once:
- `Admin` (`SYSTEM_ADMIN`)
- `OPD doctor` (`OPD_DOCTOR`)
- `Laboratory` (`LABORATORY`)
- `Reception` (`RECEPTIONIST`)

All four accounts enforce `mustChangePassword: true` and block access to clinical/financial modules until the initial password is changed. Admins can rename usernames safely via User Management without changing `_id` or historical records.
