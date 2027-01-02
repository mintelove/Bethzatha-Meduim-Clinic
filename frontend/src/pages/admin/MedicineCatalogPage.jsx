import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ClinicLoadingAnimation } from '../../components/common/ClinicLoadingAnimation';
import {
  Plus,
  Search,
  Pencil,
  PackagePlus,
  Trash2,
  Layers,
  FolderCog,
  ShieldCheck,
  TrendingUp,
  ArrowRightLeft,
  SlidersHorizontal,
  Eye,
  Power,
  History,
  CheckCircle2,
} from 'lucide-react';
import {
  GlassCard,
  GlassPanel,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassBottomSheet,
  GlassNotification,
} from '../../components/glass';
import { storeService } from '../../services/store.service';
import { useSocket } from '../../context/SocketContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';
import EditBatchModal from '../../components/admin/EditBatchModal';
import CategoryManagementPanel from '../../components/admin/CategoryManagementPanel';
import '../../styles/hana-category-management.css';

const DOSAGE_FORMS = ['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'CREAM', 'DROPS', 'INHALER', 'OTHER'];
const UNITS = ['TAB', 'CAP', 'BOTTLE', 'VIAL', 'TUBE', 'BOX', 'PACK', 'UNIT'];

const STOCK_STATUS_STYLE = {
  IN_STOCK: { background: 'var(--status-success-bg)', color: 'var(--status-success)' },
  LOW_STOCK: { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
  CRITICAL_STOCK: { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  OUT_OF_STOCK: { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' },
  UNVERIFIED_SAMPLE: { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' },
};

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < breakpoint : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const check = () => setIsMobile(window.innerWidth < breakpoint);
    check();
    window.addEventListener('resize', check);
    let mql;
    if (typeof window.matchMedia === 'function') {
      mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
      mql.addEventListener?.('change', check);
    }
    return () => {
      window.removeEventListener('resize', check);
      mql?.removeEventListener?.('change', check);
    };
  }, [breakpoint]);

  return isMobile;
}

function getMedDisplayName(med) {
  return med?.medicineName || med?.genericName || 'Medicine';
}

function formatBatchDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

function getExpiryLabel(med) {
  if (med?.earliestExpiry) {
    return formatBatchDate(med.earliestExpiry);
  }
  if (med?.unverifiedBatch?.expiryDate || med?.displayExpiryDate) {
    return `${formatBatchDate(med.unverifiedBatch?.expiryDate || med.displayExpiryDate)} (Unverified)`;
  }
  if (med?.unverifiedQuantity > 0) {
    return 'Verification required';
  }
  if (med?.expiredQuantity > 0) {
    return `${med.expiredQuantity} expired`;
  }
  return 'No stock batch';
}

export default function MedicineCatalogPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const socketCtx = useSocket();
  const [searchParams] = useSearchParams();
  const isMobile = useIsMobile(768);

  const [medicines, setMedicines] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [expiryAlertDays, setExpiryAlertDays] = useState(60);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [q, setQ] = useState(() => searchParams.get('q') || '');
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get('category') || 'ALL');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || 'ACTIVE');
  const [availabilityFilter, setAvailabilityFilter] = useState(() => searchParams.get('availability') || 'ALL');
  const [activeViewTab, setActiveViewTab] = useState(() =>
    searchParams.get('tab') === 'categories' ? 'categories' : 'inventory'
  );
  const deepLinkedMedicineId = searchParams.get('medicineId') || '';
  const [handledDeepMedId, setHandledDeepMedId] = useState('');

  useEffect(() => {
    const nextAvail = searchParams.get('availability');
    const nextStatus = searchParams.get('status');
    const nextCat = searchParams.get('category');
    const nextQ = searchParams.get('q');
    if (nextAvail) setAvailabilityFilter(nextAvail);
    if (nextStatus) setStatusFilter(nextStatus);
    if (nextCat) setCategoryFilter(nextCat);
    if (nextQ !== null) setQ(nextQ);
  }, [searchParams]);

  // Action & detail sheets
  const [manageMed, setManageMed] = useState(null);
  const [detailsMed, setDetailsMed] = useState(null);

  // Add / Edit Medicine sheet
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMed, setEditingMed] = useState(null);
  const [catPickerSearch, setCatPickerSearch] = useState('');
  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatForm, setQuickCatForm] = useState({ code: '', nameEn: '' });

  // Category manager sheet
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [catSearch, setCatSearch] = useState('');
  const [reassignSource, setReassignSource] = useState(null);
  const [reassignTargetId, setReassignTargetId] = useState('');

  // Confirmation modal
  const [confirmAction, setConfirmAction] = useState(null);

  // Batch & stock history sheets
  const [batchModalMed, setBatchModalMed] = useState(null);
  const [viewBatchesMed, setViewBatchesMed] = useState(null);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesSubTab, setBatchesSubTab] = useState('BATCHES');
  const [medBatches, setMedBatches] = useState([]);
  const [medLedger, setMedLedger] = useState([]);
  const [editBatchTarget, setEditBatchTarget] = useState(null);
  const [verifyBatchTarget, setVerifyBatchTarget] = useState(null);
  const [verifyForm, setVerifyForm] = useState({
    batchNumber: '',
    expiryDate: '',
    manufactureDate: '',
    purchaseCost: '200',
    sellingPrice: '300',
  });

  const [medForm, setMedForm] = useState({
    sku: '',
    medicineName: '',
    genericName: '',
    genericNameAm: '',
    brandName: '',
    manufacturer: '',
    strength: '',
    dosageForm: 'TABLET',
    category: 'Antibiotics',
    unit: 'TAB',
    sellingPrice: '300',
    purchasePrice: '',
    reorderLevel: '20',
    description: '',
    isActive: true,
    initialQty: '',
    initialBatchNumber: '',
    initialExpiryDate: '',
    initialSupplierId: '',
  });

  const [catForm, setCatForm] = useState({
    code: '',
    nameEn: '',
    nameAm: '',
    description: '',
    isActive: true,
  });

  const [batchForm, setBatchForm] = useState({
    supplierId: '',
    batchNumber: '',
    quantity: '50',
    purchaseCost: '200',
    sellingPrice: '300',
    purchaseDate: new Date().toISOString().slice(0, 10),
    manufactureDate: '',
    expiryDate: '',
    notes: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [medData, catList, supList] = await Promise.all([
        storeService.listMedicines({
          q: q.trim() || undefined,
          category: categoryFilter,
          status: statusFilter,
          availability: availabilityFilter,
          limit: 250,
        }),
        storeService.listCategories(),
        storeService.listSuppliers({ status: 'ACTIVE' }).catch(() => []),
      ]);
      setMedicines(medData.medicines || []);
      setCategories(catList || []);
      setSuppliers(supList || []);
      if (medData.expiryAlertDays) setExpiryAlertDays(medData.expiryAlertDays);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load medicine catalog.',
      });
    } finally {
      setLoading(false);
    }
  }, [q, categoryFilter, statusFilter, availabilityFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-open specific medicine details when deep-linked via ?medicineId=<id>
  useEffect(() => {
    if (!deepLinkedMedicineId || loading || handledDeepMedId === deepLinkedMedicineId) return;
    const match = medicines.find((m) => String(m._id) === String(deepLinkedMedicineId));
    if (match) {
      setDetailsMed(match);
      setHandledDeepMedId(deepLinkedMedicineId);
    }
  }, [deepLinkedMedicineId, loading, medicines, handledDeepMedId]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const refresh = () => loadData();
    socket.on('stock:updated', refresh);
    return () => socket.off('stock:updated', refresh);
  }, [socketCtx?.socket, loadData]);

  const activeCategoryOptions = categories
    .filter((c) => c.isActive !== false)
    .map((c) => ({ value: c.nameEn, label: c.nameEn }));

  const filteredCategoryOptions = activeCategoryOptions.filter((opt) =>
    !catPickerSearch.trim()
      ? true
      : opt.label.toLowerCase().includes(catPickerSearch.trim().toLowerCase())
  );

  const openAddMedicine = () => {
    setEditingMed(null);
    setCatPickerSearch('');
    setQuickCatOpen(false);
    setMedForm({
      sku: '',
      medicineName: '',
      genericName: '',
      genericNameAm: '',
      brandName: '',
      manufacturer: '',
      strength: '',
      dosageForm: 'TABLET',
      category: activeCategoryOptions[0]?.value || 'Antibiotics',
      unit: 'TAB',
      sellingPrice: '300',
      purchasePrice: '',
      reorderLevel: '20',
      description: '',
      isActive: true,
      initialQty: '',
      initialBatchNumber: '',
      initialExpiryDate: '',
      initialSupplierId: suppliers[0]?._id || '',
    });
    setMedModalOpen(true);
  };

  const openEditMedicine = (med) => {
    setEditingMed(med);
    setCatPickerSearch('');
    setQuickCatOpen(false);
    setMedForm({
      sku: med.sku || '',
      medicineName: med.medicineName || '',
      genericName: med.genericName || '',
      genericNameAm: med.genericNameAm || '',
      brandName: med.brandName || '',
      manufacturer: med.manufacturer || '',
      strength: med.strength || '',
      dosageForm: med.dosageForm || 'TABLET',
      category: med.category || '',
      unit: med.unit || 'TAB',
      sellingPrice: String(med.sellingPrice ?? 300),
      purchasePrice:
        med.purchasePrice !== null && med.purchasePrice !== undefined
          ? String(med.purchasePrice)
          : '',
      reorderLevel: String(med.reorderLevel ?? 20),
      description: med.description || '',
      isActive: Boolean(med.isActive),
      initialQty: '',
      initialBatchNumber: '',
      initialExpiryDate: '',
      initialSupplierId: '',
    });
    setMedModalOpen(true);
  };

  const openAddBatchModal = (med) => {
    setBatchModalMed(med);
    setBatchForm({
      supplierId: suppliers[0]?._id || '',
      batchNumber: '',
      quantity: '50',
      purchaseCost: String(med.purchasePrice ?? 200),
      sellingPrice: String(med.sellingPrice ?? 300),
      purchaseDate: new Date().toISOString().slice(0, 10),
      manufactureDate: '',
      expiryDate: '',
      notes: '',
    });
  };

  const openBatchesDrawer = async (med) => {
    setViewBatchesMed(med);
    setBatchesSubTab('BATCHES');
    setBatchesLoading(true);
    setMedBatches([]);
    setMedLedger([]);
    try {
      const [list, ledgerRes] = await Promise.all([
        storeService.listBatches({ medicineId: med._id }),
        storeService.listLedger({ medicineId: med._id, limit: 25 }).catch(() => ({ data: { transactions: [] } })),
      ]);
      setMedBatches(list || []);
      setMedLedger(ledgerRes?.data?.transactions || []);
    } catch {
      setMedBatches([]);
      setMedLedger([]);
    } finally {
      setBatchesLoading(false);
    }
  };

  const handleQuickCreateCategory = async () => {
    if (!quickCatForm.code.trim() || !quickCatForm.nameEn.trim()) {
      setFeedback({ type: 'danger', message: 'Enter both category code and name.' });
      return;
    }
    try {
      const created = await storeService.createCategory({
        code: quickCatForm.code.trim().toUpperCase(),
        nameEn: quickCatForm.nameEn.trim(),
        isActive: true,
      });
      setCategories((prev) => [...prev, { ...created, medicineCount: 0 }]);
      setMedForm((p) => ({ ...p, category: created.nameEn }));
      setQuickCatForm({ code: '', nameEn: '' });
      setQuickCatOpen(false);
      setCatPickerSearch('');
      setFeedback({ type: 'success', message: `Category "${created.nameEn}" added and selected.` });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to create category.',
      });
    }
  };

  const handleSaveMedicine = async (e) => {
    e.preventDefault();
    try {
      const sellingPriceNum = Number(medForm.sellingPrice);
      const rawPurchaseStr = String(medForm.purchasePrice ?? '').trim();
      const hasPurchaseInput = rawPurchaseStr !== '';
      const purchasePriceNum = hasPurchaseInput ? Number(rawPurchaseStr) : null;
      if (
        Number.isNaN(sellingPriceNum) ||
        sellingPriceNum < 0 ||
        (hasPurchaseInput && (Number.isNaN(purchasePriceNum) || purchasePriceNum < 0))
      ) {
        setFeedback({ type: 'danger', message: 'Prices must be valid non-negative numbers.' });
        return;
      }

      const payload = {
        sku: medForm.sku?.trim() || undefined,
        medicineName: medForm.medicineName?.trim() || undefined,
        genericName: medForm.genericName,
        genericNameAm: medForm.genericNameAm,
        brandName: medForm.brandName,
        manufacturer: medForm.manufacturer,
        strength: medForm.strength,
        dosageForm: medForm.dosageForm,
        category: medForm.category,
        unit: medForm.unit,
        sellingPrice: sellingPriceNum,
        purchasePrice: purchasePriceNum,
        reorderLevel: Number(medForm.reorderLevel || 0),
        description: medForm.description,
        isActive: medForm.isActive,
      };
      if (!payload.sku) delete payload.sku;
      if (!payload.medicineName) delete payload.medicineName;

      if (!editingMed && Number(medForm.initialQty) > 0) {
        if (!medForm.initialBatchNumber.trim() || !medForm.initialExpiryDate) {
          setFeedback({
            type: 'danger',
            message: 'Initial batch number and expiry date are required when entering initial stock quantity.',
          });
          return;
        }
        payload.initialStock = {
          quantity: Number(medForm.initialQty),
          batchNumber: medForm.initialBatchNumber.trim(),
          expiryDate: medForm.initialExpiryDate,
          supplierId: medForm.initialSupplierId || null,
          purchasePrice: purchasePriceNum,
          sellingPrice: sellingPriceNum,
        };
      }

      if (editingMed) {
        await storeService.updateMedicine(editingMed._id, payload);
        setFeedback({ type: 'success', message: 'Medicine updated successfully.' });
      } else {
        await storeService.createMedicine(payload);
        setFeedback({ type: 'success', message: 'Medicine added to clinic catalog.' });
      }
      setMedModalOpen(false);
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save medicine.',
      });
    }
  };

  const handleDeleteMedicine = async (med) => {
    try {
      const res = await storeService.deleteMedicine(med._id);
      setFeedback({
        type: 'success',
        message: res.deactivated
          ? `${getMedDisplayName(med)} has historical stock/prescription records and was safely deactivated.`
          : `${getMedDisplayName(med)} deleted safely from catalog.`,
      });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to delete medicine.',
      });
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    try {
      if (editingCat) {
        await storeService.updateCategory(editingCat._id, catForm);
        setFeedback({ type: 'success', message: 'Category updated.' });
      } else {
        await storeService.createCategory(catForm);
        setFeedback({ type: 'success', message: 'Category created.' });
      }
      setEditingCat(null);
      setCatForm({ code: '', nameEn: '', nameAm: '', description: '', isActive: true });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save category.',
      });
    }
  };

  const handleToggleCategoryActive = async (cat) => {
    try {
      await storeService.updateCategory(cat._id, { isActive: !cat.isActive });
      setFeedback({
        type: 'success',
        message: `Category "${cat.nameEn}" ${cat.isActive === false ? 'activated' : 'deactivated'}.`,
      });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update category status.',
      });
    }
  };

  const handleDeleteCategory = async (cat) => {
    try {
      const res = await storeService.deleteCategory(cat._id);
      setFeedback({
        type: 'success',
        message: res.message || `Category "${cat.nameEn}" deleted.`,
      });
      if (categoryFilter === cat.nameEn) setCategoryFilter('ALL');
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Cannot delete category.',
      });
    }
  };

  const handleReassignCategory = async (e) => {
    e.preventDefault();
    if (!reassignSource || !reassignTargetId) return;
    try {
      const res = await storeService.reassignCategory(reassignSource._id, { targetCategoryId: reassignTargetId });
      setFeedback({
        type: 'success',
        message: `Moved ${res.movedCount ?? 0} medicine(s) from "${reassignSource.nameEn}" to "${res.targetCategory?.nameEn || ''}".`,
      });
      setReassignSource(null);
      setReassignTargetId('');
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to reassign medicines.',
      });
    }
  };

  const handleAddDirectBatch = async (e) => {
    e.preventDefault();
    if (!batchModalMed) return;
    try {
      await storeService.addDirectBatch({
        medicineId: batchModalMed._id,
        supplierId: batchForm.supplierId || null,
        batchNumber: batchForm.batchNumber,
        quantity: Number(batchForm.quantity),
        purchaseCost: Number(batchForm.purchaseCost || 0),
        sellingPrice: Number(batchForm.sellingPrice || batchModalMed.sellingPrice),
        purchaseDate: batchForm.purchaseDate || undefined,
        manufactureDate: batchForm.manufactureDate || null,
        expiryDate: batchForm.expiryDate,
        notes: batchForm.notes,
      });
      setFeedback({
        type: 'success',
        message: `Batch ${batchForm.batchNumber} (+${batchForm.quantity}) received for ${getMedDisplayName(batchModalMed)}.`,
      });
      const updatedTarget = batchModalMed;
      setBatchModalMed(null);
      if (viewBatchesMed && viewBatchesMed._id === updatedTarget._id) {
        openBatchesDrawer(updatedTarget);
      }
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to add stock batch.',
      });
    }
  };

  const handleExpiryWindowChange = async (days) => {
    try {
      const updated = await storeService.updateExpiryWindow(days);
      setExpiryAlertDays(updated.expiryAlertDays);
      setFeedback({
        type: 'success',
        message: `Expiry warning threshold set to ${updated.expiryAlertDays} days.`,
      });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update expiry alert window.',
      });
    }
  };

  const [initializingBatches, setInitializingBatches] = useState(false);

  const openVerifyBatchModal = (batchId, med, currentBatchNumber = '') => {
    setVerifyBatchTarget({
      batchId,
      medicineName: getMedDisplayName(med),
      currentBatchNumber,
    });
    setVerifyForm({
      batchNumber: currentBatchNumber || med?.unverifiedBatch?.batchNumber || '',
      expiryDate: formatBatchDate(med?.unverifiedBatch?.expiryDate || med?.displayExpiryDate) === '—'
        ? ''
        : formatBatchDate(med?.unverifiedBatch?.expiryDate || med?.displayExpiryDate),
      manufactureDate: formatBatchDate(med?.unverifiedBatch?.manufactureDate || med?.primaryManufactureDate) === '—'
        ? ''
        : formatBatchDate(med?.unverifiedBatch?.manufactureDate || med?.primaryManufactureDate),
      purchaseCost: String(med?.purchasePrice ?? 200),
      sellingPrice: String(med?.sellingPrice ?? 300),
    });
  };

  const handleInitializeDefaultBatches = async () => {
    if (initializingBatches) return;
    setInitializingBatches(true);
    setFeedback(null);
    try {
      const res = await storeService.initializeDefaultBatches();
      const flaggedText =
        res.flaggedExistingDifferentDatesCount > 0
          ? ` Flagged ${res.flaggedExistingDifferentDatesCount} existing batch(es) with custom/verified dates (preserved untouched).`
          : '';
      setFeedback({
        type: 'success',
        message: `Batch initialization complete: updated ${res.updatedBatchesCount} batch(es) to Mfg ${res.defaultManufactureDate} / Exp ${res.defaultExpiryDate}; preserved ${res.preservedDefaultsCount} existing default(s).${flaggedText}`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to initialize medicine batch dates.',
      });
    } finally {
      setInitializingBatches(false);
    }
  };

  const handleVerifyBatch = async (e) => {
    e.preventDefault();
    if (!verifyBatchTarget) return;
    try {
      await storeService.verifyBatch(verifyBatchTarget.batchId, {
        batchNumber: verifyForm.batchNumber,
        expiryDate: verifyForm.expiryDate,
        manufactureDate: verifyForm.manufactureDate || null,
        purchaseCost: Number(verifyForm.purchaseCost || 0),
        sellingPrice: Number(verifyForm.sellingPrice || 300),
      });
      setFeedback({
        type: 'success',
        message: `Verified batch ${verifyForm.batchNumber} for ${verifyBatchTarget.medicineName}. Now available for dispensing.`,
      });
      setVerifyBatchTarget(null);
      if (viewBatchesMed) openBatchesDrawer(viewBatchesMed);
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Batch verification failed.',
      });
    }
  };

  const toggleActive = async (med) => {
    try {
      await storeService.updateMedicine(med._id, { isActive: !med.isActive });
      setFeedback({
        type: 'success',
        message: `${getMedDisplayName(med)} ${med.isActive ? 'deactivated' : 'activated'}.`,
      });
      loadData();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update medicine status.',
      });
    }
  };

  const triggerManageAction = (actionType, med) => {
    setManageMed(null);
    if (!med) return;
    switch (actionType) {
      case 'DETAILS':
        setDetailsMed(med);
        break;
      case 'EDIT':
        openEditMedicine(med);
        break;
      case 'ADD_BATCH':
        openAddBatchModal(med);
        break;
      case 'MANAGE_BATCHES':
        openBatchesDrawer(med);
        break;
      case 'VERIFY_BATCH':
        if (med.unverifiedBatch?._id) {
          openVerifyBatchModal(med.unverifiedBatch._id, med, med.unverifiedBatch.batchNumber);
        }
        break;
      case 'VIEW_PROFIT':
        navigate(`/admin/store/profit?medicineId=${med._id}`);
        break;
      case 'TOGGLE_ACTIVE':
        setConfirmAction({
          title: med.isActive ? 'Deactivate Medicine?' : 'Activate Medicine?',
          message: med.isActive
            ? `Deactivating "${getMedDisplayName(med)}" hides it from active prescribing while preserving historical prescriptions, invoices, and profit records.`
            : `Reactivate "${getMedDisplayName(med)}" for clinic use?`,
          confirmLabel: med.isActive ? t('users.deactivate') : t('users.activate'),
          variant: med.isActive ? 'danger' : 'primary',
          onConfirm: () => toggleActive(med),
        });
        break;
      case 'DELETE':
        setConfirmAction({
          title: 'Delete Medicine?',
          message: `Delete "${getMedDisplayName(med)}"? If it has existing stock batches, prescriptions, or sales history, it will be safely deactivated instead of hard-deleted.`,
          confirmLabel: 'Confirm Delete',
          variant: 'danger',
          onConfirm: () => handleDeleteMedicine(med),
        });
        break;
      default:
        break;
    }
  };

  const columns = [
    {
      key: 'genericName',
      header: 'Medicine Name',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 700 }}>{getMedDisplayName(r)}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            <code>{r.sku}</code>
            {r.genericName && r.medicineName && r.genericName !== r.medicineName ? ` · ${r.genericName}` : ''}
            {r.brandName ? ` · ${r.brandName}` : ''}
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category' },
    {
      key: 'strength',
      header: 'Strength / Formulation',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.strength || 'Standard'}</div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {[r.dosageForm, r.unit].filter(Boolean).join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'purchasePrice',
      header: 'Purchase',
      render: (r) =>
        r.purchasePrice === null || r.purchasePrice === undefined ? (
          <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.8rem' }}>
            Not Set
          </span>
        ) : (
          <span style={{ fontWeight: 600 }}>
            {Number(r.purchasePrice).toFixed(2)} {r.currency || 'ETB'}
          </span>
        ),
    },
    {
      key: 'sellingPrice',
      header: 'Selling',
      render: (r) => (
        <span style={{ fontWeight: 700 }}>
          {Number(r.sellingPrice ?? 0).toFixed(2)} {r.currency || 'ETB'}
        </span>
      ),
    },
    {
      key: 'profitPerUnit',
      header: 'Profit / Unit',
      render: (r) => {
        const hasCost = r.purchasePrice !== null && r.purchasePrice !== undefined;
        if (!hasCost && r.profitPerUnit == null) {
          return (
            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic', fontSize: '0.8rem' }}>
              Pending Cost
            </span>
          );
        }
        const unitProfit = r.profitPerUnit ?? (Number(r.sellingPrice || 0) - Number(r.purchasePrice));
        return (
          <span
            style={{
              fontWeight: 700,
              color: unitProfit > 0 ? 'var(--status-success)' : unitProfit < 0 ? 'var(--status-danger)' : 'var(--text-muted)',
            }}
          >
            {unitProfit >= 0 ? `+${Number(unitProfit).toFixed(2)}` : Number(unitProfit).toFixed(2)} {r.currency || 'ETB'}
          </span>
        );
      },
    },
    {
      key: 'availableQuantity',
      header: 'Stock & Expiry',
      render: (r) => {
        const badgeStyle = STOCK_STATUS_STYLE[r.stockStatus] || {};
        const displayQty = r.totalQuantity ?? r.availableQuantity ?? 0;
        const batchNum = r.primaryBatchNumber || r.unverifiedBatch?.batchNumber || 'No Batch';
        const mfgText = formatBatchDate(r.primaryManufactureDate || r.unverifiedBatch?.manufactureDate);
        const expText = getExpiryLabel(r);
        const isVerified = r.availableQuantity > 0 && r.unverifiedQuantity === 0;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700 }}>{displayQty} {r.unit}</span>
              <span className="glass-sidebar__badge" style={badgeStyle}>
                {r.stockStatus || (r.availableQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK')}
              </span>
              <span
                className="glass-sidebar__badge"
                style={
                  isVerified
                    ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
                    : { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' }
                }
              >
                {r.unverifiedQuantity > 0 ? 'Unverified' : isVerified ? 'Verified' : 'No Active Batch'}
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: r.unverifiedQuantity > 0 ? 'var(--status-warning)' : 'var(--text-muted)' }}>
              Batch: {batchNum} · Mfg: {mfgText} · Exp: {expText}
            </div>
          </div>
        );
      },
    },
    {
      key: 'isActive',
      header: t('common.status'),
      render: (r) => (
        <span
          className="glass-sidebar__badge"
          style={
            r.isActive
              ? { background: 'var(--status-success-bg)', color: 'var(--status-success)' }
              : { background: 'var(--status-danger-bg)', color: 'var(--status-danger)' }
          }
        >
          {r.isActive ? t('common.active') : t('common.inactive')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (r) => (
        <GlassButton
          size="sm"
          variant="primary"
          leftIcon={<SlidersHorizontal size={14} />}
          onClick={() => setManageMed(r)}
        >
          Manage
        </GlassButton>
      ),
    },
  ];

  const manageHasCost = manageMed
    ? manageMed.purchasePrice !== null && manageMed.purchasePrice !== undefined
    : false;
  const manageUnitProfit = manageMed && manageHasCost
    ? manageMed.profitPerUnit ?? Number(manageMed.sellingPrice || 0) - Number(manageMed.purchasePrice)
    : null;

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.inventoryStore')]}
        title={t('storeModule.catalogTab')}
        description="Admin-only drug catalog, batch expiry control, and category governance."
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <GlassSelect
              aria-label="Expiry alert threshold"
              value={String(expiryAlertDays)}
              onChange={(e) => handleExpiryWindowChange(e.target.value)}
              options={[
                { value: '30', label: 'Expiry Warning: 30 days' },
                { value: '60', label: 'Expiry Warning: 60 days' },
                { value: '90', label: 'Expiry Warning: 90 days' },
              ]}
            />
          </div>
        }
      />

      {feedback && (
        <GlassNotification type={feedback.type} message={feedback.message} onDismiss={() => setFeedback(null)} />
      )}

      {/* Hana Drug Shop View Tabs: Inventory | Categories */}
      <div className="dsm-view-tabs" role="tablist" aria-label="Drug stock management views">
        <div className="dsm-view-tabs__group">
          <button
            type="button"
            role="tab"
            aria-selected={activeViewTab === 'inventory'}
            className={`dsm-view-tab ${activeViewTab === 'inventory' ? 'is-active' : ''}`}
            onClick={() => setActiveViewTab('inventory')}
          >
            <span>Drug Inventory</span>
            <span className="dsm-tab-count">{medicines.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeViewTab === 'categories'}
            className={`dsm-view-tab ${activeViewTab === 'categories' ? 'is-active' : ''}`}
            onClick={() => setActiveViewTab('categories')}
          >
            <span>Categories</span>
            <span className="dsm-tab-count">
              {categories.filter((c) => c.isActive !== false).length}
            </span>
          </button>
        </div>
      </div>

      {activeViewTab === 'categories' ? (
        <CategoryManagementPanel
          categories={categories}
          onRefresh={loadData}
          onViewCategoryDrugs={(catName) => {
            setCategoryFilter(catName);
            setActiveViewTab('inventory');
          }}
          onFeedback={setFeedback}
        />
      ) : (
      <>
      {/* Organized Category Navigation Strip */}
      <GlassPanel>
        <div
          style={{
            display: 'flex',
            gap: '0.45rem',
            flexWrap: isMobile ? 'nowrap' : 'wrap',
            overflowX: isMobile ? 'auto' : 'visible',
            paddingBottom: isMobile ? '0.25rem' : 0,
            alignItems: 'center',
          }}
        >
          <GlassButton
            size="sm"
            variant={categoryFilter === 'ALL' ? 'primary' : 'ghost'}
            onClick={() => setCategoryFilter('ALL')}
            style={{ flexShrink: 0 }}
          >
            All Categories
          </GlassButton>
          {categories
            .filter((c) => c.isActive !== false)
            .map((cat) => (
              <GlassButton
                key={cat._id}
                size="sm"
                variant={categoryFilter === cat.nameEn ? 'primary' : 'ghost'}
                onClick={() => setCategoryFilter(cat.nameEn)}
                style={{ flexShrink: 0 }}
              >
                {cat.nameEn}{typeof cat.activeMedicineCount === 'number' ? ` (${cat.activeMedicineCount})` : typeof cat.medicineCount === 'number' ? ` (${cat.medicineCount})` : ''}
              </GlassButton>
            ))}
        </div>
      </GlassPanel>

      <GlassPanel>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.75rem',
            marginBottom: '1rem',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '0.65rem',
              flex: 1,
              minWidth: isMobile ? '100%' : '280px',
            }}
          >
            <GlassInput
              placeholder="Search SKU, generic, brand, strength..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              leftIcon={<Search size={15} />}
            />
            <GlassSelect
              aria-label="Filter availability"
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value)}
              options={[
                { value: 'ALL', label: 'Availability: All' },
                { value: 'STOCK_ALERTS', label: 'All Stock Alerts (Out & Low)' },
                { value: 'IN_STOCK', label: 'In Stock' },
                { value: 'LOW_STOCK', label: 'Low Stock' },
                { value: 'CRITICAL_STOCK', label: 'Critical Stock' },
                { value: 'OUT_OF_STOCK', label: 'Out of Stock' },
                { value: 'UNVERIFIED_SAMPLE', label: 'Unverified Batches' },
                { value: 'NEAR_EXPIRY', label: `Near Expiry (${expiryAlertDays}d)` },
                { value: 'EXPIRED', label: 'Expired Batch Present' },
              ]}
            />
            <GlassSelect
              aria-label="Filter active"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={[
                { value: 'ALL', label: t('common.all') },
                { value: 'ACTIVE', label: t('common.active') },
                { value: 'INACTIVE', label: t('common.inactive') },
              ]}
            />
          </div>

          <div
            style={{
              display: 'flex',
              gap: '0.55rem',
              flexWrap: 'wrap',
              width: isMobile ? '100%' : 'auto',
            }}
          >
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<ShieldCheck size={15} />}
              loading={initializingBatches}
              disabled={initializingBatches}
              style={isMobile ? { flex: 1, minHeight: '42px' } : undefined}
              onClick={handleInitializeDefaultBatches}
            >
              Initialize Batch Dates
            </GlassButton>
            <GlassButton
              size="sm"
              variant="secondary"
              leftIcon={<FolderCog size={15} />}
              style={isMobile ? { flex: 1, minHeight: '42px' } : undefined}
              onClick={() => setActiveViewTab('categories')}
            >
              Manage Categories ({categories.filter((c) => c.isActive !== false).length})
            </GlassButton>
            {!isMobile && (
              <GlassButton size="sm" leftIcon={<Plus size={15} />} onClick={openAddMedicine}>
                {t('storeModule.addMedicine')}
              </GlassButton>
            )}
          </div>
        </div>

        {/* Desktop Compact Table vs Mobile Medicine Cards */}
        {!isMobile ? (
          <GlassTable
            columns={columns}
            rows={loading ? [] : medicines}
            rowKey="_id"
            emptyMessage={loading ? t('common.loading') : 'No medicines match the current filters.'}
          />
        ) : (
          <div className="catalog-mobile-cards" style={{ paddingBottom: '4rem' }}>
            {loading ? (
              <ClinicLoadingAnimation
                variant="modal"
                label="Loading medicines catalog"
              />
            ) : medicines.length === 0 ? (
              <p style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                No medicines match the current filters.
              </p>
            ) : (
              medicines.map((r) => {
                const badgeStyle = STOCK_STATUS_STYLE[r.stockStatus] || {};
                const displayQty = r.totalQuantity ?? r.availableQuantity ?? 0;
                const hasCost = r.purchasePrice !== null && r.purchasePrice !== undefined;
                const unitProfit = hasCost
                  ? r.profitPerUnit ?? (Number(r.sellingPrice || 0) - Number(r.purchasePrice))
                  : null;
                const currency = r.currency || 'ETB';

                return (
                  <GlassCard key={r._id} className="catalog-mobile-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.98rem', lineHeight: 1.25 }}>
                          {getMedDisplayName(r)}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          {r.category}
                          {r.strength ? ` · ${r.strength}` : ''}
                          {r.dosageForm ? ` · ${r.dosageForm}` : ''}
                        </div>
                      </div>
                      <span className="glass-sidebar__badge" style={{ ...badgeStyle, flexShrink: 0 }}>
                        {r.stockStatus || (r.availableQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK')}
                      </span>
                    </div>

                    <div className="catalog-mobile-metrics">
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Purchase: </span>
                        {hasCost ? (
                          <strong>{Number(r.purchasePrice).toFixed(0)} {currency}</strong>
                        ) : (
                          <strong style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Not Set</strong>
                        )}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Selling: </span>
                        <strong>{Number(r.sellingPrice ?? 0).toFixed(0)} {currency}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Profit/Unit: </span>
                        {unitProfit === null ? (
                          <strong style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Pending</strong>
                        ) : (
                          <strong style={{ color: unitProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}>
                            {unitProfit >= 0 ? `+${Number(unitProfit).toFixed(0)}` : Number(unitProfit).toFixed(0)} {currency}
                          </strong>
                        )}
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Available: </span>
                        <strong>{displayQty} {r.unit}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Batch: </span>
                        <strong>{r.primaryBatchNumber || r.unverifiedBatch?.batchNumber || 'No Batch'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Mfg Date: </span>
                        <strong>{formatBatchDate(r.primaryManufactureDate || r.unverifiedBatch?.manufactureDate)}</strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Expiry: </span>
                        <strong style={{ color: r.unverifiedQuantity > 0 ? 'var(--status-warning)' : 'inherit' }}>
                          {getExpiryLabel(r)}
                        </strong>
                        {!r.isActive && (
                          <span style={{ marginLeft: '0.45rem', color: 'var(--status-danger)', fontWeight: 700 }}>
                            (Inactive)
                          </span>
                        )}
                      </div>
                    </div>

                    <GlassButton
                      variant="primary"
                      size="md"
                      leftIcon={<SlidersHorizontal size={16} />}
                      style={{ width: '100%', minHeight: '44px' }}
                      onClick={() => setManageMed(r)}
                    >
                      Manage
                    </GlassButton>
                  </GlassCard>
                );
              })
            )}
          </div>
        )}
      </GlassPanel>
      </>
      )}

      {/* Prominent Mobile Floating Add Medicine Action Button */}
      {isMobile &&
        activeViewTab === 'inventory' &&
        !manageMed &&
        !medModalOpen &&
        !catManagerOpen &&
        !viewBatchesMed &&
        !detailsMed &&
        !verifyBatchTarget &&
        !batchModalMed &&
        !confirmAction && (
          <GlassButton
            className="catalog-mobile-fab"
            variant="primary"
            leftIcon={<Plus size={18} />}
            onClick={openAddMedicine}
            aria-label="Add Medicine"
          >
            Add Medicine
          </GlassButton>
        )}

      {/* Manage Medicine Bottom Sheet (Desktop Action Dialog / Mobile Sliding Bottom Sheet) */}
      <GlassBottomSheet
        isOpen={Boolean(manageMed)}
        onClose={() => setManageMed(null)}
        title={manageMed ? getMedDisplayName(manageMed) : 'Manage Medicine'}
        subtitle={manageMed ? `${manageMed.category} · ${manageMed.sku}` : ''}
        maxWidth="640px"
      >
        {manageMed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="glass-surface" style={{ padding: '0.8rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
                <span className="glass-sidebar__badge" style={STOCK_STATUS_STYLE[manageMed.stockStatus] || {}}>
                  {manageMed.stockStatus || (manageMed.availableQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK')}
                </span>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: manageMed.unverifiedQuantity > 0 ? 'var(--status-warning)' : 'var(--status-success)' }}>
                  {manageMed.unverifiedQuantity > 0
                    ? `Verification Required (${manageMed.unverifiedQuantity} unverified)`
                    : 'Batches Verified'}
                </span>
              </div>

              <div className="catalog-mobile-metrics" style={{ fontSize: '0.84rem' }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Available: </span>
                  <strong>{manageMed.totalQuantity ?? manageMed.availableQuantity ?? 0} {manageMed.unit}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Nearest Expiry: </span>
                  <strong>{getExpiryLabel(manageMed)}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Purchase Price: </span>
                  {manageHasCost ? (
                    <strong>{Number(manageMed.purchasePrice).toFixed(2)} {manageMed.currency || 'ETB'}</strong>
                  ) : (
                    <strong style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Not Set (Optional)</strong>
                  )}
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Selling Price: </span>
                  <strong>{Number(manageMed.sellingPrice ?? 0).toFixed(2)} {manageMed.currency || 'ETB'}</strong>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Profit / Unit: </span>
                  {manageUnitProfit === null ? (
                    <strong style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Pending purchase price</strong>
                  ) : (
                    <strong style={{ color: manageUnitProfit >= 0 ? 'var(--status-success)' : 'var(--status-danger)' }}>
                      {manageUnitProfit >= 0 ? `+${Number(manageUnitProfit).toFixed(2)}` : Number(manageUnitProfit).toFixed(2)}{' '}
                      {manageMed.currency || 'ETB'}
                    </strong>
                  )}
                </div>
              </div>
            </div>

            <div className="glass-action-sheet-list">
              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('DETAILS', manageMed)}
              >
                <Eye size={18} />
                <span>View Details</span>
              </button>

              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('EDIT', manageMed)}
              >
                <Pencil size={18} />
                <span>Edit Medicine</span>
              </button>

              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('ADD_BATCH', manageMed)}
              >
                <PackagePlus size={18} />
                <span>Add Stock / New Batch</span>
              </button>

              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('MANAGE_BATCHES', manageMed)}
              >
                <Layers size={18} />
                <span>Manage Batches</span>
              </button>

              {manageMed.unverifiedBatch?._id ? (
                <button
                  type="button"
                  className="glass-action-sheet-btn glass-action-sheet-btn--highlight"
                  onClick={() => triggerManageAction('VERIFY_BATCH', manageMed)}
                >
                  <ShieldCheck size={18} />
                  <span>Verify Batch</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="glass-action-sheet-btn"
                  disabled
                  style={{ opacity: 0.65, cursor: 'default' }}
                >
                  <CheckCircle2 size={18} />
                  <span>Batch Verified</span>
                </button>
              )}

              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('VIEW_PROFIT', manageMed)}
              >
                <TrendingUp size={18} />
                <span>View Profit</span>
              </button>

              <button
                type="button"
                className="glass-action-sheet-btn"
                onClick={() => triggerManageAction('TOGGLE_ACTIVE', manageMed)}
              >
                <Power size={18} />
                <span>{manageMed.isActive ? t('users.deactivate') : t('users.activate')}</span>
              </button>

              <button
                type="button"
                className="glass-action-sheet-btn glass-action-sheet-btn--danger"
                onClick={() => triggerManageAction('DELETE', manageMed)}
              >
                <Trash2 size={18} />
                <span>Delete Medicine</span>
              </button>
            </div>
          </div>
        )}
      </GlassBottomSheet>

      {/* Medicine View Details Sheet */}
      <GlassBottomSheet
        isOpen={Boolean(detailsMed)}
        onClose={() => setDetailsMed(null)}
        title={detailsMed ? `${getMedDisplayName(detailsMed)} — Details` : 'Medicine Details'}
        subtitle={detailsMed ? `${detailsMed.category} · ${detailsMed.sku}` : ''}
      >
        {detailsMed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="catalog-grid-2 glass-surface" style={{ padding: '0.85rem', borderRadius: '0.75rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Generic Name</div>
                <strong>{detailsMed.genericName || '—'}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Brand / Manufacturer</div>
                <strong>{[detailsMed.brandName, detailsMed.manufacturer].filter(Boolean).join(' · ') || '—'}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Strength &amp; Form</div>
                <strong>{[detailsMed.strength, detailsMed.dosageForm, detailsMed.unit].filter(Boolean).join(' · ')}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Reorder Level</div>
                <strong>{detailsMed.reorderLevel} {detailsMed.unit}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Verified vs Unverified Stock</div>
                <strong>
                  {detailsMed.availableQuantity ?? 0} verified · {detailsMed.unverifiedQuantity ?? 0} unverified
                </strong>
              </div>
              <div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Purchase / Selling / Profit</div>
                <strong>
                  {Number(detailsMed.purchasePrice ?? 0).toFixed(2)} / {Number(detailsMed.sellingPrice ?? 0).toFixed(2)} /{' '}
                  +{Number(detailsMed.profitPerUnit ?? (Number(detailsMed.sellingPrice || 0) - Number(detailsMed.purchasePrice || 0))).toFixed(2)} ETB
                </strong>
              </div>
            </div>
            {detailsMed.description && (
              <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', fontSize: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.2rem' }}>Description</div>
                {detailsMed.description}
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <GlassButton size="sm" variant="secondary" leftIcon={<Pencil size={14} />} onClick={() => { const m = detailsMed; setDetailsMed(null); openEditMedicine(m); }}>
                Edit Medicine
              </GlassButton>
              <GlassButton size="sm" variant="secondary" leftIcon={<Layers size={14} />} onClick={() => { const m = detailsMed; setDetailsMed(null); openBatchesDrawer(m); }}>
                Manage Batches
              </GlassButton>
              <GlassButton size="sm" leftIcon={<TrendingUp size={14} />} onClick={() => navigate(`/admin/store/profit?medicineId=${detailsMed._id}`)}>
                View Profit
              </GlassButton>
            </div>
          </div>
        )}
      </GlassBottomSheet>

      {/* Medicine Add/Edit Responsive Bottom Sheet / Modal */}
      <GlassBottomSheet
        isOpen={medModalOpen}
        onClose={() => setMedModalOpen(false)}
        title={editingMed ? t('storeModule.editMedicine') : t('storeModule.addMedicine')}
        maxWidth="700px"
      >
        {(() => {
          const rawPCostStr = String(medForm.purchasePrice ?? '').trim();
          const hasPCost = rawPCostStr !== '' && !Number.isNaN(Number(rawPCostStr));
          const pCost = hasPCost ? Number(rawPCostStr) : null;
          const sPrice = Number(medForm.sellingPrice || 0);
          const unitProfit = hasPCost ? sPrice - pCost : null;
          const initQty = Number(medForm.initialQty || 0);
          const totalPurchaseCost = hasPCost ? initQty * pCost : null;
          const expectedSalesValue = initQty * sPrice;
          const expectedBatchProfit = hasPCost ? expectedSalesValue - totalPurchaseCost : null;
          const marginPct = hasPCost && sPrice > 0 ? ((unitProfit / sPrice) * 100).toFixed(1) : null;
          return (
            <form onSubmit={handleSaveMedicine} className="bmc-form">
              {/* 1. Basic Information */}
              <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                  1. Basic Information
                </div>
                <div className="catalog-grid-3">
                  <GlassInput
                    label="SKU (Optional)"
                    placeholder="Auto (MED-xxxx)"
                    value={medForm.sku}
                    onChange={(e) => setMedForm((p) => ({ ...p, sku: e.target.value }))}
                  />
                  <GlassInput
                    label="Medicine Name"
                    placeholder="e.g. Paracetamol 500 mg"
                    value={medForm.medicineName}
                    onChange={(e) => setMedForm((p) => ({ ...p, medicineName: e.target.value }))}
                  />
                  <GlassInput
                    label="Generic Name *"
                    required
                    placeholder="e.g. Paracetamol"
                    value={medForm.genericName}
                    onChange={(e) => setMedForm((p) => ({ ...p, genericName: e.target.value }))}
                  />
                </div>
                <div className="catalog-grid-3">
                  <GlassInput
                    label="Brand Name"
                    value={medForm.brandName}
                    onChange={(e) => setMedForm((p) => ({ ...p, brandName: e.target.value }))}
                  />
                  <GlassInput
                    label="Manufacturer"
                    value={medForm.manufacturer}
                    onChange={(e) => setMedForm((p) => ({ ...p, manufacturer: e.target.value }))}
                  />
                  <GlassInput
                    label="Strength"
                    placeholder="e.g. 500 mg"
                    value={medForm.strength}
                    onChange={(e) => setMedForm((p) => ({ ...p, strength: e.target.value }))}
                  />
                </div>
                <div className="catalog-grid-2">
                  <GlassSelect
                    label="Dosage Form"
                    value={medForm.dosageForm}
                    onChange={(e) => setMedForm((p) => ({ ...p, dosageForm: e.target.value }))}
                    options={DOSAGE_FORMS.map((d) => ({ value: d, label: d }))}
                  />
                  <GlassSelect
                    label="Unit of Measurement"
                    value={medForm.unit}
                    onChange={(e) => setMedForm((p) => ({ ...p, unit: e.target.value }))}
                    options={UNITS.map((u) => ({ value: u, label: u }))}
                  />
                </div>
                <GlassInput
                  label="Description"
                  value={medForm.description}
                  onChange={(e) => setMedForm((p) => ({ ...p, description: e.target.value }))}
                />
              </div>

              {/* 2. Searchable Category Selector + Inline Add */}
              <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                    2. Category *
                  </div>
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    leftIcon={<Plus size={13} />}
                    onClick={() => setQuickCatOpen((v) => !v)}
                  >
                    {quickCatOpen ? 'Close Quick Add' : '+ Quick Category'}
                  </GlassButton>
                </div>

                {quickCatOpen && (
                  <div className="catalog-grid-3" style={{ padding: '0.6rem', borderRadius: '0.6rem', border: '1px dashed var(--accent-primary)' }}>
                    <GlassInput
                      placeholder="Code (e.g. ONC)"
                      value={quickCatForm.code}
                      onChange={(e) => setQuickCatForm((p) => ({ ...p, code: e.target.value }))}
                    />
                    <GlassInput
                      placeholder="Category Name"
                      value={quickCatForm.nameEn}
                      onChange={(e) => setQuickCatForm((p) => ({ ...p, nameEn: e.target.value }))}
                    />
                    <GlassButton type="button" size="sm" onClick={handleQuickCreateCategory}>
                      Create &amp; Select
                    </GlassButton>
                  </div>
                )}

                <div className="catalog-grid-2">
                  <GlassInput
                    placeholder="Search category list..."
                    value={catPickerSearch}
                    onChange={(e) => setCatPickerSearch(e.target.value)}
                    leftIcon={<Search size={14} />}
                  />
                  <GlassSelect
                    aria-label="Category *"
                    value={medForm.category}
                    onChange={(e) => setMedForm((p) => ({ ...p, category: e.target.value }))}
                    options={
                      filteredCategoryOptions.length
                        ? filteredCategoryOptions
                        : activeCategoryOptions.length
                        ? activeCategoryOptions
                        : [{ value: 'Other Medicines', label: 'Other Medicines' }]
                    }
                  />
                </div>
              </div>

              {/* 3. Pricing & Financial Preview */}
              <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                  3. Pricing &amp; Profit Preview
                </div>
                <div className="catalog-grid-3">
                  <GlassInput
                    type="number"
                    step="0.01"
                    min="0"
                    label="Purchase Price (ETB) (Optional)"
                    placeholder="Leave blank if unknown"
                    value={medForm.purchasePrice}
                    onChange={(e) => setMedForm((p) => ({ ...p, purchasePrice: e.target.value }))}
                  />
                  <GlassInput
                    type="number"
                    step="0.01"
                    min="0"
                    label="Selling Price (ETB) *"
                    required
                    value={medForm.sellingPrice}
                    onChange={(e) => setMedForm((p) => ({ ...p, sellingPrice: e.target.value }))}
                  />
                  <GlassInput
                    type="number"
                    min="0"
                    label="Minimum Stock Level *"
                    required
                    value={medForm.reorderLevel}
                    onChange={(e) => setMedForm((p) => ({ ...p, reorderLevel: e.target.value }))}
                  />
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: '0.5rem',
                    padding: '0.6rem 0.75rem',
                    borderRadius: '0.55rem',
                    background:
                      unitProfit === null
                        ? 'var(--surface-elevated, rgba(148,163,184,0.14))'
                        : unitProfit >= 0
                          ? 'var(--status-success-bg)'
                          : 'var(--status-danger-bg)',
                    color:
                      unitProfit === null
                        ? 'var(--text-secondary)'
                        : unitProfit >= 0
                          ? 'var(--status-success)'
                          : 'var(--status-danger)',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                  }}
                >
                  {unitProfit === null ? (
                    <div>
                      Purchase price not entered yet — profit calculation will begin once you enter it via Edit.
                    </div>
                  ) : (
                    <>
                      <div>
                        Gross Profit / Unit: {unitProfit >= 0 ? `+${unitProfit.toFixed(2)}` : unitProfit.toFixed(2)} ETB ({marginPct}% margin)
                      </div>
                      {initQty > 0 && !editingMed && (
                        <>
                          <div>Total Purchase Cost: {totalPurchaseCost.toFixed(2)} ETB</div>
                          <div>Expected Sales Value: {expectedSalesValue.toFixed(2)} ETB</div>
                          <div>Expected Gross Profit: {expectedBatchProfit >= 0 ? `+${expectedBatchProfit.toFixed(2)}` : expectedBatchProfit.toFixed(2)} ETB</div>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* 4. Initial Stock, Batch, Expiry & Supplier */}
              {!editingMed && (
                <div className="glass-surface" style={{ padding: '0.75rem', borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
                    4. Initial Stock, Batch &amp; Supplier (Optional)
                  </div>
                  <div className="catalog-grid-2">
                    <GlassInput
                      type="number"
                      min="0"
                      label="Quantity Received"
                      placeholder="e.g. 10"
                      value={medForm.initialQty}
                      onChange={(e) => setMedForm((p) => ({ ...p, initialQty: e.target.value }))}
                    />
                    <GlassInput
                      label="Batch Number"
                      required={initQty > 0}
                      placeholder="Manufacturer batch #"
                      value={medForm.initialBatchNumber}
                      onChange={(e) => setMedForm((p) => ({ ...p, initialBatchNumber: e.target.value }))}
                    />
                    <GlassInput
                      type="date"
                      label="Expiry Date"
                      required={initQty > 0}
                      value={medForm.initialExpiryDate}
                      onChange={(e) => setMedForm((p) => ({ ...p, initialExpiryDate: e.target.value }))}
                    />
                    <GlassSelect
                      label="Supplier"
                      value={medForm.initialSupplierId}
                      onChange={(e) => setMedForm((p) => ({ ...p, initialSupplierId: e.target.value }))}
                      options={[
                        { value: '', label: 'Clinic Direct Stock' },
                        ...suppliers.map((s) => ({ value: s._id, label: `${s.name}` })),
                      ]}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
                <GlassButton type="button" variant="ghost" onClick={() => setMedModalOpen(false)}>
                  {t('common.cancel')}
                </GlassButton>
                <GlassButton type="submit">{t('common.save')}</GlassButton>
              </div>
            </form>
          );
        })()}
      </GlassBottomSheet>

      {/* Add Direct Stock Batch Modal (Centered) */}
      <GlassBottomSheet
        isOpen={Boolean(batchModalMed)}
        onClose={() => setBatchModalMed(null)}
        title={`Receive Stock Batch — ${getMedDisplayName(batchModalMed)}`}
        subtitle={batchModalMed ? `${batchModalMed.category} · ${batchModalMed.strength || ''}` : ''}
        zIndex={125}
      >
        <form onSubmit={handleAddDirectBatch} className="bmc-form">
          <div className="catalog-grid-2">
            <GlassInput
              label="Batch Number *"
              required
              value={batchForm.batchNumber}
              onChange={(e) => setBatchForm((p) => ({ ...p, batchNumber: e.target.value }))}
            />
            <GlassInput
              type="number"
              min="1"
              label="Quantity Received *"
              required
              value={batchForm.quantity}
              onChange={(e) => setBatchForm((p) => ({ ...p, quantity: e.target.value }))}
            />
          </div>
          <div className="catalog-grid-2">
            <GlassInput
              type="date"
              label="Purchase Date"
              value={batchForm.purchaseDate}
              onChange={(e) => setBatchForm((p) => ({ ...p, purchaseDate: e.target.value }))}
            />
            <GlassInput
              type="date"
              label="Expiry Date *"
              required
              value={batchForm.expiryDate}
              onChange={(e) => setBatchForm((p) => ({ ...p, expiryDate: e.target.value }))}
            />
          </div>
          <div className="catalog-grid-2">
            <GlassInput
              type="number"
              step="0.01"
              min="0"
              label="Purchase Price / Unit (ETB)"
              value={batchForm.purchaseCost}
              onChange={(e) => setBatchForm((p) => ({ ...p, purchaseCost: e.target.value }))}
            />
            <GlassInput
              type="number"
              step="0.01"
              min="0"
              label="Selling Price / Unit (ETB)"
              value={batchForm.sellingPrice}
              onChange={(e) => setBatchForm((p) => ({ ...p, sellingPrice: e.target.value }))}
            />
          </div>
          <GlassSelect
            label="Supplier (Optional)"
            value={batchForm.supplierId}
            onChange={(e) => setBatchForm((p) => ({ ...p, supplierId: e.target.value }))}
            options={[
              { value: '', label: 'Clinic Direct Stock Entry' },
              ...suppliers.map((s) => ({ value: s._id, label: `${s.name} (${s.supplierCode})` })),
            ]}
          />
          <GlassInput
            label="Batch Notes"
            value={batchForm.notes}
            onChange={(e) => setBatchForm((p) => ({ ...p, notes: e.target.value }))}
          />
          <div className="bmc-form-actions bmc-form-actions--divider">
            <GlassButton type="button" variant="ghost" onClick={() => setBatchModalMed(null)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit">Record Batch &amp; Update Stock</GlassButton>
          </div>
        </form>
      </GlassBottomSheet>

      {/* Manage Batches & Stock History Modal (Centered on Mobile & Desktop) */}
      <GlassBottomSheet
        isOpen={Boolean(viewBatchesMed)}
        onClose={() => setViewBatchesMed(null)}
        title={`Batches & Stock History — ${getMedDisplayName(viewBatchesMed)}`}
        subtitle={viewBatchesMed ? `${viewBatchesMed.category} · ${viewBatchesMed.sku}` : ''}
        maxWidth="760px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="batch-history-toolbar">
            <div className="batch-history-toolbar__tabs" role="tablist" aria-label="Batch history sections">
              <GlassButton
                size="sm"
                role="tab"
                aria-selected={batchesSubTab === 'BATCHES'}
                variant={batchesSubTab === 'BATCHES' ? 'primary' : 'ghost'}
                leftIcon={<Layers size={14} />}
                onClick={() => setBatchesSubTab('BATCHES')}
              >
                Batches ({medBatches.length})
              </GlassButton>
              <GlassButton
                size="sm"
                role="tab"
                aria-selected={batchesSubTab === 'HISTORY'}
                variant={batchesSubTab === 'HISTORY' ? 'primary' : 'ghost'}
                leftIcon={<History size={14} />}
                onClick={() => setBatchesSubTab('HISTORY')}
              >
                Stock History ({medLedger.length})
              </GlassButton>
            </div>
            <GlassButton
              size="sm"
              className="batch-history-toolbar__add"
              leftIcon={<PackagePlus size={14} />}
              onClick={() => {
                if (viewBatchesMed) openAddBatchModal(viewBatchesMed);
              }}
            >
              Add New Batch
            </GlassButton>
          </div>

          {batchesLoading ? (
            <ClinicLoadingAnimation
              variant="inline"
              label="Loading batch inventory"
            />
          ) : batchesSubTab === 'BATCHES' ? (
            !isMobile ? (
              <GlassTable
                columns={[
                  { key: 'batchNumber', header: 'Batch #' },
                  { key: 'remainingQuantity', header: 'Rem / Init', render: (b) => `${b.remainingQuantity} / ${b.initialQuantity}` },
                  { key: 'unitCost', header: 'Purchase Cost', render: (b) => `${Number(b.unitCost ?? 0).toFixed(2)} ETB` },
                  {
                    key: 'expiryDate',
                    header: 'Expiry Date',
                    render: (b) =>
                      b.isUnverified || !b.expiryDate ? (
                        <span style={{ color: 'var(--status-warning)', fontWeight: 700 }}>
                          Missing Expiry (Unverified)
                        </span>
                      ) : (
                        <span style={{ color: b.isExpired ? 'var(--status-danger)' : b.isNearExpiry ? 'var(--status-warning)' : 'inherit', fontWeight: 700 }}>
                          {formatBatchDate(b.expiryDate)} ({b.daysToExpiry}d)
                        </span>
                      ),
                  },
                  {
                    key: 'status',
                    header: 'Status & Action',
                    render: (b) => (
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className="glass-sidebar__badge">{b.isExpired && b.remainingQuantity > 0 ? 'EXPIRED' : b.status}</span>
                        <GlassButton
                          size="sm"
                          variant="primary"
                          leftIcon={<Pencil size={13} />}
                          data-testid={`med-edit-batch-btn-${b.batchNumber}`}
                          onClick={() => setEditBatchTarget(b)}
                        >
                          Edit Batch
                        </GlassButton>
                        {(b.isUnverified || b.status === 'UNVERIFIED') && (
                          <GlassButton size="sm" variant="secondary" onClick={() => openVerifyBatchModal(b._id, viewBatchesMed, b.batchNumber)}>
                            Verify Batch
                          </GlassButton>
                        )}
                      </div>
                    ),
                  },
                ]}
                rows={medBatches}
                rowKey="_id"
                emptyMessage="No batches recorded for this medicine yet."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {medBatches.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1rem' }}>
                    No batches recorded for this medicine yet.
                  </p>
                ) : (
                  medBatches.map((b) => (
                    <GlassCard key={b._id} style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.9rem' }}>{b.batchNumber}</strong>
                        <span className="glass-sidebar__badge">
                          {b.isExpired && b.remainingQuantity > 0 ? 'EXPIRED' : b.status}
                        </span>
                      </div>
                      <div className="catalog-mobile-metrics" style={{ fontSize: '0.8rem' }}>
                        <div><span style={{ color: 'var(--text-muted)' }}>Received / Rem: </span><strong>{b.initialQuantity} / {b.remainingQuantity}</strong></div>
                        <div><span style={{ color: 'var(--text-muted)' }}>Purchase Cost: </span><strong>{Number(b.unitCost ?? 0).toFixed(2)} ETB</strong></div>
                        <div style={{ gridColumn: '1 / -1' }}>
                          <span style={{ color: 'var(--text-muted)' }}>Expiry: </span>
                          <strong style={{ color: b.isExpired ? 'var(--status-danger)' : b.isUnverified || b.isNearExpiry ? 'var(--status-warning)' : 'inherit' }}>
                            {b.isUnverified || !b.expiryDate ? 'Missing Expiry (Unverified)' : `${formatBatchDate(b.expiryDate)} (${b.daysToExpiry}d)`}
                          </strong>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', paddingTop: '0.35rem', borderTop: '1px solid var(--glass-border)' }}>
                        <GlassButton
                          size="sm"
                          variant="primary"
                          leftIcon={<Pencil size={13} />}
                          style={{ flex: '1 1 auto' }}
                          data-testid={`med-edit-batch-btn-${b.batchNumber}`}
                          onClick={() => setEditBatchTarget(b)}
                        >
                          Edit Batch
                        </GlassButton>
                        {(b.isUnverified || b.status === 'UNVERIFIED') && (
                          <GlassButton
                            size="sm"
                            variant="secondary"
                            leftIcon={<ShieldCheck size={14} />}
                            style={{ flex: '1 1 auto' }}
                            onClick={() => openVerifyBatchModal(b._id, viewBatchesMed, b.batchNumber)}
                          >
                            Verify Batch
                          </GlassButton>
                        )}
                      </div>
                    </GlassCard>
                  ))
                )}
              </div>
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {medLedger.length === 0 ? (
                <p style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '1rem' }}>
                  No stock ledger transactions recorded yet.
                </p>
              ) : (
                medLedger.map((tx) => (
                  <div
                    key={tx._id}
                    className="glass-surface"
                    style={{ padding: '0.65rem 0.8rem', borderRadius: '0.65rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', fontSize: '0.82rem' }}
                  >
                    <div>
                      <strong>{tx.transactionType}</strong> · <code>{tx.transactionNumber}</code>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {tx.batchId?.batchNumber || '—'} · {new Date(tx.occurredAt).toLocaleString()}
                      </div>
                      {tx.reason && <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{tx.reason}</div>}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ color: tx.quantityChange >= 0 ? 'var(--status-success)' : 'var(--status-warning)' }}>
                        {tx.quantityChange >= 0 ? `+${tx.quantityChange}` : tx.quantityChange}
                      </strong>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                        Bal: {tx.newQuantity}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </GlassBottomSheet>

      {/* Edit Existing Batch & Expiry Modal */}
      <EditBatchModal
        isOpen={Boolean(editBatchTarget)}
        batch={editBatchTarget}
        medicineNameFallback={getMedDisplayName(viewBatchesMed)}
        suppliers={suppliers}
        onClose={() => setEditBatchTarget(null)}
        onSaved={async (updated) => {
          setFeedback({
            type: 'success',
            message: `Batch ${updated.batchNumber} expiry updated to ${formatBatchDate(updated.expiryDate)}.`,
          });
          if (viewBatchesMed?._id) {
            const refreshed = await storeService.listBatches({ medicineId: viewBatchesMed._id }).catch(() => []);
            setMedBatches(refreshed || []);
          }
          await loadData();
        }}
      />

      {/* Verify Batch & Expiry Modal (Centered) */}
      <GlassBottomSheet
        isOpen={Boolean(verifyBatchTarget)}
        onClose={() => setVerifyBatchTarget(null)}
        title={`Verify Batch & Expiry — ${verifyBatchTarget?.medicineName || ''}`}
        zIndex={125}
      >
        <form onSubmit={handleVerifyBatch} className="bmc-form">
          <GlassNotification
            type="warning"
            message={`Replacing unverified sample record (${verifyBatchTarget?.currentBatchNumber || 'UNVERIFIED'}). Enter actual manufacturer batch number and future expiry date to unlock dispensing.`}
          />
          <div className="catalog-grid-2">
            <GlassInput
              label="Actual Batch Number *"
              required
              placeholder="Enter manufacturer batch #"
              value={verifyForm.batchNumber}
              onChange={(e) => setVerifyForm((p) => ({ ...p, batchNumber: e.target.value }))}
            />
            <GlassInput
              type="date"
              label="Actual Expiry Date *"
              required
              value={verifyForm.expiryDate}
              onChange={(e) => setVerifyForm((p) => ({ ...p, expiryDate: e.target.value }))}
            />
          </div>
          <div className="catalog-grid-3">
            <GlassInput
              type="date"
              label="Manufacture Date"
              value={verifyForm.manufactureDate}
              onChange={(e) => setVerifyForm((p) => ({ ...p, manufactureDate: e.target.value }))}
            />
            <GlassInput
              type="number"
              step="0.01"
              min="0"
              label="Purchase Cost (ETB)"
              value={verifyForm.purchaseCost}
              onChange={(e) => setVerifyForm((p) => ({ ...p, purchaseCost: e.target.value }))}
            />
            <GlassInput
              type="number"
              step="0.01"
              min="0"
              label="Selling Price (ETB)"
              value={verifyForm.sellingPrice}
              onChange={(e) => setVerifyForm((p) => ({ ...p, sellingPrice: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setVerifyBatchTarget(null)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" leftIcon={<ShieldCheck size={15} />}>
              Verify &amp; Activate Batch
            </GlassButton>
          </div>
        </form>
      </GlassBottomSheet>

      {/* Category CRUD Manager Sheet */}
      <GlassBottomSheet
        isOpen={catManagerOpen}
        onClose={() => {
          setCatManagerOpen(false);
          setReassignSource(null);
        }}
        title="Manage Pharmacy Categories"
        maxWidth="680px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <form onSubmit={handleSaveCategory} className="bmc-form" style={{ gap: '0.55rem' }}>
            <div className="catalog-grid-2">
              <GlassInput label="Code *" required value={catForm.code} onChange={(e) => setCatForm((p) => ({ ...p, code: e.target.value }))} />
              <GlassInput label="Category Name (EN) *" required value={catForm.nameEn} onChange={(e) => setCatForm((p) => ({ ...p, nameEn: e.target.value }))} />
            </div>
            <div className="catalog-grid-2">
              <GlassInput label="Category Name (AM)" value={catForm.nameAm} onChange={(e) => setCatForm((p) => ({ ...p, nameAm: e.target.value }))} />
              <GlassInput label="Description" value={catForm.description} onChange={(e) => setCatForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              {editingCat && (
                <GlassButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingCat(null);
                    setCatForm({ code: '', nameEn: '', nameAm: '', description: '', isActive: true });
                  }}
                >
                  Clear Edit
                </GlassButton>
              )}
              <GlassButton type="submit" size="sm">
                {editingCat ? 'Save Category Changes' : 'Add Category'}
              </GlassButton>
            </div>
          </form>

          {reassignSource && (
            <form
              onSubmit={handleReassignCategory}
              className="glass-surface"
              style={{ padding: '0.75rem', borderRadius: '0.65rem', display: 'flex', flexDirection: 'column', gap: '0.6rem', border: '1px solid var(--status-info)' }}
            >
              <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                Move all medicines from &ldquo;{reassignSource.nameEn}&rdquo; ({reassignSource.medicineCount || 0}) to:
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <GlassSelect
                  aria-label="Target category"
                  value={reassignTargetId}
                  onChange={(e) => setReassignTargetId(e.target.value)}
                  options={categories
                    .filter((c) => c._id !== reassignSource._id && c.isActive !== false)
                    .map((c) => ({ value: c._id, label: `${c.nameEn} (${c.medicineCount || 0})` }))}
                />
                <GlassButton type="submit" size="sm" leftIcon={<ArrowRightLeft size={13} />}>
                  Move Medicines
                </GlassButton>
                <GlassButton type="button" size="sm" variant="ghost" onClick={() => setReassignSource(null)}>
                  Cancel
                </GlassButton>
              </div>
            </form>
          )}

          <GlassInput
            placeholder="Search categories by name or code..."
            value={catSearch}
            onChange={(e) => setCatSearch(e.target.value)}
            leftIcon={<Search size={14} />}
          />

          <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            {categories
              .filter((cat) => {
                if (!catSearch.trim()) return true;
                const needle = catSearch.trim().toLowerCase();
                return (
                  cat.nameEn?.toLowerCase().includes(needle) ||
                  cat.code?.toLowerCase().includes(needle) ||
                  cat.description?.toLowerCase().includes(needle)
                );
              })
              .map((cat) => {
                const count = cat.medicineCount ?? 0;
                const otherActive = categories.filter((c) => c._id !== cat._id && c.isActive !== false);
                return (
                  <div
                    key={cat._id}
                    className="glass-surface"
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: '0.6rem', gap: '0.5rem', flexWrap: 'wrap' }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem', display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>{cat.nameEn}</span>
                        <code style={{ fontSize: '0.74rem' }}>({cat.code})</code>
                        <span className="glass-sidebar__badge">{count} med{count === 1 ? '' : 's'}</span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                        {cat.isActive === false ? 'INACTIVE' : 'ACTIVE'}
                        {cat.nameAm ? ` · ${cat.nameAm}` : ''}
                        {cat.description ? ` · ${cat.description}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <GlassButton
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingCat(cat);
                          setCatForm({
                            code: cat.code,
                            nameEn: cat.nameEn,
                            nameAm: cat.nameAm || '',
                            description: cat.description || '',
                            isActive: cat.isActive !== false,
                          });
                        }}
                      >
                        Edit
                      </GlassButton>
                      {count > 0 && otherActive.length > 0 && (
                        <GlassButton
                          size="sm"
                          variant="secondary"
                          leftIcon={<ArrowRightLeft size={12} />}
                          onClick={() => {
                            setReassignSource(cat);
                            setReassignTargetId(otherActive[0]._id);
                          }}
                        >
                          Reassign
                        </GlassButton>
                      )}
                      <GlassButton
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setConfirmAction({
                            title: cat.isActive === false ? 'Activate Category?' : 'Deactivate Category?',
                            message: `${cat.isActive === false ? 'Activate' : 'Deactivate'} category "${cat.nameEn}" (${count} medicine(s))?`,
                            confirmLabel: cat.isActive === false ? 'Activate' : 'Deactivate',
                            variant: cat.isActive === false ? 'primary' : 'danger',
                            onConfirm: () => handleToggleCategoryActive(cat),
                          })
                        }
                      >
                        {cat.isActive === false ? 'Activate' : 'Deactivate'}
                      </GlassButton>
                      <GlassButton
                        size="sm"
                        variant="danger"
                        disabled={count > 0}
                        title={count > 0 ? 'Reassign or remove medicines before deleting this category' : 'Delete empty category'}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Delete Empty Category?',
                            message: `Permanently delete unused category "${cat.nameEn}"?`,
                            confirmLabel: 'Delete Category',
                            variant: 'danger',
                            onConfirm: () => handleDeleteCategory(cat),
                          })
                        }
                      >
                        Delete
                      </GlassButton>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </GlassBottomSheet>

      {/* Reusable Safety Confirmation Modal */}
      <GlassModal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title || 'Confirm Action'}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ margin: 0, fontSize: '0.92rem' }}>{confirmAction?.message}</p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <GlassButton type="button" variant="ghost" onClick={() => setConfirmAction(null)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton
              type="button"
              variant={confirmAction?.variant || 'primary'}
              onClick={async () => {
                const action = confirmAction?.onConfirm;
                setConfirmAction(null);
                if (action) await action();
              }}
            >
              {confirmAction?.confirmLabel || 'Confirm'}
            </GlassButton>
          </div>
        </div>
      </GlassModal>
    </PageContent>
  );
}
