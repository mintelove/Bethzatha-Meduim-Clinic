import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_LOGO_PATH = path.resolve(
  __dirname,
  '../../../frontend/public/assets/logo/official-clinic-logo.png'
);

/**
 * Resolves the single official Bethzatha Medium Clinic logo asset path for PDFKit.
 * Returns null gracefully if the frontend public asset is not co-located.
 */
export const getOfficialClinicLogoPath = () => {
  try {
    return fs.existsSync(SHARED_LOGO_PATH) ? SHARED_LOGO_PATH : null;
  } catch {
    return null;
  }
};
