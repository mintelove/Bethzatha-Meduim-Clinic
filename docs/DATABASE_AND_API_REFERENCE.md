# Database Schema & REST API Reference

## 1. MongoDB Atlas Collections (`betezata_clinic`)
- `users`: Normalized unique `usernameNormalized`, Argon2 `passwordHash`, `role`, `isActive`, `mustChangePassword`, `tokenVersion`, lockout tracking (`failedLoginAttempts`, `lockUntil`).
- `patients` & `patientvisits`: Permanent `BMC-xxxxxx` patient card (`qrPayloadHash` opaque ref, phone normalized index) separated from multi-visit tokens (`VIS-YYYYMMDD-xxxx`, daily queue token `#1..N`).
- `vitalsigns`, `allergies`, `consultations`, `diagnoses`: Visit-scoped OPD records; finalized consultations preserve immutable revision snapshots (`revisionHistory`).
- `testcategories`, `laboratorytesttypes`, `laboratoryrequests`, `laboratoryrequestitems`, `laboratoryresults`: Configurable templates (numerical parameters + structured Radiology `examinationType`, `clinicalIndication`, `radiologyFindings`, `impression`, `recommendations`).
- `medicinecategories`, `medicines`, `suppliers`, `purchases`, `inventorybatches`, `stocktransactions`: Immutable `STK-...` stock ledger reconciling 1:1 with batch `remainingQuantity`, enforcing FEFO (`expiryDate: 1`) and expired-batch isolation.
- `invoices`, `invoiceitems`, `payments`, `receipts`, `refunds`: ACID transactional payments with `Idempotency-Key`, strict separation of unpaid vs collected (`COMPLETED` `Payment`) revenue, and append-only `Refund` reversals.
- `prescriptions`, `prescriptionitems`: Linked digital prescriptions tracking `dispensedBatches` & `dispenseIdempotencyKeys`.
- `appointments`, `smslogs`, `notifications`, `auditlogs`, `settings`, `backuprecords`, `counters`: Appointment slots, SMS gateway dispatch logs, deduplicated role/user notifications, non-editable audit trail, global clinic config, and SHA-256 backup manifests.

## 2. API Surface Summary (`/api/v1`)
| Module | Base Path | Primary Role Access |
|---|---|---|
| Health | `/health` | Public (`GET` service + Atlas ping status) |
| Auth | `/auth/*` | Public login/refresh; Authenticated `/me`, `/change-password`, `/logout` |
| Users & Audit | `/users/*`, `/audit-logs` | `SYSTEM_ADMIN` only |
| Patients & Queue | `/patients/*`, `/visits/*`, `/reception/dashboard` | `RECEPTIONIST`, `SYSTEM_ADMIN` (OPD/Lab authorized reads + `/patients/qr-lookup`) |
| Cashier & Stock View | `/billing/*`, `/stock/overview` | `RECEPTIONIST`, `SYSTEM_ADMIN` (reversals Admin-only) |
| OPD Clinical | `/opd/*` | `OPD_DOCTOR` (read/result/Rx sharing for Reception/Lab where authorized) |
| Laboratory & Radiology | `/lab/*` | `LABORATORY` processing & finalization; `SYSTEM_ADMIN` catalog CRUD |
| Store & Inventory | `/store/*` | `SYSTEM_ADMIN` catalog/suppliers/PO/ledger/reports; `RECEPTIONIST` FEFO dispensing |
| Admin Analytics & Backups | `/admin/*` | `SYSTEM_ADMIN` only (`dashboard`, `reports/financial`, `reports/operational`, `settings`, `backups`) |
| Appointments, Search & Notifications | `/appointments/*`, `/search`, `/notifications/*` | Authenticated Role-Scoped RBAC |
