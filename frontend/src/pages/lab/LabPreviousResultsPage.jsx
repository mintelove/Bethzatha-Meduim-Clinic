import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  FileCheck2,
  Search,
  Calendar,
  Eye,
  Download,
  UserCheck,
  X,
  FlaskConical,
  ScanLine,
  Lock,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassButton,
  GlassNotification,
  GlassDateFilterBar,
} from '../../components/glass';
import {
  buildDateFilterQueryParams,
  parseDateFilterFromSearchParams,
  applyDateFilterToSearchParams,
  createDefaultDateFilter,
} from '../../utils/dateFilter';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import LabReportPreviewModal from '../../components/lab/LabReportPreviewModal';
import { labService } from '../../services/lab.service';
import { getLabFlagMeta } from '../../utils/labFlags';
import { formatCalendarDate } from '../../utils/visitStatus';

const toIsoDate = (d) => d.toISOString().slice(0, 10);

export default function LabPreviousResultsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Patient name autocomplete state
  const [patientInput, setPatientInput] = useState(() => searchParams.get('patientName') || '');
  const [selectedPatient, setSelectedPatient] = useState(() => {
    const pid = searchParams.get('patientId') || '';
    const pname = searchParams.get('patientName') || '';
    const pcode = searchParams.get('patientCode') || '';
    return pid ? { _id: pid, fullName: pname || 'Selected Patient', patientCode: pcode } : null;
  });
  const [patientSuggestions, setPatientSuggestions] = useState([]);
  const [patientsLoading, setPatientsLoading] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);
  const loadSeqRef = useRef(0);

  // Additional filters
  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [dateFilter, setDateFilter] = useState(() =>
    parseDateFilterFromSearchParams(searchParams, 'ALL')
  );
  const [departmentType, setDepartmentType] = useState(() => searchParams.get('departmentType') || 'ALL');
  const [testTypeId, setTestTypeId] = useState(() => searchParams.get('testTypeId') || '');
  const [reportStatus, setReportStatus] = useState(() => searchParams.get('reportStatus') || 'ALL');

  const [reports, setReports] = useState([]);
  const [filterOptions, setFilterOptions] = useState({ tests: [] });
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [previewRequestId, setPreviewRequestId] = useState(null);
  const [expandedReportIds, setExpandedReportIds] = useState([]);

  const toggleReportParams = (id) => {
    setExpandedReportIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Keep URL synced for refresh + back/forward browser navigation
  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedPatient?._id) {
      params.set('patientId', selectedPatient._id);
      if (selectedPatient.fullName) params.set('patientName', selectedPatient.fullName);
      if (selectedPatient.patientCode) params.set('patientCode', selectedPatient.patientCode);
    }
    if (q.trim()) params.set('q', q.trim());
    applyDateFilterToSearchParams(params, dateFilter, 'ALL');
    if (departmentType !== 'ALL') params.set('departmentType', departmentType);
    if (testTypeId) params.set('testTypeId', testTypeId);
    if (reportStatus !== 'ALL') params.set('reportStatus', reportStatus);
    setSearchParams(params, { replace: true });
  }, [
    selectedPatient,
    q,
    dateFilter,
    departmentType,
    testTypeId,
    reportStatus,
    setSearchParams,
  ]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onDocClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Debounced patient name lookup
  useEffect(() => {
    if (!dropdownOpen) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setPatientsLoading(true);
      try {
        const res = await labService.searchHistoryPatients({
          q: patientInput.trim() || undefined,
          limit: 15,
        });
        if (active) setPatientSuggestions(res?.patients || []);
      } catch {
        if (active) setPatientSuggestions([]);
      } finally {
        if (active) setPatientsLoading(false);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [patientInput, dropdownOpen]);

  const loadReports = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await labService.listHistoricalReports({
        patientId: selectedPatient?._id || undefined,
        q: q.trim() || undefined,
        ...buildDateFilterQueryParams(dateFilter),
        departmentType,
        testTypeId: testTypeId || undefined,
        reportStatus,
        page,
        limit: 25,
      });
      if (seq !== loadSeqRef.current) return;
      setReports(res?.reports || []);
      setFilterOptions(res?.filterOptions || { tests: [] });
      setMeta(res?.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err.response?.data?.message || 'Failed to load previous laboratory results.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [selectedPatient, q, dateFilter, departmentType, testTypeId, reportStatus, page]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleSelectPatient = (pat) => {
    setSelectedPatient(pat);
    setPatientInput(`${pat.fullName}${pat.patientCode ? ` (${pat.patientCode})` : ''}`);
    setDropdownOpen(false);
    setPage(1);
  };

  const handleClearPatient = () => {
    setSelectedPatient(null);
    setPatientInput('');
    setPage(1);
  };

  const handleClearAllFilters = () => {
    setSelectedPatient(null);
    setPatientInput('');
    setQ('');
    setDateFilter(createDefaultDateFilter('ALL'));
    setDepartmentType('ALL');
    setTestTypeId('');
    setReportStatus('ALL');
    setPage(1);
  };

  const handleDownloadPdf = async (report) => {
    try {
      const blob = await labService.downloadReportPdf(report._id);
      const url = URL.createObjectURL(blob);
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${report.requestNumber || 'lab-report'}.pdf`;
        a.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
    } catch {
      setError('Failed to generate report PDF.');
    }
  };

  const columns = [
    {
      key: 'patient',
      header: 'Patient & Visit',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{r.patientId?.fullName || '—'}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {r.patientId?.patientCode || '—'} · {r.patientId?.phone || '—'} · {r.visitId?.visitNumber || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'tests',
      header: 'Test / Examination',
      render: (r) => (
        <div>
          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.2rem' }}>
            <code>{r.requestNumber}</code>
            {(r.departmentTypes || ['LABORATORY']).map((dept) => (
              <span
                key={dept}
                className="glass-sidebar__badge"
                style={{ color: dept === 'RADIOLOGY' ? 'var(--accent-violet)' : 'var(--accent-primary)' }}
              >
                {dept === 'RADIOLOGY' ? <ScanLine size={11} /> : <FlaskConical size={11} />} {dept}
              </span>
            ))}
          </div>
          <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
            {(r.items || []).map((i) => i.testNameSnapshotEn).join(', ')}
          </div>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Request & Report Date',
      render: (r) => (
        <div style={{ fontSize: '0.78rem' }}>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Req:</span> {formatCalendarDate(r.createdAt)}
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)' }}>Rpt:</span>{' '}
            {formatCalendarDate(r.finalizedAt || r.completedAt || r.updatedAt)}
          </div>
        </div>
      ),
    },
    {
      key: 'reportStatus',
      header: 'Status',
      render: (r) => {
        const isAmended = r.reportStatusLabel === 'AMENDED' || r.hasAmendments;
        return (
          <span
            className="glass-sidebar__badge"
            style={{
              background: isAmended ? 'var(--status-warning-bg)' : 'var(--status-success-bg)',
              color: isAmended ? 'var(--status-warning)' : 'var(--status-success)',
            }}
          >
            {isAmended ? 'AMENDED' : 'FINALIZED'}
          </span>
        );
      },
    },
    {
      key: 'summary',
      header: 'Finalized Result Summary',
      render: (r) => {
        const isExpanded = expandedReportIds.includes(String(r._id));
        const allParams = (r.items || []).flatMap((it) =>
          (it.result?.parameters || []).map((pm) => ({
            ...pm,
            testName: it.testNameSnapshotEn,
          }))
        );
        const notes = (r.items || [])
          .map((it) => it.result?.interpretation || it.result?.radiologyFindings || '')
          .filter(Boolean);
        return (
          <div style={{ fontSize: '0.8rem', maxWidth: '340px', color: 'var(--text-secondary)' }}>
            <div>{r.resultSummaryText || 'Finalized diagnostic report ready for review'}</div>
            {(allParams.length > 0 || notes.length > 0) && (
              <button
                type="button"
                onClick={() => toggleReportParams(String(r._id))}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent-primary)',
                  cursor: 'pointer',
                  padding: '0.15rem 0 0',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                }}
              >
                {isExpanded ? 'Hide Parameters ▲' : `Preview Parameters (${allParams.length}) ▼`}
              </button>
            )}
            {isExpanded && (
              <div
                className="glass-surface"
                style={{
                  marginTop: '0.35rem',
                  padding: '0.45rem 0.55rem',
                  borderRadius: '8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem',
                  fontSize: '0.74rem',
                }}
              >
                {allParams.map((pm, idx) => {
                  const flagMeta = getLabFlagMeta(pm.flag);
                  return (
                    <div key={`${pm.key || pm.label}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span>
                        <strong>{pm.label}:</strong> {pm.value || '—'} {pm.unit || ''}
                        {pm.referenceRange ? ` (Ref: ${pm.referenceRange})` : ''}
                      </span>
                      <span
                        className="glass-sidebar__badge"
                        style={{
                          fontSize: '0.67rem',
                          color: flagMeta?.color || 'var(--text-secondary)',
                        }}
                      >
                        {pm.flag || 'NORMAL'}
                      </span>
                    </div>
                  );
                })}
                {notes.map((nt, idx) => (
                  <div key={idx} style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    Comment: {nt}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          <GlassButton
            size="sm"
            variant="primary"
            leftIcon={<Eye size={14} />}
            onClick={() => setPreviewRequestId(r._id)}
          >
            View Full Report
          </GlassButton>
          {typeof labService.downloadReportPdf === 'function' && (
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<Download size={14} />}
              onClick={() => handleDownloadPdf(r)}
            >
              PDF / Print
            </GlassButton>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageContent>
      <PageHeader
        title="Previous Laboratory & Radiology Results"
        subtitle="Search finalized historical reports by patient name, Patient ID, test/package, or date range"
        icon={<FileCheck2 size={20} />}
        actions={
          <span
            className="glass-sidebar__badge"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--status-success)' }}
          >
            <Lock size={12} /> Finalized Archive Only · Read-Only
          </span>
        }
      />

      {error && (
        <GlassNotification
          type="danger"
          message={error}
          action={{ label: 'Retry', onClick: loadReports }}
          onDismiss={() => setError('')}
        />
      )}

      <GlassPanel>
        {/* Primary Patient Name Autocomplete + Date Range Section */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
            gap: '0.85rem',
            marginBottom: '0.85rem',
            alignItems: 'start',
          }}
        >
          {/* Patient Name Search with Dropdown */}
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <GlassInput
              label="Search by Patient Name, Phone Number, or Patient ID"
              aria-label="Search by patient name, phone number, or ID"
              placeholder="Type full/partial name, phone (e.g. 0911...), or BMC ID..."
              value={patientInput}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setPatientInput(e.target.value);
                if (selectedPatient) setSelectedPatient(null);
                setDropdownOpen(true);
              }}
              leftIcon={<UserCheck size={16} />}
            />
            {selectedPatient && (
              <div style={{ marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                  Locked to Patient: {selectedPatient.fullName} ({selectedPatient.patientCode})
                  {selectedPatient.phone ? ` · ${selectedPatient.phone}` : ''}
                </span>
                <button
                  type="button"
                  aria-label="Clear selected patient"
                  onClick={handleClearPatient}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.2rem',
                    fontSize: '0.76rem',
                  }}
                >
                  <X size={13} /> Clear
                </button>
              </div>
            )}

            {dropdownOpen && (
              <div
                role="listbox"
                aria-label="Matching patients"
                className="glass-surface-elevated"
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  zIndex: 40,
                  marginTop: '0.25rem',
                  borderRadius: '12px',
                  maxHeight: '260px',
                  overflowY: 'auto',
                  padding: '0.35rem',
                  border: '1px solid var(--glass-border-strong)',
                }}
              >
                {patientsLoading ? (
                  <ClinicLoadingAnimation
                    variant="sm"
                    label="Searching matching patients"
                  />
                ) : patientSuggestions.length === 0 ? (
                  <div style={{ padding: '0.6rem', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    No matching patients found.
                  </div>
                ) : (
                  patientSuggestions.map((pat) => (
                    <button
                      key={pat._id}
                      type="button"
                      role="option"
                      aria-selected={selectedPatient?._id === pat._id}
                      onClick={() => handleSelectPatient(pat)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        background:
                          selectedPatient?._id === pat._id ? 'var(--accent-soft)' : 'transparent',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '0.5rem 0.65rem',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{pat.fullName}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {pat.patientCode} · {pat.phone || '—'} · {pat.sex || '—'} · {pat.ageYears ?? '—'} yrs
                        </div>
                      </div>
                      <span className="glass-sidebar__badge" style={{ fontSize: '0.72rem' }}>
                        {pat.finalizedReportsCount || 0} reports
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Date Filter Controls */}
          <GlassDateFilterBar
            compact
            value={dateFilter}
            onChange={(next) => {
              setDateFilter(next);
              setPage(1);
            }}
            defaultPreset="ALL"
            clearPreset="ALL"
            label="Report Date Filter"
          />
        </div>

        {/* Additional Filters */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem',
            alignItems: 'end',
          }}
        >
          <GlassInput
            placeholder="Filter by Patient Name, Phone, Patient ID, Request #, or Test/Package..."
            aria-label="Filter by keyword, phone, or patient ID"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label="Filter by department"
            value={departmentType}
            onChange={(e) => {
              setDepartmentType(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Modality: All' },
              { value: 'LABORATORY', label: 'Laboratory' },
              { value: 'RADIOLOGY', label: 'Radiology' },
            ]}
          />
          <GlassSelect
            aria-label="Filter by test or package"
            value={testTypeId}
            onChange={(e) => {
              setTestTypeId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'Test / Package: All' },
              ...(filterOptions.tests || []).map((t) => ({ value: t._id, label: t.nameEn })),
            ]}
          />
          <GlassSelect
            aria-label="Filter by report status"
            value={reportStatus}
            onChange={(e) => {
              setReportStatus(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Report Status: All Finalized' },
              { value: 'FINALIZED', label: 'Finalized Reports' },
              { value: 'AMENDED', label: 'Amended Reports Only' },
            ]}
          />
          <GlassButton size="sm" variant="ghost" onClick={handleClearAllFilters}>
            Reset Filters
          </GlassButton>
        </div>

        <GlassTable
          columns={columns}
          rows={reports}
          rowKey="_id"
          emptyMessage={
            loading
              ? 'Loading finalized diagnostic reports...'
              : 'No previous finalized reports match your search criteria.'
          }
        />

        {meta.totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Page {meta.page} of {meta.totalPages} ({meta.total} finalized reports)
            </span>
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </GlassButton>
              <GlassButton
                size="sm"
                variant="secondary"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </GlassButton>
            </div>
          </div>
        )}
      </GlassPanel>

      <LabReportPreviewModal
        isOpen={Boolean(previewRequestId)}
        requestId={previewRequestId}
        onClose={() => setPreviewRequestId(null)}
      />
    </PageContent>
  );
}
