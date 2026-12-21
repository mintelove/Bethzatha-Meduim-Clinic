# User Training Manuals by Department

## 1. System Administrator Manual
- **Admin Dashboard (`/admin`)**: Filter live Patient, OPD, Laboratory, Financial (collected payments only), and Inventory KPIs plus 7 real-time charts using `Today`, `Yesterday`, `This Week`, `Last Week`, `This Month`, `Last Month`, `Single Date`, or `Custom Date Range`.
- **User Management (`/admin/users`)**: Create accounts, safely rename initial usernames (e.g., `OPD doctor` -> `Dr. Abebe`) without breaking history, activate/deactivate accounts (last active Admin is protected), reset passwords, and inspect audit history.
- **Catalogs (`/admin/lab-catalog`, `/admin/store/catalog`)**: Configure lab/radiology categories, test prices, parameter reference ranges, medicine SKUs, selling prices, and reorder levels.
- **Reports & Audit Logs (`/admin/reports`, `/admin/audit-logs`)**: Export Financial (Laboratory, Medicine, Overall Cashier & Refunds) and 8 Operational reports as PDF, `.xlsx`, or Print; inspect non-editable audit logs by user, action, module, and date.
- **Settings & Backups (`/admin/settings`, `/admin/backups`)**: Configure clinic identity, fees, timezone, receipt/report headers, and run/verify MongoDB Atlas backup snapshots.

## 2. Receptionist & Cashier Manual
- **Registration & Returning Search (`/reception/register`, `/reception/patients`)**: Register new patients (auto `BMC-xxxxxx`), scan/verify opaque QR patient cards, print/download permanent QR cards, or start returning visits without duplicating patients.
- **Live Queue & Appointments (`/reception/queue`, `/reception/appointments`)**: Monitor real-time patient stages (`Waiting`, `With Doctor`, `Awaiting Payment`, `In Lab`, `Testing`, `Results Ready`, `Completed`), book/reschedule/cancel doctor appointments, and trigger reminders.
- **Cashier (`/reception/cashier`)**: Collect verified payments across Registration, Laboratory, and Pharmacy invoices, prevent duplicates via idempotency, and print/download official PDF receipts.
- **Medicine Dispensing (`/reception/dispensing`)**: Open paid OPD prescriptions (unpaid prescriptions are locked by backend verification), review FEFO non-expired batches, dispense medicines with single atomic stock deduction, and print Prescription PDFs.

## 3. OPD Doctor Manual
- **Queue & Workspace (`/opd`, `/opd/queue`, `/opd/consultation`)**: Accept waiting patients, record Vital Signs (auto-calculating BMI) and Allergies, complete structured Consultation drafts or finalize records (revisions require audited Amendment), order Lab/Radiology investigations, review finalized Lab/Radiology reports, and issue Digital Prescriptions linked to clinic stock.

## 4. Laboratory & Radiology Technician Manual
- **Lab Dashboard & Workspace (`/lab`, `/lab/requests/:id`)**: Filter requests by status/test/doctor/date. Sample collection and testing remain **strictly locked (`402 PAYMENT_REQUIRED`)** until Reception confirms full invoice payment. Collect samples (`SMP-...`), begin testing, enter test-specific Lab parameters (auto `LOW`/`NORMAL`/`HIGH` flags) or Radiology `Findings`/`Impression`/`Recommendations`, finalize reports to notify OPD immediately, and print A4 PDF reports.

## 5. Inventory & Store Manual
- **Purchases & Stock-In (`/admin/store/purchases`)**: Register Suppliers and multi-batch Purchase Orders (expired stock-in is blocked).
- **Batches, Alerts & Reconciliation (`/admin/store`, `/admin/store/purchases`)**: Expired batches are isolated and blocked from dispensing. Record explicit `ADJUSTMENT`, `RETURN`, `EXPIRED`, or `DAMAGED` write-offs on the immutable `StockTransaction` ledger and verify 1:1 balance parity using **Reconcile Stock Ledger**.
