import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  ScanLine,
  Plus,
  Search,
  Eye,
  Edit3,
  Power,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import UltrasoundReportPreviewModal from '../../components/opd/UltrasoundReportPreviewModal';
import { adminService } from '../../services/admin.service';

const ACCENT_OPTIONS = [
  { value: 'cyan', label: 'Cyan' },
  { value: 'teal', label: 'Teal' },
  { value: 'violet', label: 'Violet' },
  { value: 'blue', label: 'Blue' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'amber', label: 'Amber' },
  { value: 'rose', label: 'Rose' },
  { value: 'indigo', label: 'Indigo' },
];

const CUSTOM_TYPE_VALUE = '__NEW_EXAM_TYPE__';

const makeKey = (label, prefix, idx) =>
  String(label || `${prefix}_${idx + 1}`)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64) || `${prefix}_${idx + 1}`;

const EMPTY_TEMPLATE_FORM = {
  _id: null,
  code: '',
  name: '',
  examinationType: 'Abdominal Ultrasound',
  customExaminationType: '',
  reportTitle: '',
  accentColor: 'cyan',
  description: '',
  indicationPlaceholder: 'Enter clinical indication / presenting symptoms',
  techniquePlaceholder: 'Enter examination technique, transducer type, and patient positioning',
  impressionPlaceholder: 'Enter concise sonographic impression / conclusion',
  recommendationsPlaceholder: 'Enter follow-up recommendations or clinical correlation',
  isDefaultForType: true,
  isActive: true,
  sections: [
    {
      key: 'primary_organ',
      title: 'Primary Organ / Region Examined',
      placeholder: 'Enter finding — describe size, echogenicity, contour, and focal abnormalities',
      accentColor: 'cyan',
      required: true,
    },
  ],
  measurements: [],
};

export default function UltrasoundTemplatesPage() {
  const [templates, setTemplates] = useState([]);
  const [examTypes, setExamTypes] = useState([]);
  const [clinicInfo, setClinicInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [examFilter, setExamFilter] = useState('ALL');

  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_TEMPLATE_FORM);
  const [previewTpl, setPreviewTpl] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tplList, settings] = await Promise.all([
        adminService.listUltrasoundTemplates({ status: 'ALL' }),
        adminService.getSettings().catch(() => null),
      ]);
      setTemplates(tplList || []);
      if (settings) {
        setClinicInfo({
          clinicNameEn: settings.clinicNameEn,
          clinicNameAm: settings.clinicNameAm,
          clinicLogoUrl: settings.clinicLogoUrl,
          address: settings.address,
          phone: settings.phone,
          email: settings.email,
          labReportFooterNote: settings.labReportFooterNote,
        });
        const fromSettings = Array.isArray(settings.ultrasoundExamTypes)
          ? settings.ultrasoundExamTypes
          : [];
        const fromTpls = (tplList || []).map((t) => t.examinationType).filter(Boolean);
        const merged = Array.from(new Set([...fromSettings, ...fromTpls, 'Other / Custom Examination']));
        setExamTypes(merged);
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load ultrasound report templates.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (templates || []).filter((tpl) => {
      if (statusFilter === 'ACTIVE' && !tpl.isActive) return false;
      if (statusFilter === 'INACTIVE' && tpl.isActive) return false;
      if (examFilter !== 'ALL' && tpl.examinationType !== examFilter) return false;
      if (!q) return true;
      return (
        tpl.name?.toLowerCase().includes(q) ||
        tpl.code?.toLowerCase().includes(q) ||
        tpl.examinationType?.toLowerCase().includes(q) ||
        tpl.reportTitle?.toLowerCase().includes(q)
      );
    });
  }, [templates, searchQuery, statusFilter, examFilter]);

  const activeCount = useMemo(() => templates.filter((t) => t.isActive).length, [templates]);
  const coveredExamTypes = useMemo(
    () => new Set(templates.filter((t) => t.isActive).map((t) => t.examinationType)).size,
    [templates]
  );

  const openCreateModal = () => {
    const defaultExam = examTypes[0] || 'Abdominal Ultrasound';
    setForm({
      ...EMPTY_TEMPLATE_FORM,
      examinationType: defaultExam,
      reportTitle: `${defaultExam.toUpperCase()} REPORT`,
      sections: EMPTY_TEMPLATE_FORM.sections.map((s) => ({ ...s })),
      measurements: [],
    });
    setEditorOpen(true);
  };

  const openEditModal = (tpl) => {
    const inTypes = examTypes.includes(tpl.examinationType);
    setForm({
      _id: tpl._id,
      code: tpl.code || '',
      name: tpl.name || '',
      examinationType: inTypes ? tpl.examinationType : CUSTOM_TYPE_VALUE,
      customExaminationType: inTypes ? '' : tpl.examinationType || '',
      reportTitle: tpl.reportTitle || '',
      accentColor: tpl.accentColor || 'cyan',
      description: tpl.description || '',
      indicationPlaceholder: tpl.indicationPlaceholder || EMPTY_TEMPLATE_FORM.indicationPlaceholder,
      techniquePlaceholder: tpl.techniquePlaceholder || EMPTY_TEMPLATE_FORM.techniquePlaceholder,
      impressionPlaceholder: tpl.impressionPlaceholder || EMPTY_TEMPLATE_FORM.impressionPlaceholder,
      recommendationsPlaceholder: tpl.recommendationsPlaceholder || EMPTY_TEMPLATE_FORM.recommendationsPlaceholder,
      isDefaultForType: Boolean(tpl.isDefaultForType),
      isActive: Boolean(tpl.isActive),
      sections: (tpl.sections || []).map((s) => ({
        key: s.key || makeKey(s.title, 'sec', 0),
        title: s.title || '',
        placeholder: s.placeholder || 'Enter finding',
        accentColor: s.accentColor || 'cyan',
        required: Boolean(s.required),
      })),
      measurements: (tpl.measurements || []).map((m) => ({
        key: m.key || makeKey(m.label, 'meas', 0),
        label: m.label || '',
        unit: m.unit || '',
        placeholder: m.placeholder || 'Enter measurement',
        referenceNote: m.referenceNote || '',
        required: Boolean(m.required),
      })),
    });
    setEditorOpen(true);
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    const resolvedExamType =
      form.examinationType === CUSTOM_TYPE_VALUE
        ? form.customExaminationType.trim()
        : form.examinationType;

    if (!form.name.trim() || !resolvedExamType || !form.reportTitle.trim()) {
      setFeedback({
        type: 'danger',
        message: 'Template name, examination type, and report title are required.',
      });
      return;
    }
    if (!form.sections || form.sections.length === 0) {
      setFeedback({
        type: 'danger',
        message: 'Add at least one findings section to the ultrasound template.',
      });
      return;
    }

    const cleanSections = form.sections.map((s, idx) => ({
      key: s.key?.trim() || makeKey(s.title, 'section', idx),
      title: s.title.trim(),
      placeholder: s.placeholder?.trim() || 'Enter finding',
      accentColor: s.accentColor || 'cyan',
      required: Boolean(s.required),
      sortOrder: idx + 1,
    }));

    const cleanMeasurements = (form.measurements || [])
      .filter((m) => m.label?.trim())
      .map((m, idx) => ({
        key: m.key?.trim() || makeKey(m.label, 'meas', idx),
        label: m.label.trim(),
        unit: m.unit?.trim() || '',
        placeholder: m.placeholder?.trim() || 'Enter measurement',
        referenceNote: m.referenceNote?.trim() || '',
        required: Boolean(m.required),
        sortOrder: idx + 1,
      }));

    if (cleanSections.some((s) => !s.title || s.title.length < 2)) {
      setFeedback({
        type: 'danger',
        message: 'Every findings section must have a title (at least 2 characters).',
      });
      return;
    }

    const payload = {
      ...(form._id ? {} : form.code?.trim() ? { code: form.code.trim().toUpperCase() } : {}),
      name: form.name.trim(),
      examinationType: resolvedExamType,
      reportTitle: form.reportTitle.trim(),
      accentColor: form.accentColor || 'cyan',
      description: form.description || '',
      indicationPlaceholder: form.indicationPlaceholder,
      techniquePlaceholder: form.techniquePlaceholder,
      impressionPlaceholder: form.impressionPlaceholder,
      recommendationsPlaceholder: form.recommendationsPlaceholder,
      isDefaultForType: Boolean(form.isDefaultForType),
      isActive: Boolean(form.isActive),
      sections: cleanSections,
      measurements: cleanMeasurements,
    };

    setSaving(true);
    setFeedback(null);
    try {
      if (form._id) {
        await adminService.updateUltrasoundTemplate(form._id, payload);
        setFeedback({
          type: 'success',
          message: `Template "${payload.name}" updated. Existing finalized patient reports remain preserved.`,
        });
      } else {
        await adminService.createUltrasoundTemplate(payload);
        setFeedback({
          type: 'success',
          message: `Template "${payload.name}" created cleanly and enabled for OPD doctors.`,
        });
      }
      setEditorOpen(false);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save ultrasound template.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (tpl) => {
    try {
      const updated = await adminService.toggleUltrasoundTemplateStatus(tpl._id, !tpl.isActive);
      setTemplates((prev) => prev.map((t) => (t._id === tpl._id ? updated : t)));
      setFeedback({
        type: 'success',
        message: `Template "${tpl.name}" ${updated.isActive ? 'activated' : 'deactivated'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update template status.',
      });
    }
  };

  const moveItem = (field, index, delta) => {
    setForm((prev) => {
      const list = [...(prev[field] || [])];
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= list.length) return prev;
      const [item] = list.splice(index, 1);
      list.splice(nextIdx, 0, item);
      return { ...prev, [field]: list };
    });
  };

  const buildPreviewFromTemplate = (tpl) => ({
    reportNumber: tpl.code || 'TEMPLATE',
    reportTitle: tpl.reportTitle || `${tpl.examinationType} REPORT`,
    templateNameSnapshot: tpl.name,
    examinationType: tpl.examinationType,
    examinationDate: new Date().toISOString(),
    clinicalIndication: '',
    technique: '',
    indicationPlaceholder: tpl.indicationPlaceholder,
    techniquePlaceholder: tpl.techniquePlaceholder,
    impressionPlaceholder: tpl.impressionPlaceholder,
    recommendationsPlaceholder: tpl.recommendationsPlaceholder,
    structuredFindings: (tpl.sections || []).map((s) => ({ ...s, value: '' })),
    measurements: (tpl.measurements || []).map((m) => ({ ...m, value: '' })),
    findings: '',
    impression: '',
    recommendations: '',
    reportStatus: 'DRAFT',
    version: tpl.version || 1,
  });

  return (
    <PageContent>
      <PageHeader
        breadcrumb={['System Admin', 'Ultrasound Report Templates']}
        title="Ultrasound Report Templates"
        subtitle="Create, edit, configure sections & measurements, preview A4 layout, and manage examination-specific OPD ultrasound templates"
        actions={
          <GlassButton leftIcon={<Plus size={15} />} onClick={openCreateModal}>
            Create New Template
          </GlassButton>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {/* Safety Notice & KPI Row */}
      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.8rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            <ShieldCheck size={18} style={{ color: 'var(--status-success)' }} />
            <span>
              Template edits apply only to future template loads. Previously finalized patient ultrasound reports are permanently preserved.
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="glass-sidebar__badge">Total: {templates.length}</span>
            <span
              className="glass-sidebar__badge"
              style={{ background: 'var(--status-success-bg)', color: 'var(--status-success)' }}
            >
              Active: {activeCount}
            </span>
            <span className="glass-sidebar__badge">Exam Types Covered: {coveredExamTypes}</span>
          </div>
        </div>

        {/* Filters */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '0.75rem',
            marginTop: '0.9rem',
          }}
        >
          <GlassInput
            label="Search Templates"
            placeholder="Name, code, examination type..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search size={14} />}
          />
          <GlassSelect
            label="Examination Type"
            value={examFilter}
            onChange={(e) => setExamFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Examination Types' },
              ...examTypes.map((type) => ({ value: type, label: type })),
            ]}
          />
          <GlassSelect
            label="Template Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active Only' },
              { value: 'INACTIVE', label: 'Inactive Only' },
            ]}
          />
        </div>
      </GlassPanel>

      {/* Responsive Template Cards Grid (Desktop & Mobile friendly) */}
      {loading && templates.length === 0 ? (
        <GlassPanel>
          <ClinicLoadingAnimation
            variant="modal"
            label="Loading ultrasound templates"
          />
        </GlassPanel>
      ) : filteredTemplates.length === 0 ? (
        <GlassNotification type="info" message="No ultrasound templates matched the current filter." />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '0.95rem' }}>
          {filteredTemplates.map((tpl) => (
            <GlassCard
              key={tpl._id}
              className={`us-section-card--${tpl.accentColor || 'cyan'}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.75rem',
                borderLeft: `4px solid var(--accent-primary)`,
                opacity: tpl.isActive ? 1 : 0.72,
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <ScanLine size={16} style={{ color: 'var(--accent-primary)' }} />
                      <h3 style={{ fontSize: '0.98rem', fontWeight: 800, margin: 0 }}>{tpl.name}</h3>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                      <code>{tpl.code}</code> · v{tpl.version || 1}
                      {tpl.isDefaultForType ? ' · Default' : ''}
                    </div>
                  </div>
                  <span
                    className="glass-sidebar__badge"
                    style={
                      tpl.isActive
                        ? { background: 'var(--status-success-bg)', color: 'var(--status-success)', fontSize: '0.68rem' }
                        : { background: 'rgba(148, 163, 184, 0.2)', color: 'var(--text-muted)', fontSize: '0.68rem' }
                    }
                  >
                    {tpl.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </span>
                </div>

                <div style={{ marginTop: '0.45rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <span className="glass-sidebar__badge">{tpl.examinationType}</span>
                  <span className="glass-sidebar__badge">{(tpl.sections || []).length} Sections</span>
                  <span className="glass-sidebar__badge">{(tpl.measurements || []).length} Measurements</span>
                </div>

                {tpl.description && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.5rem', marginBottom: 0 }}>
                    {tpl.description}
                  </p>
                )}

                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.45rem' }}>
                  <strong>Sections:</strong>{' '}
                  {(tpl.sections || [])
                    .slice(0, 4)
                    .map((s) => `${s.title}${s.required ? '*' : ''}`)
                    .join(' · ')}
                  {(tpl.sections || []).length > 4 ? ` (+${tpl.sections.length - 4} more)` : ''}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', paddingTop: '0.35rem', borderTop: '1px solid var(--glass-border)' }}>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Eye size={13} />}
                  onClick={() => setPreviewTpl(tpl)}
                >
                  Preview
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={<Edit3 size={13} />}
                  onClick={() => openEditModal(tpl)}
                >
                  Edit
                </GlassButton>
                <GlassButton
                  size="sm"
                  variant={tpl.isActive ? 'ghost' : 'primary'}
                  leftIcon={<Power size={13} />}
                  onClick={() => handleToggleStatus(tpl)}
                >
                  {tpl.isActive ? 'Deactivate' : 'Activate'}
                </GlassButton>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Create / Edit Ultrasound Template Builder Modal */}
      <GlassModal
        isOpen={editorOpen}
        onClose={() => setEditorOpen(false)}
        size="xl"
        title={form._id ? `Edit Ultrasound Template — ${form.name}` : 'Create Ultrasound Report Template'}
      >
        <form onSubmit={handleSaveTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <GlassInput
              label="Template Name *"
              required
              placeholder="e.g. Standard Abdominal Ultrasound Report"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            />
            <GlassSelect
              label="Examination Type *"
              value={form.examinationType}
              onChange={(e) => {
                const next = e.target.value;
                setForm((p) => ({
                  ...p,
                  examinationType: next,
                  reportTitle:
                    p._id || p.reportTitle
                      ? p.reportTitle
                      : next !== CUSTOM_TYPE_VALUE
                        ? `${next.toUpperCase()} REPORT`
                        : '',
                }));
              }}
              options={[
                ...examTypes.map((type) => ({ value: type, label: type })),
                { value: CUSTOM_TYPE_VALUE, label: '+ Add Custom Examination Type' },
              ]}
            />
            {form.examinationType === CUSTOM_TYPE_VALUE && (
              <GlassInput
                label="New Examination Type Name *"
                required
                placeholder="e.g. Scrotal Ultrasound"
                value={form.customExaminationType}
                onChange={(e) => setForm((p) => ({ ...p, customExaminationType: e.target.value }))}
              />
            )}
            <GlassInput
              label="Report Title *"
              required
              placeholder="e.g. ABDOMINAL ULTRASOUND EXAMINATION REPORT"
              value={form.reportTitle}
              onChange={(e) => setForm((p) => ({ ...p, reportTitle: e.target.value }))}
            />
            <GlassSelect
              label="Section Accent Color"
              value={form.accentColor}
              onChange={(e) => setForm((p) => ({ ...p, accentColor: e.target.value }))}
              options={ACCENT_OPTIONS}
            />
            {!form._id && (
              <GlassInput
                label="Template Code (Optional)"
                placeholder="Auto-generated if blank (e.g. SCROTAL_US)"
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value }))}
              />
            )}
          </div>

          <GlassInput
            label="Template Description"
            placeholder="Brief description of organs covered..."
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <GlassInput
              label="Indication Placeholder"
              value={form.indicationPlaceholder}
              onChange={(e) => setForm((p) => ({ ...p, indicationPlaceholder: e.target.value }))}
            />
            <GlassInput
              label="Technique Placeholder"
              value={form.techniquePlaceholder}
              onChange={(e) => setForm((p) => ({ ...p, techniquePlaceholder: e.target.value }))}
            />
            <GlassInput
              label="Impression Placeholder"
              value={form.impressionPlaceholder}
              onChange={(e) => setForm((p) => ({ ...p, impressionPlaceholder: e.target.value }))}
            />
            <GlassInput
              label="Recommendations Placeholder"
              value={form.recommendationsPlaceholder}
              onChange={(e) => setForm((p) => ({ ...p, recommendationsPlaceholder: e.target.value }))}
            />
          </div>

          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.85rem' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <input
                type="checkbox"
                checked={Boolean(form.isDefaultForType)}
                onChange={(e) => setForm((p) => ({ ...p, isDefaultForType: e.target.checked }))}
              />
              <span>Default Template for Examination Type</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <input
                type="checkbox"
                checked={Boolean(form.isActive)}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
              />
              <span>Template Active</span>
            </label>
          </div>

          {/* Findings Sections Builder */}
          <div className="glass-surface" style={{ padding: '0.85rem', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800 }}>
                Findings Sections ({form.sections.length})
              </h4>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={13} />}
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    sections: [
                      ...p.sections,
                      {
                        key: `section_${Date.now()}`,
                        title: '',
                        placeholder: 'Enter finding — describe appearance, size, and abnormalities',
                        accentColor: 'cyan',
                        required: false,
                      },
                    ],
                  }))
                }
              >
                Add Section
              </GlassButton>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {form.sections.map((sec, idx) => (
                <div
                  key={`tpl-sec-${idx}`}
                  className={`us-section-card us-section-card--${sec.accentColor || 'cyan'}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 1fr) 130px auto', gap: '0.5rem', alignItems: 'end' }}>
                    <GlassInput
                      label={`Section #${idx + 1} Title *`}
                      required
                      placeholder="e.g. Liver"
                      value={sec.title}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          sections: p.sections.map((item, i) =>
                            i === idx
                              ? { ...item, title: e.target.value, key: makeKey(e.target.value, 'sec', idx) }
                              : item
                          ),
                        }))
                      }
                    />
                    <GlassSelect
                      label="Accent"
                      value={sec.accentColor || 'cyan'}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          sections: p.sections.map((item, i) =>
                            i === idx ? { ...item, accentColor: e.target.value } : item
                          ),
                        }))
                      }
                      options={ACCENT_OPTIONS}
                    />
                    <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={idx === 0}
                        onClick={() => moveItem('sections', idx, -1)}
                      >
                        <ArrowUp size={13} />
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={idx === form.sections.length - 1}
                        onClick={() => moveItem('sections', idx, 1)}
                      >
                        <ArrowDown size={13} />
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={form.sections.length <= 1}
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            sections: p.sections.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 size={13} />
                      </GlassButton>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'end', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px' }}>
                      <GlassInput
                        label="Placeholder Guide (Non-fabricated prompt)"
                        value={sec.placeholder}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            sections: p.sections.map((item, i) =>
                              i === idx ? { ...item, placeholder: e.target.value } : item
                            ),
                          }))
                        }
                      />
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', paddingBottom: '0.4rem' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(sec.required)}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            sections: p.sections.map((item, i) =>
                              i === idx ? { ...item, required: e.target.checked } : item
                            ),
                          }))
                        }
                      />
                      <span>Required before Finalize</span>
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Measurements Builder */}
          <div className="glass-surface" style={{ padding: '0.85rem', borderRadius: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800 }}>
                Measurements ({form.measurements.length})
              </h4>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={13} />}
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    measurements: [
                      ...p.measurements,
                      {
                        key: `meas_${Date.now()}`,
                        label: '',
                        unit: 'cm',
                        placeholder: 'Enter measurement',
                        referenceNote: '',
                        required: false,
                      },
                    ],
                  }))
                }
              >
                Add Measurement
              </GlassButton>
            </div>

            {form.measurements.length === 0 ? (
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
                No numeric/biometric measurements configured yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {form.measurements.map((m, idx) => (
                  <div
                    key={`tpl-meas-${idx}`}
                    className="us-measurement-card"
                    style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem', alignItems: 'end' }}
                  >
                    <GlassInput
                      label={`Measurement #${idx + 1} *`}
                      required
                      placeholder="e.g. Liver Span"
                      value={m.label}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          measurements: p.measurements.map((item, i) =>
                            i === idx
                              ? { ...item, label: e.target.value, key: makeKey(e.target.value, 'meas', idx) }
                              : item
                          ),
                        }))
                      }
                    />
                    <GlassInput
                      label="Unit"
                      placeholder="cm / mm / bpm"
                      value={m.unit}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          measurements: p.measurements.map((item, i) =>
                            i === idx ? { ...item, unit: e.target.value } : item
                          ),
                        }))
                      }
                    />
                    <GlassInput
                      label="Reference Note"
                      placeholder="e.g. Ref: < 15.5 cm"
                      value={m.referenceNote}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          measurements: p.measurements.map((item, i) =>
                            i === idx ? { ...item, referenceNote: e.target.value } : item
                          ),
                        }))
                      }
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(m.required)}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              measurements: p.measurements.map((item, i) =>
                                i === idx ? { ...item, required: e.target.checked } : item
                              ),
                            }))
                          }
                        />
                        <span>Required</span>
                      </label>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() =>
                          setForm((p) => ({
                            ...p,
                            measurements: p.measurements.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 size={13} />
                      </GlassButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.55rem', flexWrap: 'wrap' }}>
            <GlassButton
              type="button"
              variant="secondary"
              leftIcon={<Eye size={14} />}
              onClick={() => setPreviewTpl({
                ...form,
                examinationType:
                  form.examinationType === CUSTOM_TYPE_VALUE
                    ? form.customExaminationType
                    : form.examinationType,
              })}
            >
              Preview Template
            </GlassButton>
            <GlassButton type="button" variant="ghost" onClick={() => setEditorOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" loading={saving} leftIcon={<Save size={15} />}>
              {form._id ? 'Update Template' : 'Create Template'}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Template A4 Preview Modal */}
      <UltrasoundReportPreviewModal
        isOpen={Boolean(previewTpl)}
        onClose={() => setPreviewTpl(null)}
        reportData={previewTpl ? buildPreviewFromTemplate(previewTpl) : null}
        clinicInfo={clinicInfo}
        isTemplatePreview
      />
    </PageContent>
  );
}
