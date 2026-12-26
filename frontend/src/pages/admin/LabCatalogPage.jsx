import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Edit3,
  Trash2,
  Search,
  FlaskConical,
  Power,
  Tag,
  CheckCircle2,
  PackageCheck,
  Lock,
  X,
} from 'lucide-react';
import {
  GlassCard,
  GlassPanel,
  GlassTable,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
  GlassStatCard,
} from '../../components/glass';
import { labService } from '../../services/lab.service';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import { useIsMobile } from '../../hooks/useIsMobile';
import {
  ParameterReferenceRangeEditor,
  InterpretationConfigAndPreview,
} from '../../components/lab/TestConfigSections';
import {
  inferInterpretationMode,
  getDefaultWholeTestInterpretationTemplates,
  getDefaultParameterInterpretationTemplates,
  emptyParamInterpretationTemplate,
} from '../../utils/labInterpretationDefaults';

const SAMPLE_TYPES = [
  { value: 'BLOOD', label: 'BLOOD' },
  { value: 'URINE', label: 'URINE' },
  { value: 'STOOL', label: 'STOOL' },
  { value: 'SPUTUM', label: 'SPUTUM' },
  { value: 'SWAB', label: 'SWAB' },
  { value: 'IMAGING', label: 'IMAGING' },
  { value: 'OTHER', label: 'OTHER' },
];

const ACCENT_COLORS = [
  { value: 'teal', label: 'Teal' },
  { value: 'rose', label: 'Rose' },
  { value: 'amber', label: 'Amber' },
  { value: 'cyan', label: 'Cyan' },
  { value: 'emerald', label: 'Emerald' },
  { value: 'indigo', label: 'Indigo' },
  { value: 'blue', label: 'Blue' },
  { value: 'violet', label: 'Violet' },
  { value: 'sky', label: 'Sky' },
];

export default function LabCatalogPage({ roleMode = 'ADMIN' }) {
  const { t } = useTranslation();
  const isLabStaff = roleMode === 'LABORATORY';
  const isMobile = useIsMobile(768);

  const [catalog, setCatalog] = useState({ categories: [], tests: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoryId, setFilterCategoryId] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ACTIVE');
  const [filterPricing, setFilterPricing] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [componentInput, setComponentInput] = useState('');

  const [catOpen, setCatOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [catForm, setCatForm] = useState({
    code: '',
    nameEn: '',
    nameAm: '',
    departmentType: 'LABORATORY',
    sortOrder: 10,
    accentColor: 'teal',
    description: '',
    isActive: true,
  });

  const [testModalOpen, setTestModalOpen] = useState(false);
  const [editingTest, setEditingTest] = useState(null);
  const [testForm, setTestForm] = useState({
    code: '',
    categoryId: '',
    nameEn: '',
    nameAm: '',
    sampleType: 'BLOOD',
    price: '',
    turnaroundMinutes: 30,
    sortOrder: 10,
    description: '',
    isActive: true,
    isPackage: false,
    individuallySelectable: true,
    parentPackageId: '',
    includedComponents: [],
    interpretationMode: 'PER_PARAMETER',
    wholeTestInterpretationTemplates: getDefaultWholeTestInterpretationTemplates({}),
    parameterTemplates: [
      {
        key: 'result',
        labelEn: 'Result',
        unit: '',
        referenceRangeText: '',
        qualitativeReference: '',
        minNormal: '',
        maxNormal: '',
        criticalMin: '',
        criticalMax: '',
        sexRanges: [],
        interpretationTemplates: emptyParamInterpretationTemplate(),
        inputType: 'TEXT',
      },
    ],
  });

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const data = await labService.getCatalog({ includeInactive: true });
      setCatalog(data || { categories: [], tests: [] });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load diagnostic catalog.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const stats = useMemo(() => {
    const activeLabCats = (catalog.categories || []).filter(
      (c) => c.isActive && c.departmentType === 'LABORATORY'
    ).length;
    const activeRadCats = (catalog.categories || []).filter(
      (c) => c.isActive && c.departmentType === 'RADIOLOGY'
    ).length;
    const activeTests = (catalog.tests || []).filter((tst) => tst.isActive);
    const activeLabTests = activeTests.filter(
      (tst) => (tst.categoryId?.departmentType || 'LABORATORY') === 'LABORATORY'
    ).length;
    const packageCount = activeTests.filter((tst) => tst.isPackage).length;
    const lockedCount = activeTests.filter((tst) => tst.individuallySelectable === false).length;
    const pricedCount = activeTests.filter((tst) => tst.price !== null && tst.price !== undefined).length;
    const unpricedCount = activeTests.filter((tst) => tst.price === null || tst.price === undefined).length;
    return {
      activeLabCats,
      activeRadCats,
      activeLabTests,
      activeTestsTotal: activeTests.length,
      packageCount,
      lockedCount,
      pricedCount,
      unpricedCount,
    };
  }, [catalog]);

  const availablePackages = useMemo(
    () =>
      (catalog.tests || []).filter(
        (tst) => tst.isPackage && (!editingTest || tst._id !== editingTest._id)
      ),
    [catalog.tests, editingTest]
  );

  const categoryTestCounts = useMemo(() => {
    const counts = {};
    for (const tst of catalog.tests || []) {
      const cid = tst.categoryId?._id || tst.categoryId;
      if (!cid) continue;
      if (!counts[cid]) counts[cid] = { total: 0, active: 0 };
      counts[cid].total += 1;
      if (tst.isActive) counts[cid].active += 1;
    }
    return counts;
  }, [catalog.tests]);

  const filteredTests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (catalog.tests || []).filter((tst) => {
      const cid = tst.categoryId?._id || tst.categoryId || '';
      if (filterCategoryId !== 'ALL' && cid !== filterCategoryId) return false;
      if (filterStatus === 'ACTIVE' && !tst.isActive) return false;
      if (filterStatus === 'INACTIVE' && tst.isActive) return false;
      const hasPrice = tst.price !== null && tst.price !== undefined;
      if (filterPricing === 'PRICED' && !hasPrice) return false;
      if (filterPricing === 'UNPRICED' && hasPrice) return false;
      if (filterType === 'PACKAGE' && !tst.isPackage) return false;
      if (filterType === 'INDIVIDUAL' && (tst.isPackage || tst.individuallySelectable === false)) return false;
      if (filterType === 'COMPONENT' && tst.individuallySelectable !== false) return false;
      if (!q) return true;
      return (
        tst.code?.toLowerCase().includes(q) ||
        tst.nameEn?.toLowerCase().includes(q) ||
        tst.nameAm?.toLowerCase().includes(q) ||
        tst.categoryId?.nameEn?.toLowerCase().includes(q) ||
        (tst.includedComponents || []).some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [catalog.tests, searchQuery, filterCategoryId, filterStatus, filterPricing, filterType]);

  const openCreateCategory = () => {
    setEditingCategory(null);
    setCatForm({
      code: '',
      nameEn: '',
      nameAm: '',
      departmentType: 'LABORATORY',
      sortOrder: (catalog.categories?.length || 0) + 1,
      accentColor: 'teal',
      description: '',
      isActive: true,
    });
    setCatOpen(true);
  };

  const openEditCategory = (cat) => {
    setEditingCategory(cat);
    setCatForm({
      code: cat.code || '',
      nameEn: cat.nameEn || '',
      nameAm: cat.nameAm || '',
      departmentType: cat.departmentType || 'LABORATORY',
      sortOrder: cat.sortOrder ?? 100,
      accentColor: cat.accentColor || 'teal',
      description: cat.description || '',
      isActive: cat.isActive !== false,
    });
    setCatOpen(true);
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...catForm,
        sortOrder: Number(catForm.sortOrder || 100),
      };
      if (editingCategory) {
        await labService.updateCategory(editingCategory._id, payload);
        setFeedback({ type: 'success', message: `Category "${catForm.nameEn}" updated.` });
      } else {
        await labService.createCategory(payload);
        setFeedback({ type: 'success', message: `Category "${catForm.nameEn}" created.` });
      }
      setCatOpen(false);
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to save category.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (cat) => {
    setSaving(true);
    try {
      await labService.deleteCategory(cat._id);
      setFeedback({ type: 'success', message: `Category "${cat.nameEn}" deleted.` });
      if (filterCategoryId === cat._id) setFilterCategoryId('ALL');
      await loadCatalog();
    } catch (err) {
      setFeedback({
        type: 'warning',
        message: err.response?.data?.message || 'Cannot delete category while tests belong to it.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openCreateTest = () => {
    setEditingTest(null);
    setComponentInput('');
    const defaultCatId =
      filterCategoryId !== 'ALL'
        ? filterCategoryId
        : catalog.categories.find((c) => c.isActive)?._id || catalog.categories[0]?._id || '';
    const defaultCat = (catalog.categories || []).find((c) => c._id === defaultCatId) || null;
    const defaultMode = inferInterpretationMode({ category: defaultCat });
    setTestForm({
      code: '',
      categoryId: defaultCatId,
      nameEn: '',
      nameAm: '',
      sampleType: defaultCat?.departmentType === 'RADIOLOGY' ? 'IMAGING' : 'BLOOD',
      price: '',
      turnaroundMinutes: 30,
      sortOrder: 10,
      description: '',
      isActive: true,
      isPackage: false,
      individuallySelectable: true,
      parentPackageId: '',
      includedComponents: [],
      interpretationMode: defaultMode,
      wholeTestInterpretationTemplates: getDefaultWholeTestInterpretationTemplates({ category: defaultCat }),
      parameterTemplates: [
        {
          key: 'result',
          labelEn: 'Result',
          unit: '',
          referenceRangeText: '',
          qualitativeReference: '',
          minNormal: '',
          maxNormal: '',
          criticalMin: '',
          criticalMax: '',
          sexRanges: [],
          interpretationTemplates: getDefaultParameterInterpretationTemplates({ category: defaultCat }),
          inputType: 'TEXT',
        },
      ],
    });
    setTestModalOpen(true);
  };

  const openEditTest = (test) => {
    setEditingTest(test);
    setComponentInput('');
    const catObj =
      (catalog.categories || []).find((c) => c._id === (test.categoryId?._id || test.categoryId)) ||
      test.categoryId ||
      null;
    const mode = inferInterpretationMode({ category: catObj, test });
    const rawWhole = test.wholeTestInterpretationTemplates || {};
    const hasWhole =
      rawWhole.normal || rawWhole.commonAbnormal || rawWhole.clinicalSignificance || rawWhole.limitations;
    setTestForm({
      code: test.code,
      categoryId: test.categoryId?._id || test.categoryId || '',
      nameEn: test.nameEn,
      nameAm: test.nameAm || '',
      sampleType: test.sampleType || 'BLOOD',
      price: test.price === null || test.price === undefined ? '' : String(test.price),
      turnaroundMinutes: test.turnaroundMinutes || 30,
      sortOrder: test.sortOrder ?? 100,
      description: test.description || '',
      isActive: test.isActive !== false,
      isPackage: Boolean(test.isPackage),
      individuallySelectable: test.individuallySelectable !== false,
      parentPackageId: test.parentPackageId?._id || test.parentPackageId || '',
      includedComponents: Array.isArray(test.resolvedIncludedComponents) && test.resolvedIncludedComponents.length > 0
        ? test.resolvedIncludedComponents
        : test.includedComponents || [],
      interpretationMode: mode,
      wholeTestInterpretationTemplates: hasWhole
        ? rawWhole
        : getDefaultWholeTestInterpretationTemplates({ category: catObj, test }),
      parameterTemplates: test.parameterTemplates?.length
        ? test.parameterTemplates.map((p) => {
            const cur = p.interpretationTemplates || {};
            const hasCur = Object.values(cur).some((v) => String(v || '').trim().length > 0);
            return {
              ...p,
              qualitativeReference: p.qualitativeReference || '',
              criticalMin: p.criticalMin ?? '',
              criticalMax: p.criticalMax ?? '',
              sexRanges: Array.isArray(p.sexRanges) ? p.sexRanges : [],
              interpretationTemplates: hasCur
                ? cur
                : getDefaultParameterInterpretationTemplates({ param: p, category: catObj, test }),
            };
          })
        : [
            {
              key: 'result',
              labelEn: 'Result',
              unit: '',
              referenceRangeText: '',
              qualitativeReference: '',
              minNormal: '',
              maxNormal: '',
              criticalMin: '',
              criticalMax: '',
              sexRanges: [],
              interpretationTemplates: getDefaultParameterInterpretationTemplates({ category: catObj, test }),
              inputType: 'TEXT',
            },
          ],
    });
    setTestModalOpen(true);
  };

  const handleSaveTest = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const toNullNum = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
      const payload = {
        ...testForm,
        ...(isLabStaff
          ? {}
          : { price: testForm.price === '' || testForm.price === null ? null : Number(testForm.price) }),
        turnaroundMinutes: Number(testForm.turnaroundMinutes || 30),
        sortOrder: Number(testForm.sortOrder || 100),
        isPackage: Boolean(testForm.isPackage),
        individuallySelectable: Boolean(testForm.individuallySelectable),
        parentPackageId: testForm.isPackage ? null : testForm.parentPackageId || null,
        includedComponents: testForm.isPackage
          ? testForm.includedComponents.map((c) => c.trim()).filter(Boolean)
          : [],
        interpretationMode: testForm.interpretationMode,
        wholeTestInterpretationTemplates: testForm.wholeTestInterpretationTemplates,
        parameterTemplates: testForm.parameterTemplates.map((p) => ({
          ...p,
          minNormal: toNullNum(p.minNormal),
          maxNormal: toNullNum(p.maxNormal),
          criticalMin: toNullNum(p.criticalMin),
          criticalMax: toNullNum(p.criticalMax),
          qualitativeReference: p.qualitativeReference || '',
          sexRanges: (p.sexRanges || []).map((sr) => ({
            ...sr,
            sex: sr.sex || 'ANY',
            ageGroup: sr.ageGroup || 'ALL',
            isPregnant: Boolean(sr.isPregnant),
            minAge: toNullNum(sr.minAge),
            maxAge: toNullNum(sr.maxAge),
            minNormal: toNullNum(sr.minNormal),
            maxNormal: toNullNum(sr.maxNormal),
            criticalMin: toNullNum(sr.criticalMin),
            criticalMax: toNullNum(sr.criticalMax),
            qualitativeReference: sr.qualitativeReference || '',
            referenceRangeText: sr.referenceRangeText || '',
          })),
          interpretationTemplates: p.interpretationTemplates || {},
        })),
      };
      if (isLabStaff) {
        delete payload.price;
      }

      if (editingTest) {
        await labService.updateTestType(editingTest._id, payload);
        setFeedback({ type: 'success', message: `Test "${testForm.nameEn}" updated.` });
      } else {
        await labService.createTestType(payload);
        setFeedback({ type: 'success', message: `Test "${testForm.nameEn}" created.` });
      }
      setTestModalOpen(false);
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to save test type.' });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTestActive = async (tst) => {
    try {
      await labService.updateTestType(tst._id, { isActive: !tst.isActive });
      setFeedback({
        type: 'success',
        message: `${tst.nameEn} marked ${!tst.isActive ? 'active' : 'inactive'}.`,
      });
      await loadCatalog();
    } catch (err) {
      setFeedback({ type: 'danger', message: err.response?.data?.message || 'Failed to update status.' });
    }
  };

  const handleDeleteTest = async (tst) => {
    try {
      await labService.deleteTestType(tst._id);
      setFeedback({ type: 'success', message: `Test "${tst.nameEn}" deleted.` });
      await loadCatalog();
    } catch (err) {
      setFeedback({
        type: 'warning',
        message: err.response?.data?.message || 'Cannot delete test referenced by historical requests. Deactivate it instead.',
      });
    }
  };

  return (
    <PageContent>
      <PageHeader
        title={isLabStaff ? 'Test Types, Reference Ranges & Interpretation' : 'Laboratory & Radiology Catalog'}
        subtitle={
          isLabStaff
            ? 'Manage reference ranges (gender, age, pregnancy, qualitative) and editable clinical interpretation templates for Lab & Radiology tests'
            : 'Configure Betezata test categories, individual tests, pricing, reference ranges, and clinical interpretation templates'
        }
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {!isLabStaff && (
              <GlassButton size="sm" variant="secondary" leftIcon={<Plus size={14} />} onClick={openCreateCategory}>
                Add Category
              </GlassButton>
            )}
            <GlassButton size="sm" leftIcon={<Plus size={14} />} onClick={openCreateTest}>
              Add Test
            </GlassButton>
          </div>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onClose={() => setFeedback(null)} />
      )}

      {/* KPI Strip */}
      <div className="cc-kpi-row">
        <GlassStatCard
          title="Active Lab Categories"
          value={stats.activeLabCats}
          subtitle={`+ ${stats.activeRadCats} Radiology`}
          icon={Tag}
          color="teal"
          variant="kpi"
        />
        <GlassStatCard
          title="Active Lab Tests"
          value={stats.activeLabTests}
          subtitle={`${stats.activeTestsTotal} total active`}
          icon={FlaskConical}
          color="blue"
          variant="feature"
        />
        <GlassStatCard
          title="Complete Packages"
          value={stats.packageCount}
          subtitle={`${stats.lockedCount} included sub-tests`}
          icon={PackageCheck}
          color="emerald"
          variant="kpi"
        />
        <GlassStatCard
          title="Priced / Active"
          value={stats.pricedCount}
          subtitle={`${stats.unpricedCount} unconfigured`}
          icon={CheckCircle2}
          color="amber"
          variant="floating"
          isAlert={stats.unpricedCount > 0}
        />
      </div>

      {/* Categories Overview Panel */}
      <GlassPanel>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3 style={{ fontSize: '0.98rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Tag size={16} style={{ color: 'var(--accent-primary)' }} />
            Categories ({catalog.categories.length})
          </h3>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Click a category to filter tests or edit its details</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))', gap: '0.65rem' }}>
          {(catalog.categories || []).map((cat) => {
            const cnt = categoryTestCounts[cat._id] || { total: 0, active: 0 };
            const isSelected = filterCategoryId === cat._id;
            return (
              <GlassCard
                key={cat._id}
                style={{
                  padding: '0.7rem 0.85rem',
                  borderColor: isSelected ? 'var(--accent-primary)' : undefined,
                  background: isSelected ? 'rgba(20, 184, 166, 0.12)' : undefined,
                  opacity: cat.isActive ? 1 : 0.6,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '0.4rem' }}>
                  <button
                    type="button"
                    onClick={() => setFilterCategoryId(isSelected ? 'ALL' : cat._id)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      textAlign: 'left',
                      color: 'inherit',
                      cursor: 'pointer',
                      flex: 1,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{cat.nameEn}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      <code>{cat.code}</code> · {cnt.active} active / {cnt.total} total
                    </div>
                  </button>
                  {!isLabStaff && (
                    <div style={{ display: 'flex', gap: '0.2rem' }}>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        title="Edit Category"
                        onClick={() => openEditCategory(cat)}
                      >
                        <Edit3 size={13} />
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        title="Delete Empty Category"
                        onClick={() => handleDeleteCategory(cat)}
                      >
                        <Trash2 size={13} />
                      </GlassButton>
                    </div>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      </GlassPanel>

      {/* Filters & Tests Table */}
      <GlassPanel>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))',
            gap: '0.75rem',
            marginBottom: '1rem',
            alignItems: 'end',
          }}
        >
          <GlassInput
            label="Search Tests"
            placeholder="Name, Amharic, code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<Search size={14} />}
          />
          <GlassSelect
            label="Category"
            value={filterCategoryId}
            onChange={(e) => setFilterCategoryId(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Categories' },
              ...(catalog.categories || []).map((c) => ({
                value: c._id,
                label: `${c.nameEn}${c.isActive ? '' : ' (Inactive)'}`,
              })),
            ]}
          />
          <GlassSelect
            label="Status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            options={[
              { value: 'ACTIVE', label: 'Active Only' },
              { value: 'ALL', label: 'All (Active & Inactive)' },
              { value: 'INACTIVE', label: 'Inactive Only' },
            ]}
          />
          <GlassSelect
            label="Selection Mode"
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Types' },
              { value: 'PACKAGE', label: 'Complete Packages Only' },
              { value: 'INDIVIDUAL', label: 'Individually Selectable Only' },
              { value: 'COMPONENT', label: 'Package Components (Locked)' },
            ]}
          />
          <GlassSelect
            label="Pricing Filter"
            value={filterPricing}
            onChange={(e) => setFilterPricing(e.target.value)}
            options={[
              { value: 'ALL', label: 'All Tests' },
              { value: 'PRICED', label: 'Configured Price Only' },
              { value: 'UNPRICED', label: 'Price Not Configured' },
            ]}
          />
        </div>

        {/* Desktop Table (>768px) vs Dedicated Mobile Lab Pricing & Catalog Cards (<=768px) */}
        {!isMobile ? (
          <GlassTable
            loading={loading}
            emptyText="No laboratory or radiology tests match the selected filters."
            rowKey="_id"
            columns={[
            { key: 'code', header: 'Code', render: (r) => <code>{r.code}</code> },
            {
              key: 'nameEn',
              header: 'Test / Package Name',
              render: (r) => (
                <div>
                  <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.38rem', flexWrap: 'wrap' }}>
                    {r.isPackage ? (
                      <PackageCheck size={14} style={{ color: 'var(--accent-primary)' }} />
                    ) : r.individuallySelectable === false ? (
                      <Lock size={13} style={{ color: 'var(--status-warning)' }} />
                    ) : (
                      <FlaskConical size={13} style={{ color: 'var(--accent-primary)' }} />
                    )}
                    <span>{r.nameEn}</span>
                  </div>
                  {r.nameAm ? <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{r.nameAm}</div> : null}
                  {r.isPackage && (r.resolvedIncludedComponents?.length || r.includedComponents?.length) ? (
                    <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.18rem' }}>
                      Includes: {(r.resolvedIncludedComponents?.length ? r.resolvedIncludedComponents : r.includedComponents).join(', ')}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: 'selectionMode',
              header: 'Type',
              render: (r) => {
                if (r.isPackage) {
                  return (
                    <span
                      className="glass-sidebar__badge"
                      style={{
                        background: 'rgba(6, 182, 212, 0.18)',
                        color: 'var(--accent-primary)',
                        fontWeight: 800,
                      }}
                    >
                      PACKAGE
                    </span>
                  );
                }
                if (r.individuallySelectable === false) {
                  return (
                    <span
                      className="glass-sidebar__badge"
                      style={{
                        background: 'rgba(245, 158, 11, 0.16)',
                        color: 'var(--status-warning)',
                      }}
                    >
                      {r.parentPackageId?.nameEn ? `IN ${r.parentPackageId.code || 'PKG'}` : 'COMPONENT (LOCKED)'}
                    </span>
                  );
                }
                return (
                  <span
                    className="glass-sidebar__badge"
                    style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--status-success)' }}
                  >
                    INDIVIDUAL
                  </span>
                );
              },
            },
            {
              key: 'category',
              header: 'Category',
              render: (r) => <span className="glass-sidebar__badge">{r.categoryId?.nameEn || '-'}</span>,
            },
            { key: 'sampleType', header: 'Sample' },
            {
              key: 'price',
              header: 'Price (ETB)',
              render: (r) =>
                r.price !== null && r.price !== undefined ? (
                  <strong className="tabular-nums" style={{ color: 'var(--accent-primary)' }}>
                    {Number(r.price).toLocaleString()} ETB
                  </strong>
                ) : (
                  <span
                    className="glass-sidebar__badge"
                    style={{ background: 'rgba(245, 158, 11, 0.14)', color: 'var(--status-warning)' }}
                  >
                    Not Configured
                  </span>
                ),
            },
            {
              key: 'isActive',
              header: 'Status',
              render: (r) => (
                <span
                  className="glass-sidebar__badge"
                  style={
                    r.isActive
                      ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                      : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
                  }
                >
                  {r.isActive ? 'ACTIVE' : 'INACTIVE'}
                </span>
              ),
            },
            {
              key: 'params',
              header: 'Params',
              render: (r) => `${r.parameterTemplates?.length || 0}`,
            },
            {
              key: 'actions',
              header: t('common.actions'),
              render: (r) => (
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <GlassButton size="sm" variant="secondary" leftIcon={<Edit3 size={13} />} onClick={() => openEditTest(r)}>
                    Edit
                  </GlassButton>
                  <GlassButton
                    size="sm"
                    variant="ghost"
                    title={r.isActive ? 'Deactivate Test' : 'Activate Test'}
                    onClick={() => handleToggleTestActive(r)}
                  >
                    <Power size={13} />
                  </GlassButton>
                  {!isLabStaff && (
                    <GlassButton
                      size="sm"
                      variant="ghost"
                      title="Delete Unused Test"
                      onClick={() => handleDeleteTest(r)}
                    >
                      <Trash2 size={13} />
                    </GlassButton>
                  )}
                </div>
              ),
            },
          ]}
          rows={filteredTests}
        />
        ) : (
          <div className="lab-catalog-mobile-cards" data-testid="lab-catalog-mobile-cards">
            {loading ? (
              <ClinicLoadingAnimation variant="modal" label="Loading lab pricing & catalog" />
            ) : filteredTests.length === 0 ? (
              <p style={{ textAlign: 'center', padding: '1.35rem', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                No laboratory or radiology tests match the selected filters.
              </p>
            ) : (
              filteredTests.map((r) => {
                const components = r.resolvedIncludedComponents?.length
                  ? r.resolvedIncludedComponents
                  : r.includedComponents || [];
                return (
                  <GlassCard key={r._id} className="lab-catalog-mobile-card" data-testid={`lab-catalog-card-${r.code}`}>
                    <div className="lab-catalog-mobile-card__head">
                      <div className="lab-catalog-mobile-card__title-wrap">
                        <div style={{ fontWeight: 800, fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          {r.isPackage ? (
                            <PackageCheck size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                          ) : r.individuallySelectable === false ? (
                            <Lock size={13} style={{ color: 'var(--status-warning)', flexShrink: 0 }} />
                          ) : (
                            <FlaskConical size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                          )}
                          <span style={{ wordBreak: 'break-word' }}>{r.nameEn}</span>
                        </div>
                        {r.nameAm ? (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{r.nameAm}</div>
                        ) : null}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.18rem' }}>
                          <code>{r.code}</code>
                          {r.isPackage ? (
                            <span
                              className="glass-sidebar__badge"
                              style={{ background: 'rgba(6, 182, 212, 0.18)', color: 'var(--accent-primary)', fontWeight: 800 }}
                            >
                              PACKAGE
                            </span>
                          ) : r.individuallySelectable === false ? (
                            <span
                              className="glass-sidebar__badge"
                              style={{ background: 'rgba(245, 158, 11, 0.16)', color: 'var(--status-warning)' }}
                            >
                              {r.parentPackageId?.nameEn ? `IN ${r.parentPackageId.code || 'PKG'}` : 'COMPONENT'}
                            </span>
                          ) : (
                            <span
                              className="glass-sidebar__badge"
                              style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--status-success)' }}
                            >
                              INDIVIDUAL
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        className="glass-sidebar__badge"
                        style={
                          r.isActive
                            ? { background: 'var(--status-success-bg)', color: 'var(--status-success)', flexShrink: 0 }
                            : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)', flexShrink: 0 }
                        }
                      >
                        {r.isActive ? 'ACTIVE' : 'INACTIVE'}
                      </span>
                    </div>

                    {r.isPackage && components.length > 0 && (
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                        <strong>Includes:</strong> {components.join(', ')}
                      </div>
                    )}

                    <div className="lab-catalog-mobile-card__metrics">
                      <div className="lab-catalog-mobile-card__metric">
                        <span className="glass-table-card__label">Price (ETB)</span>
                        <div className="glass-table-card__value">
                          {r.price !== null && r.price !== undefined ? (
                            <strong className="tabular-nums" style={{ color: 'var(--accent-primary)', fontSize: '0.9rem' }}>
                              {Number(r.price).toLocaleString()} ETB
                            </strong>
                          ) : (
                            <span
                              className="glass-sidebar__badge"
                              style={{ background: 'rgba(245, 158, 11, 0.14)', color: 'var(--status-warning)' }}
                            >
                              Not Configured
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="lab-catalog-mobile-card__metric">
                        <span className="glass-table-card__label">Category</span>
                        <div className="glass-table-card__value">{r.categoryId?.nameEn || '—'}</div>
                      </div>

                      <div className="lab-catalog-mobile-card__metric">
                        <span className="glass-table-card__label">Sample</span>
                        <div className="glass-table-card__value">{r.sampleType || '—'}</div>
                      </div>

                      <div className="lab-catalog-mobile-card__metric">
                        <span className="glass-table-card__label">Parameters</span>
                        <div className="glass-table-card__value">{r.parameterTemplates?.length || 0} configured</div>
                      </div>
                    </div>

                    {/* Immediate Action Controls — Zero Horizontal Scrolling Required */}
                    <div className="lab-catalog-mobile-card__actions">
                      <GlassButton
                        size="sm"
                        variant="primary"
                        leftIcon={<Edit3 size={13} />}
                        onClick={() => openEditTest(r)}
                      >
                        {isLabStaff ? 'Edit Ranges' : 'Edit / Price'}
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        variant="secondary"
                        leftIcon={<Power size={13} />}
                        onClick={() => handleToggleTestActive(r)}
                      >
                        {r.isActive ? 'Deactivate' : 'Activate'}
                      </GlassButton>
                      {!isLabStaff && (
                        <GlassButton
                          size="sm"
                          variant="ghost"
                          leftIcon={<Trash2 size={13} />}
                          onClick={() => handleDeleteTest(r)}
                        >
                          Delete
                        </GlassButton>
                      )}
                    </div>
                  </GlassCard>
                );
              })
            )}
          </div>
        )}
      </GlassPanel>

      {/* Category Modal */}
      <GlassModal
        isOpen={catOpen}
        onClose={() => setCatOpen(false)}
        title={editingCategory ? `Edit Category · ${editingCategory.nameEn}` : 'Add Test Category'}
      >
        <form onSubmit={handleSaveCategory} className="bmc-form">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.75rem' }}>
            <GlassInput
              label="Code *"
              required
              value={catForm.code}
              onChange={(e) => setCatForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
            <GlassSelect
              label="Department"
              value={catForm.departmentType}
              onChange={(e) => setCatForm((p) => ({ ...p, departmentType: e.target.value }))}
              options={[
                { value: 'LABORATORY', label: 'LABORATORY' },
                { value: 'RADIOLOGY', label: 'RADIOLOGY' },
              ]}
            />
          </div>
          <GlassInput
            label="Category Name (English) *"
            required
            value={catForm.nameEn}
            onChange={(e) => setCatForm((p) => ({ ...p, nameEn: e.target.value }))}
          />
          <GlassInput
            label="Category Name (Amharic)"
            value={catForm.nameAm}
            onChange={(e) => setCatForm((p) => ({ ...p, nameAm: e.target.value }))}
          />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: '0.75rem' }}>
            <GlassInput
              label="Display Order"
              type="number"
              min="0"
              value={catForm.sortOrder}
              onChange={(e) => setCatForm((p) => ({ ...p, sortOrder: e.target.value }))}
            />
            <GlassSelect
              label="Accent Color"
              value={catForm.accentColor}
              onChange={(e) => setCatForm((p) => ({ ...p, accentColor: e.target.value }))}
              options={ACCENT_COLORS}
            />
          </div>
          <GlassInput
            label="Description"
            value={catForm.description}
            onChange={(e) => setCatForm((p) => ({ ...p, description: e.target.value }))}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.88rem' }}>
            <input
              type="checkbox"
              checked={catForm.isActive}
              onChange={(e) => setCatForm((p) => ({ ...p, isActive: e.target.checked }))}
            />
            <span>Category is active and visible to OPD &amp; Laboratory</span>
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setCatOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={saving}>
              {editingCategory ? 'Save Category' : 'Create Category'}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Add/Edit Test Modal */}
      <GlassModal
        isOpen={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        title={editingTest ? `Edit ${editingTest.nameEn}` : 'Add Laboratory / Radiology Test'}
        size="lg"
      >
        <form onSubmit={handleSaveTest} className="bmc-form">
          <div className="catalog-grid-2">
            <GlassInput
              label="Code *"
              required
              value={testForm.code}
              onChange={(e) => setTestForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
            <GlassSelect
              label="Category *"
              required
              value={testForm.categoryId}
              onChange={(e) => setTestForm((p) => ({ ...p, categoryId: e.target.value }))}
              options={(catalog.categories || []).map((c) => ({ value: c._id, label: c.nameEn }))}
            />
            <GlassInput
              label="Test / Package Name (English) *"
              required
              value={testForm.nameEn}
              onChange={(e) => setTestForm((p) => ({ ...p, nameEn: e.target.value }))}
            />
            <GlassInput
              label="Test / Package Name (Amharic)"
              value={testForm.nameAm}
              onChange={(e) => setTestForm((p) => ({ ...p, nameAm: e.target.value }))}
            />
            <GlassSelect
              label="Sample Type"
              value={testForm.sampleType}
              onChange={(e) => setTestForm((p) => ({ ...p, sampleType: e.target.value }))}
              options={SAMPLE_TYPES}
            />
            <GlassInput
              label={
                isLabStaff
                  ? 'Price (ETB — Managed by Admin)'
                  : testForm.isPackage
                  ? 'Package Price (ETB)'
                  : testForm.individuallySelectable === false
                  ? 'Price (ETB — 0 when included in package)'
                  : 'Price (ETB — leave blank if not configured)'
              }
              type="number"
              min="0"
              disabled={isLabStaff}
              readOnly={isLabStaff}
              placeholder={isLabStaff ? 'Admin configured' : 'Unconfigured (null)'}
              value={testForm.price}
              onChange={(e) => {
                if (isLabStaff) return;
                setTestForm((p) => ({ ...p, price: e.target.value }));
              }}
            />
          </div>

          {/* Package & OPD Selectability Rules */}
          <div
            style={{
              padding: '0.78rem',
              borderRadius: '12px',
              border: '1px solid var(--glass-border)',
              background: 'rgba(6, 182, 212, 0.06)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
            }}
          >
            <div className="catalog-grid-2">
              <GlassSelect
                label="Investigation Type & Pricing Behavior"
                value={
                  testForm.isPackage
                    ? 'PACKAGE'
                    : testForm.parentPackageId || !testForm.individuallySelectable
                    ? 'COMPONENT'
                    : 'INDIVIDUAL'
                }
                onChange={(e) => {
                  const mode = e.target.value;
                  if (mode === 'PACKAGE') {
                    setTestForm((p) => ({
                      ...p,
                      isPackage: true,
                      individuallySelectable: true,
                      parentPackageId: '',
                    }));
                  } else if (mode === 'COMPONENT') {
                    const sameCatPkg = availablePackages.find(
                      (pkg) => (pkg.categoryId?._id || pkg.categoryId) === testForm.categoryId
                    );
                    setTestForm((p) => ({
                      ...p,
                      isPackage: false,
                      individuallySelectable: false,
                      parentPackageId: p.parentPackageId || sameCatPkg?._id || '',
                      price: p.price === '' ? '0' : p.price,
                    }));
                  } else {
                    setTestForm((p) => ({
                      ...p,
                      isPackage: false,
                      individuallySelectable: true,
                      parentPackageId: '',
                    }));
                  }
                }}
                options={[
                  { value: 'INDIVIDUAL', label: 'Individually Selectable Test' },
                  { value: 'PACKAGE', label: 'Complete Package (Single Price)' },
                  { value: 'COMPONENT', label: 'Included Package Component (Locked)' },
                ]}
              />

              {!testForm.isPackage && (
                <GlassSelect
                  label="Parent Package (if component of a package)"
                  value={testForm.parentPackageId || ''}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setTestForm((p) => ({
                      ...p,
                      parentPackageId: pid,
                      individuallySelectable: pid ? false : p.individuallySelectable,
                    }));
                  }}
                  options={[
                    { value: '', label: 'None — Standalone Test' },
                    ...availablePackages.map((pkg) => ({
                      value: pkg._id,
                      label: `${pkg.nameEn} (${pkg.code})`,
                    })),
                  ]}
                />
              )}
            </div>

            <div className="bmc-form-meta-row">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                <input
                  type="checkbox"
                  checked={testForm.individuallySelectable}
                  onChange={(e) => setTestForm((p) => ({ ...p, individuallySelectable: e.target.checked }))}
                />
                <span>Allow OPD Doctor to select this item individually</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                <input
                  type="checkbox"
                  checked={testForm.isActive}
                  onChange={(e) => setTestForm((p) => ({ ...p, isActive: e.target.checked }))}
                />
                <span>Active in catalog</span>
              </label>
            </div>

            {testForm.isPackage && (
              <div style={{ borderTop: '1px dashed var(--glass-border)', paddingTop: '0.6rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.4rem' }}>
                  Included Package Components (Shown read-only under package on OPD screen)
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                  {(testForm.includedComponents || []).map((compName, idx) => (
                    <span
                      key={`${compName}-${idx}`}
                      className="glass-sidebar__badge"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <span>{compName}</span>
                      <button
                        type="button"
                        aria-label={`Remove component ${compName}`}
                        onClick={() =>
                          setTestForm((p) => ({
                            ...p,
                            includedComponents: p.includedComponents.filter((_, i) => i !== idx),
                          }))
                        }
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'inherit',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex',
                        }}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'end', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 220px' }}>
                    <GlassInput
                      placeholder="Add included component label (e.g. Hemoglobin)..."
                      value={componentInput}
                      onChange={(e) => setComponentInput(e.target.value)}
                    />
                  </div>
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    leftIcon={<Plus size={13} />}
                    onClick={() => {
                      const val = componentInput.trim();
                      if (!val) return;
                      setTestForm((p) => ({
                        ...p,
                        includedComponents: p.includedComponents.includes(val)
                          ? p.includedComponents
                          : [...p.includedComponents, val],
                      }));
                      setComponentInput('');
                    }}
                  >
                    Add Component
                  </GlassButton>
                </div>
              </div>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--glass-border)', paddingTop: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', flexWrap: 'wrap', gap: '0.45rem' }}>
              <strong style={{ fontSize: '0.92rem' }}>Reference Range Configuration (Per Parameter)</strong>
              <GlassButton
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Plus size={13} />}
                onClick={() => {
                  const catObj = (catalog.categories || []).find((c) => c._id === testForm.categoryId) || null;
                  setTestForm((p) => ({
                    ...p,
                    parameterTemplates: [
                      ...p.parameterTemplates,
                      {
                        key: `param_${p.parameterTemplates.length + 1}`,
                        labelEn: '',
                        unit: '',
                        referenceRangeText: '',
                        qualitativeReference: '',
                        minNormal: '',
                        maxNormal: '',
                        criticalMin: '',
                        criticalMax: '',
                        sexRanges: [],
                        interpretationTemplates: getDefaultParameterInterpretationTemplates({
                          category: catObj,
                          test: { code: p.code, nameEn: p.nameEn, sampleType: p.sampleType },
                        }),
                        inputType: 'NUMBER',
                      },
                    ],
                  }));
                }}
              >
                Add Parameter
              </GlassButton>
            </div>

            {testForm.parameterTemplates.map((prm, idx) => {
              const catObj = (catalog.categories || []).find((c) => c._id === testForm.categoryId) || null;
              return (
                <ParameterReferenceRangeEditor
                  key={idx}
                  prm={prm}
                  idx={idx}
                  interpretationMode={testForm.interpretationMode}
                  category={catObj}
                  testMeta={{ code: testForm.code, nameEn: testForm.nameEn, sampleType: testForm.sampleType }}
                  onChangeParam={(i, nextParam) =>
                    setTestForm((p) => ({
                      ...p,
                      parameterTemplates: p.parameterTemplates.map((x, j) => (j === i ? nextParam : x)),
                    }))
                  }
                  onRemoveParam={(i) =>
                    setTestForm((p) => ({
                      ...p,
                      parameterTemplates: p.parameterTemplates.filter((_, j) => j !== i),
                    }))
                  }
                />
              );
            })}
          </div>

          <InterpretationConfigAndPreview
            testForm={testForm}
            setTestForm={setTestForm}
            category={(catalog.categories || []).find((c) => c._id === testForm.categoryId) || null}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setTestModalOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={saving} leftIcon={<CheckCircle2 size={14} />}>
              {editingTest ? 'Save Test' : 'Create Test'}
            </GlassButton>
          </div>
        </form>
      </GlassModal>
    </PageContent>
  );
}
