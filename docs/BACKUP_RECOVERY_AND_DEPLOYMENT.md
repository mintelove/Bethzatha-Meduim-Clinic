# Backup, Recovery & Production Deployment Guide

## 1. MongoDB Atlas Backup Strategy
- **Schedule**: Daily logical EJSON snapshot (`npm run backup:verify` via OS cron/Task Scheduler at `02:00 EAT`) plus MongoDB Atlas cloud backup snapshots.
- **Format & Integrity**: Gzip-compressed Extended JSON (`.json.gz`) conserving exact BSON types (`ObjectId`, `Date`, `Number`) paired with SHA-256 checksums tracked in `BackupRecord`.
- **Storage & Access Restrictions**: Stored in `backend/backups/` (excluded from Git via `.gitignore`, OS filesystem restricted to the API service account, downloadable only by authenticated `SYSTEM_ADMIN`).
- **Retention**: Rolling retention of latest `30` verified snapshots (`BACKUP_RETENTION_COUNT=30`).

## 2. Restoration Verification Procedure
Run automated snapshot creation + sandbox restoration test against the active cluster:
```bash
cd backend
npm run backup:verify
```
Or from **Admin Dashboard → Backups & Recovery (`/admin/backups`)**, click **Verify Restore**. The engine validates the `.json.gz` SHA-256 digest, restores every collection into a temporary sandbox database (`betezata_restore_verify_*`), verifies exact per-collection document counts against the backup manifest, updates status to `VERIFIED_RESTORABLE`, and drops the sandbox database cleanly.

## 3. Production Deployment Checklist
1. **Build Frontend Static Assets**:
   ```bash
   cd frontend && npm ci && npm run build
   ```
   Serve `frontend/dist/` over HTTPS (Nginx / Caddy / CDN) with SPA fallback (`try_files $uri /index.html`).
2. **Backend Process & Reverse Proxy**:
   - Run `backend/src/server.js` under PM2 or systemd with `NODE_ENV=production`.
   - Terminate TLS (HTTPS) at Nginx/Load Balancer forwarding WebSocket upgrades (`/socket.io/`) and API traffic (`/api/`). `trust proxy = 1` is enabled in Express so `Secure` + `SameSite=strict` cookies and rate limiters work behind HTTPS reverse proxies.
3. **MongoDB Atlas Security**:
   - Restrict Network Access IP Access List strictly to the production server's static egress IP.
   - Rotate initial development database credentials before go-live and never expose `.env` files.
4. **Monitoring & Health Checks**:
   - Poll `GET /health` or `GET /api/v1/health` (`database.pingOk: true`, HTTP `200`).

## 4. Repository Structure & `dist` Deployment Note
- **Expected Project Root**: The repository root (`Bethzatha-Meduim-Clinic/`) contains `frontend/`, `backend/`, and `docs/`. The Node.js/Express API lives in `backend/` and the React/Vite app lives in `frontend/`.
- **Target Branch**: `main` (pushed to `https://github.com/mintelove/Bethzatha-Meduim-Clinic`).
- **Pre-built `frontend/dist/` Folder**: `frontend/dist/` is intentionally tracked in Git (not excluded in `.gitignore`). For static hosting (Nginx, Caddy, Netlify, Vercel, etc.), publish `frontend/dist` as the output directory with SPA fallback to `index.html`. If the host builds from source, set the root directory to `frontend` and run `npm ci && npm run build`.
- **Environment Variable Rebuild Note**: Vite embeds `VITE_API_BASE_URL` and `VITE_SOCKET_URL` into the bundle at build time. The currently committed `frontend/dist/` was built against `http://localhost:5000` (from local development `.env`, which is excluded from Git). Before deploying to a remote/production domain, rebuild with your production `VITE_API_BASE_URL` and `VITE_SOCKET_URL` values. Never commit `.env` files or secrets.
