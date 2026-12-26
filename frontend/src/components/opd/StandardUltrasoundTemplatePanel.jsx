/**
 * Option A — Standard Ultrasound Template Mode (Default)
 * Matches the ETU Diagnostic Laboratory dark-themed cyan/blue reporting layout
 * using the complete 22-template ETU Ultrasound Library.
 */

import { useMemo } from 'react';
import {
  ScanLine,
  Search,
  ClipboardList,
  ShieldCheck,
  Building2,
  UserCheck,
  FileCheck2,
  Hash,
} from 'lucide-react';
import { ETU_ULTRASOUND_SUBCATEGORIES } from '../../constants/etuUltrasoundTemplates';

export default function StandardUltrasoundTemplatePanel({
  templates = [],
  subCategory = 'All',
  onSubCategoryChange,
  quickFilter = '',
  onQuickFilterChange,
  selectedTemplateKey = '',
  onSelectTemplate,
  form,
  onFieldChange,
  patient,
  visit,
  activeReport,
  activeUsRequest,
  doctorName,
  clinicInfo,
  isFinalized = false,
  templateEditedByClinician = false,
}) {
  const categoryCounts = useMemo(() => {
    const counts = { All: templates.length };
    ETU_ULTRASOUND_SUBCATEGORIES.forEach((cat) => {
      if (cat !== 'All') {
        counts[cat] = templates.filter((t) => t.subCategory === cat).length;
      }
    });
    return counts;
  }, [templates]);

  const filteredTemplates = useMemo(() => {
    const term = String(quickFilter || '').trim().toLowerCase();
    return templates.filter((t) => {
      if (subCategory && subCategory !== 'All' && t.subCategory !== subCategory) {
        return false;
      }
      if (!term) return true;
      return (
        String(t.name || '').toLowerCase().includes(term) ||
        String(t.examination || '').toLowerCase().includes(term) ||
        String(t.subCategory || '').toLowerCase().includes(term) ||
        String(t.clinicalInformation || '').toLowerCase().includes(term)
      );
    });
  }, [templates, subCategory, quickFilter]);

  const loadedTemplate = useMemo(
    () => templates.find((t) => (t.key || t.id) === selectedTemplateKey) || null,
    [templates, selectedTemplateKey]
  );

  const caseRef =
    activeReport?.reportNumber ||
    activeUsRequest?.requestNumber ||
    visit?.visitNumber ||
    'New Case';

  const branchName = clinicInfo?.clinicNameEn || 'Bethzatha Medium Clinic';

  return (
    <div className="us-etu-panel" data-testid="option-a-standard-template-panel">
      {/* Top Clinical Metadata Header (Matches ETU Radiology Report — Ultrasound header) */}
      <div className="us-etu-header">
        <div className="us-etu-header__title-row">
          <div className="us-etu-header__heading">
            <span className="us-etu-header__icon">
              <ScanLine size={18} />
            </span>
            <div>
              <h4 className="us-etu-header__h4">Radiology Report — Ultrasound</h4>
              <p className="us-etu-header__sub">
                Standardized Clinical Ultrasound Library · {templates.length} ETU Templates
              </p>
            </div>
          </div>

          <span className="us-etu-badge us-etu-badge--default">
            Option A · Default Mode
          </span>
        </div>

        <div className="us-etu-meta-grid">
          <div className="us-etu-meta-item">
            <span className="us-etu-meta-label">
              <UserCheck size={12} /> Patient
            </span>
            <strong className="us-etu-meta-val">
              {patient ? `${patient.fullName} (${patient.patientCode || '—'})` : 'Select a patient'}
            </strong>
            {patient && (
              <span className="us-etu-meta-extra">
                {patient.sex || '—'} · {patient.ageYears ?? '—'} yrs
              </span>
            )}
          </div>

          <div className="us-etu-meta-item">
            <span className="us-etu-meta-label">
              <Hash size={12} /> Case Reference
            </span>
            <strong className="us-etu-meta-val">{caseRef}</strong>
            {visit?.visitNumber && (
              <span className="us-etu-meta-extra">Visit: {visit.visitNumber}</span>
            )}
          </div>

          <div className="us-etu-meta-item">
            <span className="us-etu-meta-label">
              <Building2 size={12} /> Branch / Clinic
            </span>
            <strong className="us-etu-meta-val">{branchName}</strong>
            <span className="us-etu-meta-extra">Ultrasound &amp; Imaging</span>
          </div>

          <div className="us-etu-meta-item">
            <span className="us-etu-meta-label">
              <FileCheck2 size={12} /> Reporting Clinician
            </span>
            <strong className="us-etu-meta-val">{doctorName || 'OPD Physician'}</strong>
            <span className="us-etu-meta-extra">
              {isFinalized ? 'Finalized Report' : 'Editable Draft'}
            </span>
          </div>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="us-etu-catbar" role="group" aria-label="Ultrasound template categories">
        <span className="us-etu-catbar__label">Category:</span>
        <div className="us-etu-catbar__pills">
          {ETU_ULTRASOUND_SUBCATEGORIES.map((cat) => {
            const active = subCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                className={`us-etu-pill ${active ? 'is-active' : ''}`}
                onClick={() => onSubCategoryChange?.(cat)}
              >
                <span>{cat}</span>
                <span className="us-etu-pill__count">({categoryCounts[cat] || 0})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Filter + Standard Template Dropdown */}
      <div className="us-etu-selector-card">
        <div className="us-etu-selector-grid">
          <div className="us-etu-field">
            <label htmlFor="us-etu-quick-filter" className="us-etu-label">
              <Search size={12} /> Quick Filter (Ultrasound)
            </label>
            <input
              id="us-etu-quick-filter"
              type="text"
              className="us-etu-input"
              placeholder="Filter templates (e.g. Abdominal, Obstetric, Doppler, Thyroid)..."
              value={quickFilter}
              onChange={(e) => onQuickFilterChange?.(e.target.value)}
            />
          </div>

          <div className="us-etu-field">
            <label htmlFor="us-etu-template-select" className="us-etu-label">
              <ClipboardList size={12} /> Choose Standard Ultrasound Template ({filteredTemplates.length} available)
            </label>
            <select
              id="us-etu-template-select"
              className="us-etu-select"
              disabled={isFinalized}
              value={selectedTemplateKey || ''}
              onChange={(e) => onSelectTemplate?.(e.target.value)}
            >
              <option value="">-- Select a standardized ultrasound template --</option>
              {filteredTemplates.map((tpl) => {
                const key = tpl.key || tpl.id;
                return (
                  <option key={key} value={key}>
                    {tpl.name} — {tpl.examination}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {/* Loaded Standard Template Indicator */}
        {loadedTemplate && (
          <div className="us-etu-loaded-banner" data-testid="loaded-standard-template-indicator">
            <div className="us-etu-loaded-banner__left">
              <ClipboardList size={15} />
              <span>
                Loaded Standard Template: <strong>{loadedTemplate.name}</strong> ({loadedTemplate.examination})
              </span>
            </div>
            <span className="us-etu-loaded-banner__right">
              {templateEditedByClinician
                ? 'Clinician-edited · Ready for verification'
                : 'Template defaults loaded · 100% editable — review before finalizing'}
            </span>
          </div>
        )}
      </div>

      {/* Clinical Safety Review Notice */}
      {loadedTemplate && !isFinalized && (
        <div className="us-etu-safety-bar">
          <div className="us-etu-safety-bar__text">
            <ShieldCheck size={16} />
            <span>
              <strong>Clinical Verification Required:</strong> Pre-populated normal findings are editable starting templates only. Verify and modify every anatomical section to reflect this patient&apos;s actual examination before finalizing.
            </span>
          </div>
          <label className="us-etu-safety-check">
            <input
              type="checkbox"
              checked={Boolean(form.clinicianReviewedTemplate)}
              onChange={(e) => onFieldChange('clinicianReviewedTemplate', e.target.checked)}
            />
            <span>I have reviewed &amp; verified all findings for this patient</span>
          </label>
        </div>
      )}

      {/* 7 Editable Standard Ultrasound Report Fields */}
      <div className="us-etu-fields-stack">
        <div className="us-etu-row-2">
          <div className="us-etu-field">
            <label htmlFor="us-std-exam-title" className="us-etu-label">
              1. Examination Title *
            </label>
            <input
              id="us-std-exam-title"
              type="text"
              className="us-etu-input us-etu-input--bold"
              disabled={isFinalized}
              placeholder="e.g. ABDOMINAL ULTRASOUND, OBSTETRIC ULTRASOUND"
              value={form.reportTitle || ''}
              onChange={(e) => onFieldChange('reportTitle', e.target.value)}
            />
          </div>

          <div className="us-etu-field">
            <label htmlFor="us-std-indication" className="us-etu-label">
              2. Clinical Indications / History
            </label>
            <input
              id="us-std-indication"
              type="text"
              className="us-etu-input"
              disabled={isFinalized}
              placeholder="Indication, clinical history, presenting symptoms…"
              value={form.clinicalIndication || ''}
              onChange={(e) => onFieldChange('clinicalIndication', e.target.value)}
            />
          </div>
        </div>

        <div className="us-etu-row-2">
          <div className="us-etu-field">
            <label htmlFor="us-std-technique" className="us-etu-label">
              3. Technique / Modality Protocol
            </label>
            <input
              id="us-std-technique"
              type="text"
              className="us-etu-input"
              disabled={isFinalized}
              placeholder="Transducer frequency, scanning protocol, Doppler settings…"
              value={form.technique || ''}
              onChange={(e) => onFieldChange('technique', e.target.value)}
            />
          </div>

          <div className="us-etu-field">
            <label htmlFor="us-std-comparison" className="us-etu-label">
              4. Comparison
            </label>
            <input
              id="us-std-comparison"
              type="text"
              className="us-etu-input"
              disabled={isFinalized}
              placeholder="None available / Prior ultrasound examination date…"
              value={form.comparison || ''}
              onChange={(e) => onFieldChange('comparison', e.target.value)}
            />
          </div>
        </div>

        <div className="us-etu-field">
          <div className="us-etu-label-between">
            <label htmlFor="us-std-findings" className="us-etu-label">
              5. Anatomical &amp; Clinical Findings (100% Editable) *
            </label>
            <span className="us-etu-label-hint">
              Organized anatomical headings &amp; paragraphs · Line breaks preserved on A4 print
            </span>
          </div>
          <textarea
            id="us-std-findings"
            rows={11}
            className="us-etu-textarea us-etu-textarea--findings"
            disabled={isFinalized}
            placeholder="Document detailed anatomical & sonographic findings..."
            value={form.findings || ''}
            onChange={(e) => onFieldChange('findings', e.target.value)}
          />
        </div>

        <div className="us-etu-field">
          <label htmlFor="us-std-impression" className="us-etu-label us-etu-label--accent">
            6. Impression / Conclusion *
          </label>
          <textarea
            id="us-std-impression"
            rows={3}
            className="us-etu-textarea us-etu-textarea--impression"
            disabled={isFinalized}
            placeholder="Concise diagnostic impression / conclusion..."
            value={form.impression || ''}
            onChange={(e) => onFieldChange('impression', e.target.value)}
          />
        </div>

        <div className="us-etu-field">
          <label htmlFor="us-std-recommendations" className="us-etu-label">
            7. Recommendations
          </label>
          <textarea
            id="us-std-recommendations"
            rows={2}
            className="us-etu-textarea"
            disabled={isFinalized}
            placeholder="Clinical correlation, follow-up interval, or further imaging..."
            value={form.recommendations || ''}
            onChange={(e) => onFieldChange('recommendations', e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
