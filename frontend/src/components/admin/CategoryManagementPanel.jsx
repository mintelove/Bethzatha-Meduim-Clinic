import { useMemo, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import GlassBottomSheet from '../glass/GlassBottomSheet';
import { storeService } from '../../services/store.service';
import {
  CATEGORY_COLOR_OPTIONS,
  CATEGORY_ICON_OPTIONS,
  CategoryIcon,
} from './PharmacyCategoryIcons';
import '../../styles/hana-category-management.css';

const DEFAULT_CAT_FORM = {
  code: '',
  nameEn: '',
  nameAm: '',
  description: '',
  icon: 'pill',
  color: '#168BFF',
  isActive: true,
};

export default function CategoryManagementPanel({
  categories = [],
  onRefresh,
  onViewCategoryDrugs,
  onFeedback,
}) {
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryStatusFilter, setCategoryStatusFilter] = useState('all'); // all | has_stock | low_stock | empty | archived
  const [categorySort, setCategorySort] = useState('name_asc'); // name_asc | name_desc | drugs_desc | stock_desc

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [catForm, setCatForm] = useState(DEFAULT_CAT_FORM);
  const [editingCat, setEditingCat] = useState(null);
  const [editCatForm, setEditCatForm] = useState(DEFAULT_CAT_FORM);
  const [deletingCat, setDeletingCat] = useState(null);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.isActive !== false),
    [categories]
  );

  const categoryKpis = useMemo(() => {
    const totalCategories = activeCategories.length;
    const totalRegisteredDrugs = activeCategories.reduce(
      (sum, c) => sum + Number(c.activeMedicineCount ?? 0),
      0
    );
    const withStock = activeCategories.filter((c) => Number(c.totalStock ?? 0) > 0).length;
    const withLowStock = activeCategories.filter((c) => Number(c.lowStockCount ?? 0) > 0).length;
    return { totalCategories, totalRegisteredDrugs, withStock, withLowStock };
  }, [activeCategories]);

  const filteredCategoriesList = useMemo(() => {
    const needle = categorySearch.trim().toLowerCase();
    let list = categories.filter((c) => {
      if (categoryStatusFilter === 'archived') return c.isActive === false;
      if (c.isActive === false) return false;
      if (categoryStatusFilter === 'has_stock') return Number(c.totalStock ?? 0) > 0;
      if (categoryStatusFilter === 'low_stock') return Number(c.lowStockCount ?? 0) > 0;
      if (categoryStatusFilter === 'empty') return Number(c.activeMedicineCount ?? 0) === 0;
      return true;
    });

    if (needle) {
      list = list.filter(
        (c) =>
          c.nameEn?.toLowerCase().includes(needle) ||
          c.nameAm?.toLowerCase().includes(needle) ||
          c.code?.toLowerCase().includes(needle) ||
          c.description?.toLowerCase().includes(needle)
      );
    }

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (categorySort === 'name_desc') return String(b.nameEn || '').localeCompare(String(a.nameEn || ''));
      if (categorySort === 'drugs_desc') return Number(b.activeMedicineCount ?? 0) - Number(a.activeMedicineCount ?? 0);
      if (categorySort === 'stock_desc') return Number(b.totalStock ?? 0) - Number(a.totalStock ?? 0);
      return String(a.nameEn || '').localeCompare(String(b.nameEn || ''));
    });
    return sorted;
  }, [categories, categorySearch, categoryStatusFilter, categorySort]);

  const handleAddCategory = async (e) => {
    e.preventDefault();
    if (!catForm.nameEn.trim()) return;
    setActionLoading(true);
    try {
      await storeService.createCategory({
        nameEn: catForm.nameEn.trim(),
        ...(catForm.code.trim() ? { code: catForm.code.trim().toUpperCase() } : {}),
        nameAm: catForm.nameAm.trim(),
        description: catForm.description.trim(),
        icon: catForm.icon || 'pill',
        color: catForm.color || '#168BFF',
      });
      onFeedback?.({ type: 'success', message: `Category "${catForm.nameEn.trim()}" created.` });
      setShowAddModal(false);
      setCatForm(DEFAULT_CAT_FORM);
      await onRefresh?.();
    } catch (err) {
      onFeedback?.({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to create category.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const openEditCategory = (cat) => {
    setEditingCat(cat);
    setEditCatForm({
      code: cat.code || '',
      nameEn: cat.nameEn || '',
      nameAm: cat.nameAm || '',
      description: cat.description || '',
      icon: cat.icon || 'pill',
      color: cat.color || '#168BFF',
      isActive: cat.isActive !== false,
    });
  };

  const handleSaveEditCategory = async (e) => {
    e.preventDefault();
    if (!editingCat || !editCatForm.nameEn.trim()) return;
    setActionLoading(true);
    try {
      await storeService.updateCategory(editingCat._id, {
        code: editCatForm.code.trim().toUpperCase() || editingCat.code,
        nameEn: editCatForm.nameEn.trim(),
        nameAm: editCatForm.nameAm.trim(),
        description: editCatForm.description.trim(),
        icon: editCatForm.icon || 'pill',
        color: editCatForm.color || '#168BFF',
        isActive: editCatForm.isActive,
      });
      onFeedback?.({ type: 'success', message: `Category "${editCatForm.nameEn.trim()}" updated.` });
      setEditingCat(null);
      await onRefresh?.();
    } catch (err) {
      onFeedback?.({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update category.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingCat) return;
    const assignedCount = Number(deletingCat.medicineCount ?? deletingCat.activeMedicineCount ?? 0);
    setActionLoading(true);
    try {
      if (assignedCount > 0) {
        if (!reassignTargetId) return;
        await storeService.reassignCategory(deletingCat._id, { targetCategoryId: reassignTargetId });
      }
      const res = await storeService.deleteCategory(deletingCat._id);
      onFeedback?.({
        type: 'success',
        message: res?.message || `Category "${deletingCat.nameEn}" deleted.`,
      });
      setDeletingCat(null);
      setReassignTargetId('');
      await onRefresh?.();
    } catch (err) {
      onFeedback?.({
        type: 'danger',
        message: err.response?.data?.message || 'Cannot delete category.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const deletingAssignedCount = Number(
    deletingCat?.medicineCount ?? deletingCat?.activeMedicineCount ?? 0
  );

  return (
    <div className="dsm-cat-section" data-testid="hana-category-management">
      {/* Category Dashboard KPIs (Hana Drug Shop Layout) */}
      <div className="dsm-kpi-grid--4">
        <div className="dsm-kpi-card dsm-kpi-card--blue">
          <span className="dsm-kpi-card__title">Total Categories</span>
          <span className="dsm-kpi-card__value">{categoryKpis.totalCategories}</span>
          <span className="dsm-kpi-card__sub">Configured therapeutic groups</span>
        </div>
        <div className="dsm-kpi-card dsm-kpi-card--emerald">
          <span className="dsm-kpi-card__title">Total Registered Drugs</span>
          <span className="dsm-kpi-card__value">{categoryKpis.totalRegisteredDrugs}</span>
          <span className="dsm-kpi-card__sub">Assigned across pharmacy categories</span>
        </div>
        <div className="dsm-kpi-card dsm-kpi-card--teal">
          <span className="dsm-kpi-card__title">Categories With Stock</span>
          <span className="dsm-kpi-card__value">{categoryKpis.withStock}</span>
          <span className="dsm-kpi-card__sub">Ready for dispensing in POS</span>
        </div>
        <div className="dsm-kpi-card dsm-kpi-card--amber">
          <span className="dsm-kpi-card__title">Low-Stock Categories</span>
          <span className="dsm-kpi-card__value">{categoryKpis.withLowStock}</span>
          <span className="dsm-kpi-card__sub">Contain items needing restock</span>
        </div>
      </div>

      {/* Category Search, Filter, Sort, Refresh & Add Bar */}
      <div className="dsm-filter-bar">
        <div className="dsm-search-wrap">
          <Search size={16} aria-hidden="true" />
          <input
            type="text"
            className="dsm-search-input"
            placeholder="Search pharmacy categories or descriptions..."
            value={categorySearch}
            onChange={(e) => setCategorySearch(e.target.value)}
            aria-label="Search pharmacy categories"
          />
          {categorySearch && (
            <button
              type="button"
              className="dsm-clear-btn"
              onClick={() => setCategorySearch('')}
              aria-label="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        <select
          className="dsm-filter-select"
          value={categoryStatusFilter}
          onChange={(e) => setCategoryStatusFilter(e.target.value)}
          aria-label="Filter categories"
        >
          <option value="all">All Categories</option>
          <option value="has_stock">With Available Stock</option>
          <option value="low_stock">Contains Low Stock</option>
          <option value="empty">Empty Categories</option>
          <option value="archived">Archived Categories</option>
        </select>

        <select
          className="dsm-filter-select"
          value={categorySort}
          onChange={(e) => setCategorySort(e.target.value)}
          aria-label="Sort categories"
        >
          <option value="name_asc">Sort: A–Z</option>
          <option value="name_desc">Sort: Z–A</option>
          <option value="drugs_desc">Sort: Most Drugs</option>
          <option value="stock_desc">Sort: Most Stock</option>
        </select>

        <button
          type="button"
          className="dsm-action-btn dsm-action-btn--secondary"
          onClick={() => onRefresh?.()}
        >
          <RefreshCw size={14} />
          <span>Refresh</span>
        </button>

        <button
          type="button"
          className="dsm-action-btn dsm-action-btn--primary"
          onClick={() => {
            setCatForm(DEFAULT_CAT_FORM);
            setShowAddModal(true);
          }}
        >
          <Plus size={15} />
          <span>Add Category</span>
        </button>
      </div>

      {/* Category Cards Grid */}
      <div className="dsm-cat-grid">
        {filteredCategoriesList.length === 0 ? (
          <div className="dsm-empty-panel">
            {categorySearch
              ? 'No pharmacy categories match your search.'
              : 'No categories match the current filter.'}
          </div>
        ) : (
          filteredCategoriesList.map((cat) => {
            const drugCount = Number(cat.activeMedicineCount ?? 0);
            const totalStock = Number(cat.totalStock ?? 0);
            const lowStockCount = Number(cat.lowStockCount ?? 0);
            const catColor = cat.color || '#168BFF';
            return (
              <div
                key={cat._id}
                className="dsm-cat-card"
                style={{ '--cat-accent': catColor }}
              >
                <div className="dsm-cat-card__top">
                  <div
                    className="dsm-cat-card__icon"
                    style={{
                      background: `${catColor}20`,
                      color: catColor,
                      borderColor: `${catColor}45`,
                    }}
                  >
                    <CategoryIcon name={cat.icon || 'pill'} size={22} />
                  </div>
                  <div className="dsm-cat-card__badges">
                    <span className="dsm-cat-pill">
                      {drugCount} {drugCount === 1 ? 'drug' : 'drugs'}
                    </span>
                    {lowStockCount > 0 && (
                      <span className="dsm-cat-pill dsm-cat-pill--warn">
                        {lowStockCount} low
                      </span>
                    )}
                    {cat.isActive === false && (
                      <span className="dsm-cat-pill dsm-cat-pill--inactive">
                        Archived
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="dsm-cat-card__title">{cat.nameEn}</h4>
                  <p className="dsm-cat-card__desc">
                    {cat.description || 'Clinical pharmaceutical category.'}
                  </p>
                </div>

                <div className="dsm-cat-card__meta">
                  <span>
                    Stock: <strong>{totalStock}</strong> units
                  </span>
                  <code style={{ fontSize: '0.72rem', opacity: 0.72 }}>{cat.code}</code>
                </div>

                <div className="dsm-cat-card__footer">
                  <button
                    type="button"
                    className="dsm-action-btn dsm-action-btn--secondary dsm-cat-view-btn"
                    onClick={() => onViewCategoryDrugs?.(cat.nameEn)}
                  >
                    View Drugs →
                  </button>

                  <div className="dsm-cat-actions">
                    <button
                      type="button"
                      className="category-action-btn category-action-btn--edit"
                      onClick={() => openEditCategory(cat)}
                      title={`Edit ${cat.nameEn}`}
                      aria-label={`Edit ${cat.nameEn}`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="category-action-btn category-action-btn--delete"
                      onClick={() => {
                        setDeletingCat(cat);
                        const firstOther = activeCategories.find((c) => c._id !== cat._id);
                        setReassignTargetId(firstOther?._id || '');
                      }}
                      title={`Delete ${cat.nameEn}`}
                      aria-label={`Delete ${cat.nameEn}`}
                    >
                      Del
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Category Modal */}
      <GlassBottomSheet
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Pharmacy Category"
        maxWidth="500px"
      >
        <form onSubmit={handleAddCategory} className="dsm-modal-form">
          <div>
            <label className="dsm-label">Category Name *</label>
            <input
              type="text"
              className="dsm-input"
              placeholder="e.g., Antibiotics"
              required
              value={catForm.nameEn}
              onChange={(e) => setCatForm((p) => ({ ...p, nameEn: e.target.value }))}
              autoFocus
            />
          </div>
          <div>
            <label className="dsm-label">Code (Optional — auto-generated if blank)</label>
            <input
              type="text"
              className="dsm-input"
              placeholder="e.g., ABX"
              value={catForm.code}
              onChange={(e) => setCatForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
          </div>
          <div>
            <label className="dsm-label">Description</label>
            <input
              type="text"
              className="dsm-input"
              placeholder="Short description of medicines in this category..."
              value={catForm.description}
              onChange={(e) => setCatForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>
          <div>
            <label className="dsm-label">Category Icon</label>
            <div className="dsm-icon-picker">
              {CATEGORY_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  className={`dsm-icon-pick-btn ${catForm.icon === opt.key ? 'is-selected' : ''}`}
                  onClick={() => setCatForm((p) => ({ ...p, icon: opt.key }))}
                >
                  <CategoryIcon name={opt.key} size={18} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="dsm-label">Category Accent Color</label>
            <div className="dsm-color-picker">
              {CATEGORY_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.hex}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  className={`dsm-color-swatch ${catForm.color === opt.hex ? 'is-selected' : ''}`}
                  style={{ background: opt.hex }}
                  onClick={() => setCatForm((p) => ({ ...p, color: opt.hex }))}
                />
              ))}
            </div>
          </div>
          <div className="dsm-modal-actions">
            <button
              type="button"
              className="dsm-action-btn dsm-action-btn--secondary"
              onClick={() => setShowAddModal(false)}
              disabled={actionLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="dsm-action-btn dsm-action-btn--primary"
              disabled={actionLoading}
            >
              {actionLoading ? 'Creating...' : 'Create Category'}
            </button>
          </div>
        </form>
      </GlassBottomSheet>

      {/* Edit Category Modal */}
      <GlassBottomSheet
        isOpen={Boolean(editingCat)}
        onClose={() => setEditingCat(null)}
        title={`Edit Category: ${editingCat?.nameEn || ''}`}
        maxWidth="500px"
      >
        <form onSubmit={handleSaveEditCategory} className="dsm-modal-form">
          <div>
            <label className="dsm-label">Category Name *</label>
            <input
              type="text"
              className="dsm-input"
              required
              value={editCatForm.nameEn}
              onChange={(e) => setEditCatForm((p) => ({ ...p, nameEn: e.target.value }))}
              autoFocus
            />
          </div>
          <div>
            <label className="dsm-label">Category Code *</label>
            <input
              type="text"
              className="dsm-input"
              required
              value={editCatForm.code}
              onChange={(e) => setEditCatForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
          </div>
          <div>
            <label className="dsm-label">Description</label>
            <input
              type="text"
              className="dsm-input"
              value={editCatForm.description}
              onChange={(e) => setEditCatForm((p) => ({ ...p, description: e.target.value }))}
            />
          </div>
          <div>
            <label className="dsm-label">Category Icon</label>
            <div className="dsm-icon-picker">
              {CATEGORY_ICON_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  className={`dsm-icon-pick-btn ${editCatForm.icon === opt.key ? 'is-selected' : ''}`}
                  onClick={() => setEditCatForm((p) => ({ ...p, icon: opt.key }))}
                >
                  <CategoryIcon name={opt.key} size={18} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="dsm-label">Category Accent Color</label>
            <div className="dsm-color-picker">
              {CATEGORY_COLOR_OPTIONS.map((opt) => (
                <button
                  key={opt.hex}
                  type="button"
                  title={opt.label}
                  aria-label={opt.label}
                  className={`dsm-color-swatch ${editCatForm.color === opt.hex ? 'is-selected' : ''}`}
                  style={{ background: opt.hex }}
                  onClick={() => setEditCatForm((p) => ({ ...p, color: opt.hex }))}
                />
              ))}
            </div>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 600, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={editCatForm.isActive}
              onChange={(e) => setEditCatForm((p) => ({ ...p, isActive: e.target.checked }))}
            />
            <span>Active category</span>
          </label>
          <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--text-muted)' }}>
            Renaming this category automatically updates all assigned drugs while preserving stock and transaction history.
          </p>
          <div className="dsm-modal-actions">
            <button
              type="button"
              className="dsm-action-btn dsm-action-btn--secondary"
              onClick={() => setEditingCat(null)}
              disabled={actionLoading}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="dsm-action-btn dsm-action-btn--primary"
              disabled={actionLoading}
            >
              {actionLoading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </GlassBottomSheet>

      {/* Safe Category Delete Modal */}
      <GlassBottomSheet
        isOpen={Boolean(deletingCat)}
        onClose={() => {
          setDeletingCat(null);
          setReassignTargetId('');
        }}
        title="Safe Category Deletion"
        maxWidth="480px"
      >
        <div className="dsm-modal-form">
          <p style={{ margin: 0, fontSize: '0.94rem' }}>
            You are about to remove category <strong>&ldquo;{deletingCat?.nameEn}&rdquo;</strong>.
          </p>

          {deletingAssignedCount > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="dsm-safety-alert">
                <strong>Safety Block:</strong>{' '}
                <strong>{deletingAssignedCount} drug(s)</strong> are currently assigned to this category (including any archived history). Deleting it directly is blocked so no inventory or historical records are lost. Choose a category below to safely reassign those drugs first:
              </div>
              <div>
                <label className="dsm-label">Reassign Assigned Drugs To *</label>
                <select
                  className="dsm-filter-select"
                  value={reassignTargetId}
                  onChange={(e) => setReassignTargetId(e.target.value)}
                >
                  <option value="">-- Select Target Category --</option>
                  {activeCategories
                    .filter((c) => c._id !== deletingCat?._id)
                    .map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.nameEn}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              This category currently has 0 assigned drugs and can be safely deleted.
            </p>
          )}

          <div className="dsm-modal-actions">
            <button
              type="button"
              className="dsm-action-btn dsm-action-btn--secondary"
              onClick={() => {
                setDeletingCat(null);
                setReassignTargetId('');
              }}
              disabled={actionLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              className="dsm-action-btn dsm-action-btn--danger"
              onClick={handleConfirmDelete}
              disabled={actionLoading || (deletingAssignedCount > 0 && !reassignTargetId)}
            >
              {actionLoading
                ? 'Processing...'
                : deletingAssignedCount > 0
                  ? 'Reassign & Delete Category'
                  : 'Delete Category'}
            </button>
          </div>
        </div>
      </GlassBottomSheet>
    </div>
  );
}
