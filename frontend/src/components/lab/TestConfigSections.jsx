import { Plus, Trash2, Sparkles, Eye, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { GlassButton, GlassInput, GlassSelect } from '../glass';
import {
  CLINICAL_INTERPRETATION_DISCLAIMER,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
  emptyParamInterpretationTemplate,
} from '../../utils/labInterpretationDefaults';

const QUALITATIVE_SUGGESTIONS = ['Negative', 'Positive', 'Normal', 'Abnormal', 'Non-Reactive', 'Reactive'];

export function ParameterReferenceRangeEditor({
  prm,
  idx,
  onChangeParam,
  onRemoveParam,
  interpretationMode,
  category,
  testMeta,
}) {
  const [expanded, setExpanded] = useState(idx === 0);
  const sexRanges = Array.isArray(prm.sexRanges) ? prm.sexRanges : [];
  const interp = prm.interpretationTemplates || emptyParamInterpretationTemplate();

  const updateField = (field, value) => onChangeParam(idx, { ...prm, [field]: value });

  const updateSexRange = (rIdx, patch) => {
    const next = sexRanges.map((r, i) => (i === rIdx ? { ...r, ...patch } : r));
    updateField('sexRanges', next);
  };

  const addSexRange = () => {
    updateField('sexRanges', [
      ...sexRanges,
      {
        sex: 'ANY',
        ageGroup: 'ALL',
        minAge: '',
        maxAge: '',
        isPregnant: false,
        minNormal: '',
        maxNormal: '',
        criticalMin: '',
        criticalMax: '',
        qualitativeReference: '',
        referenceRangeText: '',
      },
    ]);
    setExpanded(true);
  };

  const removeSexRange = (rIdx) => {
    updateField(
      'sexRanges',
      sexRanges.filter((_, i) => i !== rIdx)
    );
  };

  const loadParamDefaults = () => {
    const defaults = getDefaultParameterInterpretationTemplates({
      param: prm,
      category,
      test: testMeta,
    });
    updateField('interpretationTemplates', defaults);
    setExpanded(true);
  };

  return (
    <div
      className="glass-surface"
      style={{
        borderRadius: '12px',
        border: '1px solid var(--glass-border)',
        padding: '0.72rem',
        marginBottom: '0.6rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.6rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            background: 'transparent',
            border: 'none',
            color: 'var(--text-primary)',
            fontWeight: 800,
            fontSize: '0.86rem',
            cursor: 'pointer',
            padding: 0,
          }}
        >
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          <span>{prm.labelEn || prm.key || `Parameter ${idx + 1}`}</span>
          {prm.unit && <span className="glass-sidebar__badge">{prm.unit}</span>}
          {sexRanges.length > 0 && (
            <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem' }}>
              {sexRanges.length} demographic range{sexRanges.length > 1 ? 's' : ''}
            </span>
          )}
        </button>
        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
          <GlassButton type="button" size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Collapse' : 'Configure Ranges'}
          </GlassButton>
          <GlassButton type="button" size="sm" variant="danger" onClick={() => onRemoveParam(idx)} aria-label="Remove parameter">
            <Trash2 size={13} />
          </GlassButton>
        </div>
      </div>

      {/* Core Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: '0.5rem' }}>
        <GlassInput
          label="Key *"
          value={prm.key || ''}
          onChange={(e) => updateField('key', e.target.value)}
        />
        <GlassInput
          label="Label *"
          value={prm.labelEn || ''}
          onChange={(e) => updateField('labelEn', e.target.value)}
        />
        <GlassInput
          label="Unit"
          placeholder="e.g. g/dL, mmol/L"
          value={prm.unit || ''}
          onChange={(e) => updateField('unit', e.target.value)}
        />
        <GlassSelect
          label="Input Type"
          value={prm.inputType || 'TEXT'}
          onChange={(e) => updateField('inputType', e.target.value)}
          options={[
            { value: 'NUMBER', label: 'Numeric' },
            { value: 'TEXT', label: 'Text / Qualitative' },
            { value: 'SELECT', label: 'Dropdown Select' },
          ]}
        />
      </div>

      {expanded && (
        <>
          {/* Default Reference Range Fields */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 130px), 1fr))',
              gap: '0.5rem',
              paddingTop: '0.45rem',
              borderTop: '1px dashed var(--glass-border)',
            }}
          >
            <GlassInput
              label="Min Normal"
              type="number"
              step="any"
              placeholder="e.g. 12"
              value={prm.minNormal ?? ''}
              onChange={(e) => updateField('minNormal', e.target.value)}
            />
            <GlassInput
              label="Max Normal"
              type="number"
              step="any"
              placeholder="e.g. 16"
              value={prm.maxNormal ?? ''}
              onChange={(e) => updateField('maxNormal', e.target.value)}
            />
            <GlassInput
              label="Critical Min"
              type="number"
              step="any"
              value={prm.criticalMin ?? ''}
              onChange={(e) => updateField('criticalMin', e.target.value)}
            />
            <GlassInput
              label="Critical Max"
              type="number"
              step="any"
              value={prm.criticalMax ?? ''}
              onChange={(e) => updateField('criticalMax', e.target.value)}
            />
            <GlassInput
              label="Reference Range Text"
              placeholder="e.g. 12.0 - 16.0 g/dL"
              value={prm.referenceRangeText || ''}
              onChange={(e) => updateField('referenceRangeText', e.target.value)}
            />
            <GlassInput
              label="Qualitative Reference"
              placeholder="Negative / Normal"
              value={prm.qualitativeReference || ''}
              onChange={(e) => updateField('qualitativeReference', e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Quick qualitative:</span>
            {QUALITATIVE_SUGGESTIONS.map((qVal) => (
              <button
                key={qVal}
                type="button"
                className="glass-sidebar__badge"
                style={{ cursor: 'pointer', fontSize: '0.68rem' }}
                onClick={() =>
                  onChangeParam(idx, {
                    ...prm,
                    qualitativeReference: qVal,
                    referenceRangeText: prm.referenceRangeText || qVal,
                  })
                }
              >
                {qVal}
              </button>
            ))}
          </div>

          {/* Gender, Age & Pregnancy-Specific Override Ranges */}
          <div style={{ borderTop: '1px dashed var(--glass-border)', paddingTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
              <strong style={{ fontSize: '0.8rem' }}>
                Gender / Age / Pregnancy-Specific Reference Ranges ({sexRanges.length})
              </strong>
              <GlassButton type="button" size="sm" variant="secondary" leftIcon={<Plus size={12} />} onClick={addSexRange}>
                Add Specific Range
              </GlassButton>
            </div>

            {sexRanges.map((sr, rIdx) => (
              <div
                key={rIdx}
                style={{
                  padding: '0.55rem',
                  borderRadius: '10px',
                  border: '1px solid var(--glass-border)',
                  background: 'var(--glass-bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 125px), 1fr))', gap: '0.45rem', alignItems: 'end' }}>
                  <GlassSelect
                    label="Gender"
                    value={sr.sex || 'ANY'}
                    onChange={(e) => updateSexRange(rIdx, { sex: e.target.value })}
                    options={[
                      { value: 'ANY', label: 'Both / Any' },
                      { value: 'MALE', label: 'Male' },
                      { value: 'FEMALE', label: 'Female' },
                    ]}
                  />
                  <GlassSelect
                    label="Age Group"
                    value={sr.ageGroup || 'ALL'}
                    onChange={(e) => {
                      const nextAge = e.target.value;
                      updateSexRange(rIdx, {
                        ageGroup: nextAge,
                        minAge: nextAge === 'ADULT' ? 18 : nextAge === 'CHILD' ? 0 : sr.minAge,
                        maxAge: nextAge === 'CHILD' ? 17 : nextAge === 'ADULT' ? '' : sr.maxAge,
                      });
                    }}
                    options={[
                      { value: 'ALL', label: 'All Ages' },
                      { value: 'ADULT', label: 'Adult (18+)' },
                      { value: 'CHILD', label: 'Child (<18)' },
                      { value: 'CUSTOM', label: 'Custom Range' },
                    ]}
                  />
                  <GlassInput
                    label="Min Age (yrs)"
                    type="number"
                    min="0"
                    value={sr.minAge ?? ''}
                    onChange={(e) => updateSexRange(rIdx, { minAge: e.target.value, ageGroup: 'CUSTOM' })}
                  />
                  <GlassInput
                    label="Max Age (yrs)"
                    type="number"
                    min="0"
                    value={sr.maxAge ?? ''}
                    onChange={(e) => updateSexRange(rIdx, { maxAge: e.target.value, ageGroup: 'CUSTOM' })}
                  />
                  <GlassInput
                    label="Min Normal"
                    type="number"
                    step="any"
                    value={sr.minNormal ?? ''}
                    onChange={(e) => updateSexRange(rIdx, { minNormal: e.target.value })}
                  />
                  <GlassInput
                    label="Max Normal"
                    type="number"
                    step="any"
                    value={sr.maxNormal ?? ''}
                    onChange={(e) => updateSexRange(rIdx, { maxNormal: e.target.value })}
                  />
                  <GlassInput
                    label="Range Text"
                    placeholder="e.g. 11.0 - 15.0"
                    value={sr.referenceRangeText || ''}
                    onChange={(e) => updateSexRange(rIdx, { referenceRangeText: e.target.value })}
                  />
                  <GlassInput
                    label="Qualitative Ref"
                    placeholder="Negative / Normal"
                    value={sr.qualitativeReference || ''}
                    onChange={(e) => updateSexRange(rIdx, { qualitativeReference: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(sr.isPregnant)}
                      onChange={(e) =>
                        updateSexRange(rIdx, {
                          isPregnant: e.target.checked,
                          sex: e.target.checked ? 'FEMALE' : sr.sex,
                        })
                      }
                    />
                    <span>Pregnancy-specific range (optional)</span>
                  </label>
                  <GlassButton type="button" size="sm" variant="ghost" onClick={() => removeSexRange(rIdx)}>
                    Remove Range
                  </GlassButton>
                </div>
              </div>
            ))}
          </div>

          {/* Per-Parameter Clinical Interpretation Template (only when PER_PARAMETER mode!) */}
          {interpretationMode === 'PER_PARAMETER' && (
            <div style={{ borderTop: '1px dashed var(--glass-border)', paddingTop: '0.55rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                <strong style={{ fontSize: '0.8rem' }}>
                  Clinical Interpretation Sample Templates (For this parameter)
                </strong>
                <GlassButton type="button" size="sm" variant="ghost" leftIcon={<Sparkles size={12} />} onClick={loadParamDefaults}>
                  Load Sample Template
                </GlassButton>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '0.45rem' }}>
                {[
                  ['normal', 'Normal Pattern'],
                  ['low', 'Low Pattern'],
                  ['high', 'High Pattern'],
                  ['positive', 'Positive / Reactive'],
                  ['negative', 'Negative / Non-Reactive'],
                  ['abnormal', 'Abnormal Pattern'],
                  ['clinicalSignificance', 'Clinical Significance'],
                  ['limitations', 'Limitations / Correlation'],
                ].map(([fieldKey, fieldLabel]) => (
                  <label key={fieldKey} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                    <span>{fieldLabel}</span>
                    <textarea
                      rows={2}
                      className="glass-input"
                      style={{ resize: 'vertical', fontSize: '0.78rem', fontWeight: 400 }}
                      value={interp[fieldKey] || ''}
                      onChange={(e) =>
                        updateField('interpretationTemplates', {
                          ...interp,
                          [fieldKey]: e.target.value,
                        })
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function InterpretationConfigAndPreview({
  testForm,
  setTestForm,
  category,
}) {
  const whole = testForm.wholeTestInterpretationTemplates || {};
  const isWhole = testForm.interpretationMode === 'WHOLE_TEST';

  const handleLoadWholeDefaults = () => {
    const defaults = getDefaultWholeTestInterpretationTemplates({
      category,
      test: { code: testForm.code, nameEn: testForm.nameEn },
    });
    setTestForm((p) => ({ ...p, wholeTestInterpretationTemplates: defaults }));
  };

  return (
    <div
      style={{
        borderTop: '1px solid var(--glass-border)',
        paddingTop: '0.85rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.7rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <strong style={{ fontSize: '0.92rem' }}>Clinical Interpretation Template Configuration</strong>
        <GlassSelect
          value={testForm.interpretationMode || 'PER_PARAMETER'}
          onChange={(e) => setTestForm((p) => ({ ...p, interpretationMode: e.target.value }))}
          options={[
            { value: 'WHOLE_TEST', label: 'Whole-Test Interpretation (CBC, Bacteriology, UA, Microscopy, Parasitology)' },
            { value: 'PER_PARAMETER', label: 'Individual Parameter Interpretation (Chemistry, Hormones, Radiology, etc.)' },
          ]}
        />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.45rem',
          padding: '0.55rem 0.7rem',
          borderRadius: '10px',
          background: 'var(--status-warning-bg, rgba(245, 158, 11, 0.14))',
          border: '1px solid rgba(245, 158, 11, 0.4)',
          fontSize: '0.75rem',
          color: 'var(--text-primary)',
        }}
      >
        <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '0.1rem', color: 'var(--status-warning, #f59e0b)' }} />
        <span>{CLINICAL_INTERPRETATION_DISCLAIMER}</span>
      </div>

      {isWhole && (
        <div
          className="glass-surface"
          style={{
            padding: '0.75rem',
            borderRadius: '12px',
            border: '1px solid var(--glass-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
            <strong style={{ fontSize: '0.84rem' }}>
              Unified Whole-Test Clinical Interpretation Sample Templates
            </strong>
            <GlassButton type="button" size="sm" variant="secondary" leftIcon={<Sparkles size={13} />} onClick={handleLoadWholeDefaults}>
              Load Recommended Samples
            </GlassButton>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '0.55rem' }}>
            {[
              ['normal', 'Normal Findings Sample'],
              ['commonAbnormal', 'Common Abnormal Findings Sample'],
              ['clinicalSignificance', 'Clinical Significance'],
              ['limitations', 'Limitations & Clinical Correlation'],
            ].map(([k, lbl]) => (
              <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                <span>{lbl}</span>
                <textarea
                  rows={3}
                  className="glass-input"
                  style={{ resize: 'vertical', fontSize: '0.8rem', fontWeight: 400 }}
                  value={whole[k] || ''}
                  onChange={(e) =>
                    setTestForm((p) => ({
                      ...p,
                      wholeTestInterpretationTemplates: {
                        ...(p.wholeTestInterpretationTemplates || {}),
                        [k]: e.target.value,
                      },
                    }))
                  }
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Live Report Preview */}
      <div
        className="glass-surface"
        style={{
          padding: '0.8rem',
          borderRadius: '12px',
          border: '1px dashed var(--accent-primary)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.45rem',
        }}
        data-testid="catalog-report-preview"
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
          <Eye size={14} />
          <span>Final Report Format Preview ({isWhole ? 'Whole-Test Mode' : 'Per-Parameter Mode'})</span>
        </div>
        <div style={{ fontSize: '0.78rem', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--glass-border)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '0.3rem 0.4rem' }}>Parameter</th>
                <th style={{ padding: '0.3rem 0.4rem' }}>Unit</th>
                <th style={{ padding: '0.3rem 0.4rem' }}>Ref. Range</th>
              </tr>
            </thead>
            <tbody>
              {(testForm.parameterTemplates || []).map((prm, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--glass-border)' }}>
                  <td style={{ padding: '0.3rem 0.4rem', fontWeight: 700 }}>
                    {prm.labelEn || prm.key || `Parameter ${i + 1}`}
                    {!isWhole && prm.interpretationTemplates?.normal && (
                      <div style={{ fontWeight: 400, fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        <em>Sample Interpretation:</em> {prm.interpretationTemplates.normal}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '0.3rem 0.4rem' }}>{prm.unit || '—'}</td>
                  <td style={{ padding: '0.3rem 0.4rem' }}>
                    {prm.referenceRangeText ||
                      prm.qualitativeReference ||
                      (prm.minNormal !== '' && prm.maxNormal !== '' && prm.minNormal != null && prm.maxNormal != null
                        ? `${prm.minNormal} - ${prm.maxNormal}`
                        : '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {isWhole && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', paddingTop: '0.3rem', borderTop: '1px solid var(--glass-border)' }}>
            <strong>Clinical Interpretation (Unified):</strong>{' '}
            {whole.normal || 'Load recommended sample or enter custom template text.'}
          </div>
        )}
      </div>
    </div>
  );
}
