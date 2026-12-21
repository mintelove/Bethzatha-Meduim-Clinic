import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Search,
  FlaskConical,
  Scan,
  CheckCircle2,
  X,
  AlertCircle,
  Send,
  ChevronDown,
  PackageCheck,
  Lock,
  Droplets,
  Microscope,
  Bug,
  Activity,
  TestTube2,
  ChevronsUpDown,
} from 'lucide-react';
import {
  GlassCard,
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
} from '../glass';

const ACCENT_MAP = {
  rose: '#f43f5e',
  amber: '#f59e0b',
  cyan: '#06b6d4',
  emerald: '#10b981',
  teal: '#14b8a6',
  indigo: '#6366f1',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  sky: '#0ea5e9',
};

const getCategoryIcon = (category) => {
  if (category?.departmentType === 'RADIOLOGY') return Scan;
  const code = String(category?.code || '').toUpperCase();
  if (code === 'CBC' || code === 'CBE' || code === 'HEM') return Droplets;
  if (code === 'STOOL_EXAM') return Bug;
  if (code === 'BACT' || code === 'MICROSCOPY') return Microscope;
  if (code === 'HORM') return Activity;
  if (code === 'SEROLOGY' || code === 'CHEM') return TestTube2;
  return FlaskConical;
};

const getResolvedComponents = (pkg, allTests) => {
  if (Array.isArray(pkg.resolvedIncludedComponents) && pkg.resolvedIncludedComponents.length > 0) {
    return pkg.resolvedIncludedComponents;
  }
  const seen = new Set();
  const list = [];
  const pushLabel = (val) => {
    const label = String(val || '').trim();
    if (!label) return;
    const key = label.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(label);
  };
  for (const label of pkg.includedComponents || []) {
    pushLabel(label);
  }
  for (const t of allTests) {
    const pid = t.parentPackageId?._id || t.parentPackageId;
    if (pid && String(pid) === String(pkg._id) && t.individuallySelectable === false) {
      pushLabel(t.nameEn);
    }
  }
  return list;
};

export default function LabTestSelector({
  catalog = { categories: [], tests: [] },
  selectedTestIds = [],
  onChangeSelectedIds,
  priority = 'ROUTINE',
  onPriorityChange,
  clinicalNotes = '',
  onClinicalNotesChange,
  onSubmit,
  submitting = false,
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [activeDepartment, setActiveDepartment] = useState('ALL');
  const [expandedCategoryIds, setExpandedCategoryIds] = useState(() => new Set());

  const categories = useMemo(
    () =>
      [...(catalog?.categories || [])].sort(
        (a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100) || a.nameEn.localeCompare(b.nameEn)
      ),
    [catalog]
  );

  const tests = useMemo(() => catalog?.tests || [], [catalog]);

  const componentsByPackageId = useMemo(() => {
    const map = new Map();
    for (const tst of tests) {
      if (tst.isPackage) {
        map.set(String(tst._id), getResolvedComponents(tst, tests));
      }
    }
    return map;
  }, [tests]);

  const selectableTests = useMemo(
    () => tests.filter((tst) => tst.individuallySelectable !== false),
    [tests]
  );

  const selectedTests = useMemo(() => {
    const idSet = new Set(selectedTestIds);
    return selectableTests.filter((tst) => idSet.has(tst._id));
  }, [selectableTests, selectedTestIds]);

  const selectedByCat = useMemo(() => {
    const map = {};
    for (const tst of selectedTests) {
      const cid = String(tst.categoryId?._id || tst.categoryId || '');
      if (!cid) continue;
      if (!map[cid]) map[cid] = { items: [], total: 0 };
      map[cid].items.push(tst);
      if (tst.price !== null && tst.price !== undefined) {
        map[cid].total += Number(tst.price);
      }
    }
    return map;
  }, [selectedTests]);

  const pricedTotal = useMemo(
    () =>
      selectedTests.reduce(
        (sum, tst) => (tst.price !== null && tst.price !== undefined ? sum + Number(tst.price) : sum),
        0
      ),
    [selectedTests]
  );

  const unpricedSelectedCount = useMemo(
    () => selectedTests.filter((tst) => tst.price === null || tst.price === undefined).length,
    [selectedTests]
  );

  const departmentFilteredCategories = useMemo(
    () =>
      categories.filter(
        (cat) => activeDepartment === 'ALL' || cat.departmentType === activeDepartment
      ),
    [categories, activeDepartment]
  );

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return departmentFilteredCategories
      .map((cat) => {
        const catSelectable = selectableTests.filter((tst) => {
          const cid = tst.categoryId?._id || tst.categoryId;
          if (cid !== cat._id) return false;
          if (!q) return true;
          const pkgComponents = tst.isPackage
            ? componentsByPackageId.get(String(tst._id)) || []
            : [];
          return (
            tst.nameEn?.toLowerCase().includes(q) ||
            tst.nameAm?.toLowerCase().includes(q) ||
            tst.code?.toLowerCase().includes(q) ||
            cat.nameEn?.toLowerCase().includes(q) ||
            pkgComponents.some((comp) => comp.toLowerCase().includes(q))
          );
        });

        const packages = catSelectable.filter((tst) => tst.isPackage);
        const individuals = catSelectable.filter((tst) => !tst.isPackage);

        return {
          category: cat,
          packages,
          individuals,
          totalSelectable: packages.length + individuals.length,
        };
      })
      .filter((group) => group.totalSelectable > 0);
  }, [departmentFilteredCategories, selectableTests, search, componentsByPackageId]);

  const isSearching = search.trim().length > 0;

  const allFilteredExpanded =
    filteredGroups.length > 0 &&
    filteredGroups.every((g) => expandedCategoryIds.has(g.category._id));

  const toggleCategoryExpanded = (catId) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allFilteredExpanded) {
      setExpandedCategoryIds(new Set());
    } else {
      setExpandedCategoryIds(new Set(filteredGroups.map((g) => g.category._id)));
    }
  };

  const toggleTest = (testId) => {
    if (selectedTestIds.includes(testId)) {
      onChangeSelectedIds(selectedTestIds.filter((id) => id !== testId));
    } else {
      onChangeSelectedIds([...new Set([...selectedTestIds, testId])]);
    }
  };

  return (
    <GlassPanel>
      <form onSubmit={onSubmit} className="inv-selector-shell">
        <div className="inv-workspace-layout">
          {/* Left Column (~68% desktop): Search, Filters, Category Cards & Expanded Panels */}
          <div className="inv-catalog-col" data-testid="inv-catalog-column">
            {/* Header & Search Controls */}
            <div className="inv-catalog-header">
              <div style={{ minWidth: 0 }}>
                <h3
                  style={{
                    fontSize: '1.08rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <FlaskConical size={18} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                  {t('opd.lab.selectTests')}
                </h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                  Browse all investigation categories below and click any card to expand its packages &amp; tests underneath.
                </p>
              </div>
              <div className="inv-catalog-controls">
                <div className="inv-search-wrap">
                  <GlassInput
                    aria-label="Search laboratory and radiology tests"
                    placeholder="Search test, package, or component..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    leftIcon={<Search size={15} />}
                  />
                </div>
                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<ChevronsUpDown size={14} />}
                  onClick={toggleExpandAll}
                >
                  {allFilteredExpanded ? 'Collapse All' : 'Expand All'}
                </GlassButton>
              </div>
            </div>

            {/* Department Quick Switch */}
            <div
              role="tablist"
              aria-label="Department Filter"
              style={{ display: 'flex', gap: '0.42rem', flexWrap: 'wrap', alignItems: 'center' }}
            >
              {[
                { key: 'ALL', label: `All Categories (${categories.length})` },
                { key: 'LABORATORY', label: 'Laboratory' },
                { key: 'RADIOLOGY', label: 'Radiology' },
              ].map((dept) => (
                <GlassButton
                  key={dept.key}
                  type="button"
                  size="sm"
                  variant={activeDepartment === dept.key ? 'primary' : 'ghost'}
                  onClick={() => setActiveDepartment(dept.key)}
                >
                  {dept.label}
                </GlassButton>
              ))}
            </div>

            {/* Compact Mobile Summary Bar (visible when stacked <= 767px) */}
            <div className="inv-mobile-totals-bar">
              <span style={{ fontSize: '0.84rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <CheckCircle2 size={15} style={{ color: 'var(--accent-primary)' }} />
                <span>{selectedTests.length} selected</span>
              </span>
              <span className="tabular-nums" style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
                Total: {pricedTotal.toLocaleString()} ETB
              </span>
            </div>

            {/* Responsive Category Card Grid with Inline Expanded Panels */}
            {filteredGroups.length === 0 ? (
              <GlassCard>
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1rem 0' }}>
                  No active tests matched &ldquo;{search}&rdquo;. Try another search term or department filter.
                </p>
              </GlassCard>
            ) : (
              <div className="inv-cards-grid" data-testid="inv-category-cards-grid">
                {filteredGroups.map(({ category, packages, individuals, totalSelectable }) => {
                  const accent = ACCENT_MAP[category.accentColor] || '#14b8a6';
                  const CategoryIcon = getCategoryIcon(category);
                  const isExpanded = isSearching || expandedCategoryIds.has(category._id);
                  const catSel = selectedByCat[category._id] || { items: [], total: 0 };
                  const hasSelection = catSel.items.length > 0;

                  return (
                    <Fragment key={category._id}>
                      <button
                        type="button"
                        data-testid={`inv-category-card-${category.code}`}
                        aria-expanded={isExpanded}
                        className={`inv-hcard ${isExpanded ? 'inv-hcard--open' : ''} ${
                          hasSelection ? 'inv-hcard--selected' : ''
                        }`}
                        style={{ '--cat-accent': accent }}
                        onClick={() => toggleCategoryExpanded(category._id)}
                      >
                        <div className="inv-hcard__top">
                          <span
                            className="inv-accordion__icon"
                            style={{
                              background: `color-mix(in srgb, ${accent} 22%, transparent)`,
                              color: accent,
                              borderColor: `color-mix(in srgb, ${accent} 42%, transparent)`,
                            }}
                          >
                            <CategoryIcon size={17} />
                          </span>

                          <div className="inv-hcard__top-meta">
                            {hasSelection && (
                              <span
                                className="glass-sidebar__badge tabular-nums"
                                style={{
                                  fontSize: '0.68rem',
                                  background: 'rgba(16, 185, 129, 0.22)',
                                  color: 'var(--status-success)',
                                  fontWeight: 800,
                                }}
                              >
                                {catSel.items.length} selected
                              </span>
                            )}
                            <ChevronDown
                              size={16}
                              style={{
                                transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 0.25s ease',
                                color: isExpanded ? accent : 'var(--text-muted)',
                                flexShrink: 0,
                              }}
                            />
                          </div>
                        </div>

                        <div className="inv-hcard__body">
                          <div className="inv-hcard__title">{category.nameEn}</div>
                          <div className="inv-hcard__subtitle">
                            {packages.length > 0 && individuals.length === 0
                              ? '1 complete package'
                              : packages.length > 0
                              ? `${packages.length} package · ${individuals.length} individual`
                              : `${totalSelectable} available test${totalSelectable === 1 ? '' : 's'}`}
                          </div>
                        </div>

                        <div className="inv-hcard__footer">
                          <span className="glass-sidebar__badge inv-hcard__dept">
                            {category.departmentType}
                          </span>
                          <span
                            className="tabular-nums inv-hcard__status"
                            style={{
                              color: hasSelection ? 'var(--accent-primary)' : 'var(--text-muted)',
                            }}
                          >
                            {hasSelection ? `${catSel.total.toLocaleString()} ETB` : isExpanded ? 'Expanded' : 'Tap to open'}
                          </span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div
                          data-testid={`inv-category-${category.code}`}
                          className={`inv-accordion inv-accordion--open inv-grid-expanded-panel ${
                            hasSelection ? 'inv-accordion--has-selection' : ''
                          }`}
                          style={{ borderLeft: `4px solid ${accent}`, '--cat-accent': accent }}
                        >
                          <button
                            type="button"
                            aria-expanded="true"
                            className="inv-accordion__header"
                            onClick={() => toggleCategoryExpanded(category._id)}
                          >
                            <div className="inv-accordion__title-group">
                              <span
                                className="inv-accordion__icon"
                                style={{
                                  background: `color-mix(in srgb, ${accent} 18%, transparent)`,
                                  color: accent,
                                  borderColor: `color-mix(in srgb, ${accent} 38%, transparent)`,
                                }}
                              >
                                <CategoryIcon size={17} />
                              </span>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontWeight: 800, fontSize: '0.96rem', color: 'var(--text-primary)' }}>
                                    {category.nameEn}
                                  </span>
                                  <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem' }}>
                                    {category.departmentType}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="inv-accordion__meta">
                              {hasSelection && (
                                <span
                                  className="glass-sidebar__badge tabular-nums"
                                  style={{
                                    background: 'rgba(16, 185, 129, 0.18)',
                                    color: 'var(--status-success)',
                                    fontWeight: 800,
                                    fontSize: '0.76rem',
                                  }}
                                >
                                  {catSel.items.length} selected · {catSel.total.toLocaleString()} ETB
                                </span>
                              )}
                              <ChevronDown size={18} className="inv-accordion__chevron" />
                            </div>
                          </button>

                          <div className="inv-accordion__body">
                            <div className="inv-accordion__inner">
                              <div className="inv-accordion__content">
                                {packages.map((pkg) => {
                                  const isChecked = selectedTestIds.includes(pkg._id);
                                  const hasPrice = pkg.price !== null && pkg.price !== undefined;
                                  const compList = componentsByPackageId.get(String(pkg._id)) || [];
                                  return (
                                    <div
                                      key={pkg._id}
                                      onClick={() => toggleTest(pkg._id)}
                                      className={`inv-package-card ${
                                        isChecked ? 'inv-package-card--selected' : ''
                                      }`}
                                    >
                                      <div
                                        style={{
                                          display: 'flex',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                          gap: '0.6rem',
                                          flexWrap: 'wrap',
                                        }}
                                      >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => toggleTest(pkg._id)}
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={`Select ${pkg.nameEn}`}
                                          />
                                          <PackageCheck
                                            size={17}
                                            style={{
                                              color: isChecked ? 'var(--accent-primary)' : accent,
                                              flexShrink: 0,
                                            }}
                                          />
                                          <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                              <strong style={{ fontSize: '0.94rem' }}>{pkg.nameEn}</strong>
                                              <span
                                                className="glass-sidebar__badge"
                                                style={{
                                                  fontSize: '0.68rem',
                                                  background: 'rgba(6, 182, 212, 0.18)',
                                                  color: 'var(--accent-primary)',
                                                  fontWeight: 800,
                                                }}
                                              >
                                                COMPLETE PACKAGE
                                              </span>
                                            </div>
                                            {pkg.nameAm ? (
                                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                                {pkg.nameAm}
                                              </div>
                                            ) : null}
                                          </div>
                                        </div>

                                        <span
                                          className="tabular-nums"
                                          style={{
                                            fontSize: '0.88rem',
                                            fontWeight: 800,
                                            color: hasPrice ? 'var(--accent-primary)' : 'var(--text-muted)',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          {hasPrice ? `${Number(pkg.price).toLocaleString()} ETB` : 'Price Not Configured'}
                                        </span>
                                      </div>

                                      {compList.length > 0 && (
                                        <div
                                          className="inv-package-components"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <span
                                            style={{
                                              fontSize: '0.73rem',
                                              color: 'var(--text-muted)',
                                              fontWeight: 700,
                                              display: 'inline-flex',
                                              alignItems: 'center',
                                              gap: '0.25rem',
                                              marginRight: '0.2rem',
                                            }}
                                          >
                                            <Lock size={11} />
                                            Includes ({compList.length}, single package fee):
                                          </span>
                                          {compList.map((compName) => (
                                            <span key={compName} className="inv-component-chip">
                                              {compName}
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}

                                {individuals.length > 0 && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                                    {packages.length > 0 && (
                                      <div
                                        style={{
                                          fontSize: '0.75rem',
                                          fontWeight: 700,
                                          color: 'var(--text-muted)',
                                          textTransform: 'uppercase',
                                          letterSpacing: '0.04em',
                                        }}
                                      >
                                        Additional Individually Selectable Tests (Separate Price)
                                      </div>
                                    )}
                                    <div className="inv-individual-grid">
                                      {individuals.map((tst) => {
                                        const isChecked = selectedTestIds.includes(tst._id);
                                        const hasPrice = tst.price !== null && tst.price !== undefined;
                                        return (
                                          <label
                                            key={tst._id}
                                            className={`inv-test-item ${
                                              isChecked ? 'inv-test-item--selected' : ''
                                            }`}
                                          >
                                            <span
                                              style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '0.48rem',
                                                minWidth: 0,
                                              }}
                                            >
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => toggleTest(tst._id)}
                                              />
                                              <span
                                                style={{
                                                  fontSize: '0.86rem',
                                                  fontWeight: isChecked ? 700 : 500,
                                                  overflow: 'hidden',
                                                  textOverflow: 'ellipsis',
                                                }}
                                              >
                                                {tst.nameEn}
                                              </span>
                                            </span>
                                            <span
                                              className="tabular-nums"
                                              style={{
                                                fontSize: '0.78rem',
                                                whiteSpace: 'nowrap',
                                                color: hasPrice ? 'var(--accent-primary)' : 'var(--text-muted)',
                                                fontWeight: hasPrice ? 700 : 500,
                                              }}
                                            >
                                              {hasPrice
                                                ? `${Number(tst.price).toLocaleString()} ETB`
                                                : 'Price Not Configured'}
                                            </span>
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column (~32% desktop): Sticky Summary & Submit Panel */}
          <GlassCard className="inv-summary-sticky" data-testid="inv-summary-column">
            <div className="inv-summary-header">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.5rem',
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: '0.92rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <CheckCircle2 size={17} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
                  Selected Investigations ({selectedTests.length})
                </span>

                {selectedTests.length > 0 && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => onChangeSelectedIds([])}
                  >
                    Clear All
                  </GlassButton>
                )}
              </div>

              <div
                style={{
                  padding: '0.62rem 0.78rem',
                  borderRadius: '10px',
                  background: 'rgba(20, 184, 166, 0.12)',
                  border: '1px solid rgba(20, 184, 166, 0.3)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span
                  className="tabular-nums"
                  data-testid="inv-estimated-total"
                  style={{ fontSize: '0.96rem', fontWeight: 800, color: 'var(--accent-primary)' }}
                >
                  Estimated Total: {pricedTotal.toLocaleString()} ETB
                </span>
              </div>
            </div>

            <div className="inv-summary-list">
              {selectedTests.length === 0 ? (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  No investigations selected yet. Tap a category card on the left to select a complete package or individual test.
                </p>
              ) : (
                selectedTests.map((tst) => (
                  <div
                    key={tst._id}
                    className="glass-sidebar__badge"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.45rem',
                      padding: '0.42rem 0.62rem',
                      borderRadius: '10px',
                      background: tst.isPackage
                        ? 'rgba(6, 182, 212, 0.18)'
                        : 'rgba(15, 23, 42, 0.32)',
                      borderColor: tst.isPackage ? 'rgba(6, 182, 212, 0.48)' : undefined,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
                      {tst.isPackage && (
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--accent-primary)' }}>
                          PKG
                        </span>
                      )}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {tst.nameEn}
                      </span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                      <span className="tabular-nums" style={{ color: 'var(--accent-primary)', fontSize: '0.78rem', fontWeight: 700 }}>
                        {tst.price !== null && tst.price !== undefined
                          ? `${Number(tst.price).toLocaleString()} ETB`
                          : 'Unpriced'}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${tst.nameEn}`}
                        onClick={() => toggleTest(tst._id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'inherit',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          padding: 0,
                        }}
                      >
                        <X size={13} />
                      </button>
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="inv-summary-footer">
              {unpricedSelectedCount > 0 && (
                <div
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--status-warning)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                  }}
                >
                  <AlertCircle size={14} style={{ flexShrink: 0 }} />
                  <span>
                    {unpricedSelectedCount} selected test(s) do not have an Admin price configured yet and will not add extra ETB to the estimate.
                  </span>
                </div>
              )}

              <GlassSelect
                label={t('patients.priority')}
                value={priority}
                onChange={(e) => onPriorityChange(e.target.value)}
                options={[
                  { value: 'ROUTINE', label: 'ROUTINE' },
                  { value: 'URGENT', label: 'URGENT' },
                  { value: 'STAT', label: 'STAT' },
                ]}
              />
              <GlassInput
                label={t('opd.lab.clinicalNotes')}
                value={clinicalNotes}
                onChange={(e) => onClinicalNotesChange(e.target.value)}
                placeholder="Optional clinical indication..."
              />

              <GlassButton
                type="submit"
                loading={submitting}
                disabled={selectedTestIds.length === 0}
                leftIcon={<Send size={15} />}
                style={{ width: '100%' }}
              >
                {t('opd.lab.submitRequest')} ({selectedTestIds.length})
              </GlassButton>
            </div>
          </GlassCard>
        </div>
      </form>
    </GlassPanel>
  );
}
