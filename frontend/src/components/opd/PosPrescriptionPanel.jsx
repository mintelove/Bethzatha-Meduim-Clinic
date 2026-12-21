import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Pill,
  ExternalLink,
  Search,
  Plus,
  Trash2,
  Eye,
  Save,
  RotateCcw,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
} from 'lucide-react';
import {
  GlassPanel,
  GlassInput,
  GlassSelect,
  GlassButton,
  GlassNotification,
} from '../glass';
import {
  CUSTOM_OPTION,
  DOSAGE_OPTIONS,
  FREQUENCY_OPTIONS,
  DURATION_OPTIONS,
  ROUTE_OPTIONS,
  TIMING_OPTIONS,
  inferDefaultRoute,
  findCatalogMedicine,
} from '../../constants/prescriptionOptions';

/**
 * POS-style two-column Digital Prescription interface matching WalkInPharmacyPosPage
 * without modifying the POS page or duplicating the pharmacy medicine catalog.
 *
 * Left Panel:  Searchable verified pharmacy medicine catalog (same cards & badges as POS)
 * Right Panel: Compact POS-style Prescription Cart with editable dosage/frequency/duration/
 *              quantity/route/timing/instructions/notes, totals bar, draft, preview, & submit.
 */
export default function PosPrescriptionPanel({
  rxMode,
  setRxMode,
  rxItems,
  setRxItems,
  rxNotes,
  setRxNotes,
  rxEvaluation,
  stockMedicines = [],
  medSearchQuery,
  setMedSearchQuery,
  medSearchInputRef,
  rxDraftSavedAt,
  savingRxDraft,
  submitting,
  activeVisit,
  pendingClinicPrescriptions = [],
  lastSavedExternalRx,
  createEmptyRxItem,
  onSaveDraft,
  onClearForm,
  onOpenPreview,
  onOpenReview,
  onCompleteVisit,
  onPrintExternalRx,
  rxInlineError = '',
  onDismissInlineError = null,
}) {
  const { t } = useTranslation();
  const [collapsedLines, setCollapsedLines] = useState({});

  useEffect(() => {
    if (rxInlineError) {
      setCollapsedLines({});
    }
  }, [rxInlineError]);

  const toggleLineCollapse = (idx) => {
    setCollapsedLines((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const needle = String(medSearchQuery || '').trim().toLowerCase();
  const filteredMedicines = needle
    ? stockMedicines.filter((m) =>
        `${m.medicineName || ''} ${m.genericName || ''} ${m.brandName || ''} ${m.strength || ''} ${m.category || ''} ${m.sku || ''}`
          .toLowerCase()
          .includes(needle)
      )
    : stockMedicines;

  const selectedCount = rxItems.filter((x) => x.medicineId || x.medicineName.trim()).length;

  const buildItemFromCatalog = (m, isExternal = false) => ({
    medicineId: String(m._id),
    medicineName: m.medicineName || `${m.genericName} ${m.strength || ''}`.trim(),
    strength: m.strength || '',
    dosageForm: m.dosageForm || '',
    dosage: '',
    dosageCustomMode: false,
    frequency: '',
    frequencyCustomMode: false,
    durationDays: 5,
    durationCustomMode: false,
    quantity: 1,
    route: inferDefaultRoute(m.dosageForm),
    timing: '',
    instructions: isExternal ? 'Purchase at outside pharmacy' : '',
    itemNotes: '',
  });

  const addCatalogItemToCart = (m, { forceExternal = false } = {}) => {
    const useExt = forceExternal || rxMode === 'EXTERNAL_MANUAL';
    if (forceExternal && rxMode !== 'EXTERNAL_MANUAL') {
      setRxMode('EXTERNAL_MANUAL');
    }
    setRxItems((prev) => {
      const emptyIdx = prev.findIndex((x) =>
        useExt ? !x.medicineName.trim() : !x.medicineId && !x.medicineName.trim()
      );
      const nextItem = buildItemFromCatalog(m, useExt);
      if (emptyIdx >= 0) {
        return prev.map((x, i) => (i === emptyIdx ? nextItem : x));
      }
      return [...prev, nextItem];
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Top Mode & Action Strip (matches POS page header controls) */}
      <GlassPanel>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.6rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <GlassButton
              type="button"
              size="sm"
              variant={rxMode === 'CLINIC_PHARMACY' ? 'primary' : 'secondary'}
              leftIcon={<Pill size={14} />}
              onClick={() => setRxMode('CLINIC_PHARMACY')}
            >
              Clinic Pharmacy Prescription
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              variant={rxMode === 'EXTERNAL_MANUAL' ? 'primary' : 'secondary'}
              leftIcon={<ExternalLink size={14} />}
              onClick={() => setRxMode('EXTERNAL_MANUAL')}
            >
              External / Manual Prescription
            </GlassButton>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {rxDraftSavedAt && (
              <span className="glass-sidebar__badge" style={{ color: 'var(--status-info)' }}>
                Draft Restored · {new Date(rxDraftSavedAt).toLocaleTimeString()}
              </span>
            )}
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              data-section-preview="prescription"
              leftIcon={<Eye size={14} />}
              onClick={onOpenPreview}
            >
              Preview
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<Save size={14} />}
              loading={savingRxDraft}
              disabled={savingRxDraft || submitting}
              onClick={onSaveDraft}
            >
              Save Draft
            </GlassButton>
            <GlassButton
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<RotateCcw size={14} />}
              onClick={onClearForm}
            >
              Clear Form
            </GlassButton>
          </div>
        </div>

        {rxMode === 'EXTERNAL_MANUAL' && (
          <div style={{ marginTop: '0.75rem' }}>
            <GlassNotification
              type="info"
              message="External / Manual Prescription: Select any medicine from the catalog or type custom medicines. Patient purchases outside the clinic (0.00 ETB clinic billing & zero stock deduction)."
            />
          </div>
        )}

        {rxMode === 'CLINIC_PHARMACY' &&
          stockMedicines.length > 0 &&
          stockMedicines.every((m) => Number(m.availableQuantity || 0) <= 0) && (
            <div style={{ marginTop: '0.75rem' }}>
              <GlassNotification
                type="warning"
                title="No Verified Clinic Stock Batches Available Yet"
                message={`0 of ${stockMedicines.length} catalog medicines currently have verified non-expired batches. Admin must verify batch expiry dates in Medicine Catalog before clinic pharmacy dispensing, or switch to External / Manual Prescription.`}
              />
            </div>
          )}
      </GlassPanel>

      {/* POS-Style Two-Column Split Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
          gap: '1rem',
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: Verified Pharmacy Medicines Catalog (matches POS left panel) */}
        <GlassPanel>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.65rem',
              gap: '0.5rem',
              flexWrap: 'wrap',
            }}
          >
            <h3 style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <ShoppingBag size={16} /> Verified Pharmacy Medicines
            </h3>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              {filteredMedicines.length} matched · {selectedCount} in Rx
            </span>
          </div>

          <div style={{ marginBottom: '0.8rem' }}>
            <GlassInput
              ref={medSearchInputRef}
              aria-label={
                rxMode === 'EXTERNAL_MANUAL'
                  ? 'Search Catalog to Add External Medicines'
                  : 'Search Clinic Pharmacy Catalog'
              }
              placeholder="Search medicine name, generic, brand, strength, category..."
              value={medSearchQuery}
              onChange={(e) => setMedSearchQuery(e.target.value)}
              leftIcon={<Search size={15} />}
            />
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem',
              maxHeight: '620px',
              overflowY: 'auto',
              paddingRight: '0.15rem',
            }}
          >
            {stockMedicines.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                No pharmacy catalog medicines loaded yet.
              </p>
            ) : filteredMedicines.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                No catalog medicines match &ldquo;{medSearchQuery}&rdquo;. Switch to External / Manual Prescription to prescribe freely.
              </p>
            ) : (
              filteredMedicines.slice(0, 150).map((m) => {
                const avail = Number(m.availableQuantity || 0);
                const isVerifiedAvailable = avail > 0 && m.isActive !== false;
                const medTitle = m.medicineName || `${m.genericName} ${m.strength || ''}`.trim();
                const isAlreadySelected =
                  rxMode === 'EXTERNAL_MANUAL'
                    ? rxItems.some((x) => x.medicineName.trim().toLowerCase() === medTitle.toLowerCase())
                    : rxItems.some((x) => x.medicineId === m._id);

                const stockText = isVerifiedAvailable
                  ? `Verified Stock: ${avail} ${m.unit || 'UNIT'}`
                  : m.isActive === false
                  ? 'INACTIVE'
                  : m.expiredQuantity > 0
                  ? 'EXPIRED STOCK (Blocked)'
                  : m.unverifiedQuantity > 0
                  ? 'UNVERIFIED STOCK (Blocked)'
                  : 'OUT OF STOCK';

                return (
                  <div
                    key={m._id}
                    className="glass-surface"
                    style={{
                      padding: '0.62rem 0.78rem',
                      borderRadius: '0.65rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.55rem',
                      flexWrap: 'wrap',
                      borderColor: isAlreadySelected ? 'rgba(56, 189, 248, 0.5)' : undefined,
                      background: isAlreadySelected ? 'rgba(56, 189, 248, 0.08)' : undefined,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{medTitle}</div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        {m.category} · {m.dosageForm} ·{' '}
                        <strong>
                          {Number(m.sellingPrice || 0) > 0
                            ? `${Number(m.sellingPrice).toFixed(2)} ETB`
                            : 'Price not set'}
                        </strong>
                      </div>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          color: isVerifiedAvailable ? 'var(--status-success)' : 'var(--status-warning)',
                          fontWeight: 700,
                        }}
                      >
                        {stockText}
                        {isVerifiedAvailable && m.earliestBatchNumber ? ` · Batch ${m.earliestBatchNumber}` : ''}
                        {isVerifiedAvailable && m.earliestExpiry
                          ? ` · Exp ${new Date(m.earliestExpiry).toLocaleDateString()}`
                          : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.35rem', flexShrink: 0, alignItems: 'center', flexWrap: 'wrap' }}>
                      {rxMode === 'EXTERNAL_MANUAL' ? (
                        <>
                          {isAlreadySelected && (
                            <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                              Added
                            </span>
                          )}
                          <GlassButton
                            type="button"
                            size="sm"
                            variant={isAlreadySelected ? 'secondary' : 'primary'}
                            leftIcon={<Plus size={13} />}
                            onClick={() => addCatalogItemToCart(m)}
                          >
                            {isAlreadySelected ? 'Add Line' : 'Add External'}
                          </GlassButton>
                        </>
                      ) : isVerifiedAvailable ? (
                        isAlreadySelected ? (
                          <>
                            <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                              Added
                            </span>
                            <GlassButton
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setRxItems((prev) => {
                                  const dupIdx = prev.findIndex((x) => x.medicineId === m._id);
                                  if (dupIdx < 0) return prev;
                                  return prev.map((x, i) =>
                                    i === dupIdx
                                      ? { ...x, quantity: Math.min(avail, Number(x.quantity || 1) + 1) }
                                      : x
                                  );
                                });
                              }}
                            >
                              +1 Qty
                            </GlassButton>
                            <GlassButton
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => addCatalogItemToCart(m)}
                            >
                              + Add Line
                            </GlassButton>
                          </>
                        ) : (
                          <GlassButton
                            type="button"
                            size="sm"
                            variant="primary"
                            onClick={() => addCatalogItemToCart(m)}
                          >
                            + Select
                          </GlassButton>
                        )
                      ) : (
                        <GlassButton
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => addCatalogItemToCart(m, { forceExternal: true })}
                        >
                          Prescribe Externally
                        </GlassButton>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </GlassPanel>

        {/* RIGHT COLUMN: POS-Style Prescription Cart & Medication Form */}
        <GlassPanel elevated>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '0.5rem',
              flexWrap: 'wrap',
              marginBottom: '0.75rem',
            }}
          >
            <h3 style={{ fontSize: '1rem', fontWeight: 800 }}>
              Prescription Cart ({selectedCount})
            </h3>
            <span className="glass-sidebar__badge">
              {rxMode === 'EXTERNAL_MANUAL' ? 'External · 0.00 ETB Clinic Charge' : 'No stock deducted until dispensed'}
            </span>
          </div>

          <form onSubmit={onOpenReview} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {rxItems.map((item, idx) => {
              const selectedMed = findCatalogMedicine(item, stockMedicines);
              const lineEval = rxEvaluation.lines.find((l) => l.index === idx);
              const isCollapsed = Boolean(collapsedLines[idx]);
              const dosageSelectVal = item.dosageCustomMode
                ? CUSTOM_OPTION
                : DOSAGE_OPTIONS.includes(item.dosage)
                ? item.dosage
                : item.dosage
                ? CUSTOM_OPTION
                : '';
              const freqSelectVal = item.frequencyCustomMode
                ? CUSTOM_OPTION
                : FREQUENCY_OPTIONS.includes(item.frequency)
                ? item.frequency
                : item.frequency
                ? CUSTOM_OPTION
                : '';
              const durNum = Number(item.durationDays);
              const durSelectVal = item.durationCustomMode
                ? CUSTOM_OPTION
                : DURATION_OPTIONS.includes(durNum)
                ? String(durNum)
                : CUSTOM_OPTION;
              const missingRequired =
                (item.medicineId || item.medicineName.trim()) &&
                (!item.dosage.trim() || !item.frequency.trim() || !(Number(item.durationDays) >= 1) || !(Number(item.quantity) >= 1));

              return (
                <div
                  key={idx}
                  className="glass-surface"
                  style={{
                    padding: '0.7rem 0.8rem',
                    borderRadius: '0.75rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.6rem',
                    borderColor: missingRequired ? 'rgba(245, 158, 11, 0.5)' : undefined,
                  }}
                >
                  {/* Compact POS Cart Row Header */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.45rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                      <span className="glass-sidebar__badge">
                        Medicine Line #{idx + 1}
                        {item.medicineName ? ` · ${item.medicineName}` : ''}
                      </span>
                      {(item.dosage || item.frequency) && (
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
                          {[
                            item.dosage,
                            item.frequency,
                            item.durationDays ? `${item.durationDays}d` : '',
                            item.route,
                            item.timing,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexShrink: 0 }}>
                      {lineEval?.subtotal !== null && lineEval?.subtotal !== undefined && rxMode === 'CLINIC_PHARMACY' && (
                        <strong style={{ fontSize: '0.84rem', color: 'var(--status-success)' }}>
                          {lineEval.subtotal.toFixed(2)} ETB
                        </strong>
                      )}
                      <GlassButton
                        size="sm"
                        variant="ghost"
                        type="button"
                        aria-label={isCollapsed ? `Edit line ${idx + 1}` : `Collapse line ${idx + 1}`}
                        onClick={() => toggleLineCollapse(idx)}
                      >
                        {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        variant="danger"
                        type="button"
                        aria-label={rxItems.length > 1 ? `Remove line ${idx + 1}` : `Clear line ${idx + 1}`}
                        onClick={() =>
                          setRxItems((prev) =>
                            prev.length > 1 ? prev.filter((_, i) => i !== idx) : [createEmptyRxItem()]
                          )
                        }
                      >
                        <Trash2 size={13} />
                      </GlassButton>
                    </div>
                  </div>

                  {/* Compact Editable POS Inputs Grid */}
                  {!isCollapsed && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: '0.6rem',
                        alignItems: 'end',
                      }}
                    >
                      <GlassInput
                        label={`${t('opd.rx.medicine')} *`}
                        value={item.medicineName}
                        readOnly={rxMode === 'CLINIC_PHARMACY' && Boolean(item.medicineId)}
                        placeholder={rxMode === 'CLINIC_PHARMACY' ? 'Select from catalog' : 'Medicine name'}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, medicineName: e.target.value } : x))
                          )
                        }
                        required
                      />
                      <GlassInput
                        label={t('opd.rx.strength')}
                        placeholder="e.g. 500 mg"
                        value={item.strength}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, strength: e.target.value } : x))
                          )
                        }
                      />

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        <GlassSelect
                          label={`${t('opd.rx.dosage')} *`}
                          value={dosageSelectVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRxItems((prev) =>
                              prev.map((x, i) => {
                                if (i !== idx) return x;
                                if (v === CUSTOM_OPTION) {
                                  return {
                                    ...x,
                                    dosageCustomMode: true,
                                    dosage: DOSAGE_OPTIONS.includes(x.dosage) ? '' : x.dosage,
                                  };
                                }
                                return { ...x, dosageCustomMode: false, dosage: v };
                              })
                            );
                          }}
                          options={[
                            { value: '', label: 'Select dosage...' },
                            ...DOSAGE_OPTIONS.map((opt) => ({ value: opt, label: opt })),
                            { value: CUSTOM_OPTION, label: 'Custom dosage...' },
                          ]}
                        />
                        {(item.dosageCustomMode || (item.dosage && !DOSAGE_OPTIONS.includes(item.dosage))) && (
                          <GlassInput
                            placeholder="Enter custom dosage (e.g. 1.5 tabs)"
                            value={item.dosage}
                            onChange={(e) =>
                              setRxItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, dosage: e.target.value, dosageCustomMode: true } : x
                                )
                              )
                            }
                          />
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        <GlassSelect
                          label={`${t('opd.rx.frequency')} *`}
                          value={freqSelectVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRxItems((prev) =>
                              prev.map((x, i) => {
                                if (i !== idx) return x;
                                if (v === CUSTOM_OPTION) {
                                  return {
                                    ...x,
                                    frequencyCustomMode: true,
                                    frequency: FREQUENCY_OPTIONS.includes(x.frequency) ? '' : x.frequency,
                                  };
                                }
                                return { ...x, frequencyCustomMode: false, frequency: v };
                              })
                            );
                          }}
                          options={[
                            { value: '', label: 'Select frequency...' },
                            ...FREQUENCY_OPTIONS.map((opt) => ({ value: opt, label: opt })),
                            { value: CUSTOM_OPTION, label: 'Custom frequency...' },
                          ]}
                        />
                        {(item.frequencyCustomMode || (item.frequency && !FREQUENCY_OPTIONS.includes(item.frequency))) && (
                          <GlassInput
                            placeholder="Enter custom frequency"
                            value={item.frequency}
                            onChange={(e) =>
                              setRxItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, frequency: e.target.value, frequencyCustomMode: true } : x
                                )
                              )
                            }
                          />
                        )}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        <GlassSelect
                          label={t('opd.rx.durationDays')}
                          value={durSelectVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            setRxItems((prev) =>
                              prev.map((x, i) => {
                                if (i !== idx) return x;
                                if (v === CUSTOM_OPTION) {
                                  return { ...x, durationCustomMode: true };
                                }
                                return { ...x, durationCustomMode: false, durationDays: Number(v) };
                              })
                            );
                          }}
                          options={[
                            ...DURATION_OPTIONS.map((d) => ({
                              value: String(d),
                              label: `${d} ${d === 1 ? 'day' : 'days'}`,
                            })),
                            { value: CUSTOM_OPTION, label: 'Custom duration...' },
                          ]}
                        />
                        {(item.durationCustomMode || !DURATION_OPTIONS.includes(durNum)) && (
                          <GlassInput
                            type="number"
                            min="1"
                            max="365"
                            placeholder="Days"
                            value={item.durationDays}
                            onChange={(e) =>
                              setRxItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, durationDays: e.target.value, durationCustomMode: true } : x
                                )
                              )
                            }
                          />
                        )}
                      </div>

                      <GlassInput
                        label={t('opd.rx.quantity')}
                        type="number"
                        min="1"
                        max={
                          selectedMed && selectedMed.availableQuantity > 0 && rxMode === 'CLINIC_PHARMACY'
                            ? selectedMed.availableQuantity
                            : 1000
                        }
                        value={item.quantity}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x))
                          )
                        }
                        required
                      />

                      <GlassSelect
                        label={t('opd.rx.route')}
                        value={item.route}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, route: e.target.value } : x))
                          )
                        }
                        options={ROUTE_OPTIONS.map((rt) => ({ value: rt, label: rt }))}
                      />

                      <GlassSelect
                        label="Timing"
                        value={item.timing || ''}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, timing: e.target.value } : x))
                          )
                        }
                        options={[
                          { value: '', label: 'Select timing...' },
                          ...TIMING_OPTIONS.map((tm) => ({ value: tm, label: tm })),
                        ]}
                      />

                      <GlassInput
                        label={t('opd.rx.instructions')}
                        placeholder="e.g. Take with plenty of water"
                        value={item.instructions}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, instructions: e.target.value } : x))
                          )
                        }
                      />

                      <GlassInput
                        label="Additional Note"
                        placeholder="Optional item note"
                        value={item.itemNotes || ''}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, itemNotes: e.target.value } : x))
                          )
                        }
                      />
                    </div>
                  )}

                  {selectedMed && (
                    <div
                      style={{
                        display: 'flex',
                        gap: '0.45rem',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        paddingTop: '0.35rem',
                        borderTop: '1px solid var(--glass-border)',
                        fontSize: '0.73rem',
                      }}
                    >
                      {selectedMed.availableQuantity > 0 ? (
                        <span className="glass-sidebar__badge" style={{ color: 'var(--status-success)' }}>
                          Stock: {selectedMed.availableQuantity} {selectedMed.unit}
                          {lineEval?.batchNumber ? ` · ${lineEval.batchNumber}` : ''}
                        </span>
                      ) : (
                        <span className="glass-sidebar__badge" style={{ color: 'var(--status-warning)' }}>
                          {selectedMed.unverifiedQuantity > 0
                            ? `Unverified (${selectedMed.unverifiedQuantity} ${selectedMed.unit})`
                            : selectedMed.expiredQuantity > 0
                            ? 'Expired Only'
                            : 'Out of Stock'}
                        </span>
                      )}
                      {lineEval?.unitPrice !== null && lineEval?.unitPrice !== undefined ? (
                        <span className="glass-sidebar__badge">
                          {lineEval.unitPrice.toFixed(2)} ETB / {selectedMed.unit || 'unit'}
                        </span>
                      ) : (
                        <span className="glass-sidebar__badge" style={{ color: 'var(--status-danger)' }}>
                          ⚠ Missing Price
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* POS-Style Totals & Summary Bar */}
            <div
              className="glass-surface"
              style={{
                padding: '0.75rem 0.9rem',
                borderRadius: '0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.35rem 0.75rem',
                  fontSize: '0.96rem',
                  fontWeight: 800,
                }}
              >
                <span>
                  {rxMode === 'EXTERNAL_MANUAL' ? 'External Rx Charge' : 'Clinic Pharmacy Summary'}
                </span>
                <span style={{ color: rxMode === 'EXTERNAL_MANUAL' ? 'var(--text-secondary)' : 'var(--status-success)' }}>
                  {rxMode === 'EXTERNAL_MANUAL'
                    ? '0.00 ETB'
                    : `Estimated Combined Total: ${rxEvaluation.estimatedTotal.toFixed(2)} ETB`}
                </span>
              </div>
              {rxMode === 'CLINIC_PHARMACY' && !rxEvaluation.canSubmitClinic && rxEvaluation.lines.length > 0 && (
                <div style={{ fontSize: '0.76rem', color: 'var(--status-warning)', fontWeight: 600 }}>
                  {rxEvaluation.hasMissingPrice
                    ? '⚠ Selling price missing — resolve before sending'
                    : '⚠ Unverified or insufficient stock — review or switch to External Rx'}
                </div>
              )}
            </div>

            <GlassInput
              label={rxMode === 'EXTERNAL_MANUAL' ? 'External Prescription Notes' : 'Clinical Pharmacy Notes'}
              placeholder="Optional prescription-level notes..."
              value={rxNotes}
              onChange={(e) => setRxNotes(e.target.value)}
            />

            {pendingClinicPrescriptions.length > 0 && (
              <GlassNotification
                type="info"
                message={`Pending clinic pharmacy dispensing (${pendingClinicPrescriptions.map((r) => r.prescriptionNumber).join(', ')}). Reception will collect payment, dispense stock, and complete the visit.`}
              />
            )}

            {lastSavedExternalRx && (
              <GlassNotification
                type="success"
                title={`External Prescription Saved: ${lastSavedExternalRx.prescriptionNumber}`}
                message="No clinic payment or stock deduction created. You may print the external prescription or Complete Visit."
                action={{
                  label: 'Print External Rx (PDF)',
                  onClick: () => onPrintExternalRx(lastSavedExternalRx._id, lastSavedExternalRx.prescriptionNumber),
                }}
              />
            )}

            {rxInlineError && (
              <div data-testid="rx-inline-error" role="alert">
                <GlassNotification
                  type="danger"
                  title="Please Complete Prescription"
                  message={rxInlineError}
                  onDismiss={onDismissInlineError || undefined}
                />
              </div>
            )}

            {/* Action Buttons (matching POS footer hierarchy) */}
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                <GlassButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => {
                    if (rxMode === 'EXTERNAL_MANUAL') {
                      setRxItems((prev) => [...prev, createEmptyRxItem()]);
                      return;
                    }
                    setRxItems((prev) =>
                      prev.some((x) => !x.medicineId && !x.medicineName.trim())
                        ? prev
                        : [...prev, createEmptyRxItem()]
                    );
                    medSearchInputRef?.current?.focus();
                  }}
                >
                  {t('opd.rx.addMedicine')}
                </GlassButton>
                <GlassButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Save size={14} />}
                  loading={savingRxDraft}
                  disabled={savingRxDraft || submitting}
                  onClick={onSaveDraft}
                >
                  Save Draft
                </GlassButton>
              </div>
              <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                {pendingClinicPrescriptions.length === 0 && activeVisit?.status !== 'COMPLETED' && (
                  <GlassButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<CheckCircle2 size={14} />}
                    onClick={onCompleteVisit}
                    disabled={submitting}
                  >
                    Complete Visit
                  </GlassButton>
                )}
                <GlassButton type="submit" loading={submitting} disabled={submitting}>
                  {rxMode === 'EXTERNAL_MANUAL'
                    ? 'Review & Save External Prescription'
                    : 'Review Prescription & Send'}
                </GlassButton>
              </div>
            </div>
          </form>
        </GlassPanel>
      </div>
    </div>
  );
}
