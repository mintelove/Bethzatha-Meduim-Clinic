/**
 * Admin Settings — Clinic Admission & Bed Assignment Management Panel
 * Complete room, bed, and 3-tier pricing configuration (Bed -> Room -> Global Default).
 * Responsive across 320px, 360px, 390px, 414px, 768px, and desktop viewports.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Wrench,
  Power,
  DollarSign,
  ShieldCheck,
  Search,
  ExternalLink,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassModal,
  GlassNotification,
} from '../glass';
import { ClinicLoadingAnimation } from '../common/ClinicLoadingAnimation';
import { admissionService } from '../../services/admission.service';

const ROOM_TYPE_OPTIONS = [
  { value: 'GENERAL', label: 'General Ward' },
  { value: 'OBSERVATION', label: 'Observation Room' },
  { value: 'PRIVATE', label: 'Private Room' },
  { value: 'SEMI_PRIVATE', label: 'Semi-Private Room' },
  { value: 'EMERGENCY', label: 'Emergency Room' },
  { value: 'MATERNITY', label: 'Maternity Room' },
  { value: 'PEDIATRIC', label: 'Pediatric Room' },
  { value: 'ISOLATION', label: 'Isolation Room' },
];

const ROOM_STATUS_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'INACTIVE', label: 'Inactive (Disabled)' },
];

const BED_STATUS_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'RESERVED', label: 'Reserved' },
  { value: 'MAINTENANCE', label: 'Under Maintenance' },
];

const statusBadgeStyle = (status) => {
  switch (status) {
    case 'AVAILABLE':
      return { background: 'var(--status-success-bg)', color: 'var(--status-success)' };
    case 'OCCUPIED':
      return { background: 'rgba(239, 68, 68, 0.16)', color: '#f87171' };
    case 'MAINTENANCE':
    case 'RESERVED':
      return { background: 'var(--status-warning-bg)', color: 'var(--status-warning)' };
    case 'INACTIVE':
    default:
      return { background: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-muted)' };
  }
};

const priceSourceBadge = (source) => {
  if (source === 'BED') {
    return { label: 'Bed Price', style: { background: 'rgba(139, 92, 246, 0.18)', color: '#c4b5fd' } };
  }
  if (source === 'ROOM') {
    return { label: 'Room Price', style: { background: 'rgba(6, 182, 212, 0.18)', color: '#67e8f9' } };
  }
  return { label: 'Global Default', style: { background: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-secondary)' } };
};

export default function BedAdmissionSettingsPanel() {
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [roomsData, setRoomsData] = useState({
    rooms: [],
    summary: {
      totalRooms: 0,
      activeRooms: 0,
      totalBeds: 0,
      availableBeds: 0,
      occupiedBeds: 0,
      reservedBeds: 0,
      maintenanceBeds: 0,
    },
    pricing: { dailyBedPrice: 400, lateGraceMinutes: 60, currency: 'ETB' },
  });
  const [overview, setOverview] = useState(null);

  // Global pricing form
  const [globalDailyPrice, setGlobalDailyPrice] = useState('400');
  const [globalGraceMins, setGlobalGraceMins] = useState('60');

  // Filter state
  const [roomSearch, setRoomSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  // Create / Edit Room modal
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [roomForm, setRoomForm] = useState({
    roomNumber: '',
    name: '',
    wardType: 'GENERAL',
    floor: 'Ground Floor',
    dailyPrice: '',
    roomStatus: 'AVAILABLE',
    initialBedsCount: '2',
    addBedsCount: '0',
    description: '',
  });

  // Create / Edit Bed modal
  const [bedModalOpen, setBedModalOpen] = useState(false);
  const [editingBed, setEditingBed] = useState(null);
  const [bedTargetRoom, setBedTargetRoom] = useState(null);
  const [bedForm, setBedForm] = useState({
    bedNumber: '',
    dailyPrice: '',
    status: 'AVAILABLE',
    isActive: true,
    notes: '',
  });

  // Safe Delete Confirmation modal
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'room'|'bed', item }

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rData, ovData] = await Promise.all([
        admissionService.listRoomsAndBeds({ includeInactive: true }),
        admissionService.getOverview().catch(() => null),
      ]);
      setRoomsData(rData);
      if (ovData) setOverview(ovData);
      if (rData?.pricing) {
        setGlobalDailyPrice(String(rData.pricing.dailyBedPrice ?? 400));
        setGlobalGraceMins(String(rData.pricing.lateGraceMinutes ?? 60));
      }
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load clinic admission & bed settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const currency = roomsData.pricing?.currency || 'ETB';

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return (roomsData.rooms || []).filter((room) => {
      if (!showInactive && (!room.isActive || room.roomStatus === 'INACTIVE')) return false;
      if (!q) return true;
      return (
        String(room.roomNumber || '').toLowerCase().includes(q) ||
        String(room.name || '').toLowerCase().includes(q) ||
        String(room.wardType || '').toLowerCase().includes(q) ||
        (room.beds || []).some(
          (b) =>
            String(b.bedNumber || '').toLowerCase().includes(q) ||
            String(b.code || '').toLowerCase().includes(q)
        )
      );
    });
  }, [roomsData.rooms, roomSearch, showInactive]);

  const handleSaveGlobalPricing = async (e) => {
    e.preventDefault();
    const numPrice = Number(globalDailyPrice);
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      setFeedback({ type: 'danger', message: 'Enter a valid non-negative global daily bed price.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await admissionService.updatePricingSettings({
        dailyBedPrice: numPrice,
        lateGraceMinutes: Number(globalGraceMins || 60),
      });
      await loadAll();
      setFeedback({
        type: 'success',
        message: `Global daily bed admission price saved (${numPrice.toFixed(2)} ${currency}/day). Applies to future admissions only; existing admissions preserve their snapshotted rate.`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to update global pricing.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openCreateRoom = () => {
    setEditingRoom(null);
    setRoomForm({
      roomNumber: '',
      name: '',
      wardType: 'GENERAL',
      floor: 'Ground Floor',
      dailyPrice: '',
      roomStatus: 'AVAILABLE',
      initialBedsCount: '2',
      addBedsCount: '0',
      description: '',
    });
    setRoomModalOpen(true);
  };

  const openEditRoom = (room) => {
    setEditingRoom(room);
    setRoomForm({
      roomNumber: room.roomNumber || '',
      name: room.name || '',
      wardType: room.wardType || 'GENERAL',
      floor: room.floor || 'Ground Floor',
      dailyPrice: room.dailyPrice !== null && room.dailyPrice !== undefined ? String(room.dailyPrice) : '',
      roomStatus: room.roomStatus === 'OCCUPIED' ? 'AVAILABLE' : room.roomStatus || (room.isActive ? 'AVAILABLE' : 'INACTIVE'),
      initialBedsCount: '0',
      addBedsCount: '0',
      description: room.description || '',
    });
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e) => {
    e.preventDefault();
    if (!roomForm.roomNumber.trim() || !roomForm.name.trim()) {
      setFeedback({ type: 'danger', message: 'Room number and room name are required.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const parsedPrice = roomForm.dailyPrice === '' ? null : Number(roomForm.dailyPrice);
      if (editingRoom) {
        await admissionService.updateRoom(editingRoom._id, {
          roomNumber: roomForm.roomNumber.trim(),
          name: roomForm.name.trim(),
          wardType: roomForm.wardType,
          floor: roomForm.floor.trim() || 'Ground Floor',
          dailyPrice: parsedPrice,
          roomStatus: roomForm.roomStatus,
          description: roomForm.description.trim(),
          addBedsCount: Number(roomForm.addBedsCount || 0),
        });
        setFeedback({ type: 'success', message: `Room ${roomForm.roomNumber.toUpperCase()} updated.` });
      } else {
        await admissionService.createRoom({
          roomNumber: roomForm.roomNumber.trim(),
          name: roomForm.name.trim(),
          wardType: roomForm.wardType,
          floor: roomForm.floor.trim() || 'Ground Floor',
          dailyPrice: parsedPrice,
          roomStatus: roomForm.roomStatus,
          initialBedsCount: Number(roomForm.initialBedsCount || 0),
          description: roomForm.description.trim(),
        });
        setFeedback({
          type: 'success',
          message: `Room ${roomForm.roomNumber.toUpperCase()} created with ${roomForm.initialBedsCount || 0} auto-generated bed(s).`,
        });
      }
      setRoomModalOpen(false);
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save room.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRoomActive = async (room) => {
    setSaving(true);
    setFeedback(null);
    try {
      const nextActive = !room.isActive || room.roomStatus === 'INACTIVE';
      await admissionService.updateRoom(room._id, {
        isActive: nextActive,
        roomStatus: nextActive ? 'AVAILABLE' : 'INACTIVE',
      });
      await loadAll();
      setFeedback({
        type: 'success',
        message: `Room ${room.roomNumber} ${nextActive ? 'reactivated' : 'disabled'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to update room status.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openCreateBed = (room) => {
    setEditingBed(null);
    setBedTargetRoom(room);
    const nextNum = `B${(room.beds || []).length + 1}`;
    setBedForm({
      bedNumber: nextNum,
      dailyPrice: '',
      status: 'AVAILABLE',
      isActive: true,
      notes: '',
    });
    setBedModalOpen(true);
  };

  const openEditBed = (room, bed) => {
    setEditingBed(bed);
    setBedTargetRoom(room);
    setBedForm({
      bedNumber: bed.bedNumber || '',
      dailyPrice: bed.dailyPrice !== null && bed.dailyPrice !== undefined ? String(bed.dailyPrice) : '',
      status: bed.status === 'OCCUPIED' ? 'AVAILABLE' : bed.status || 'AVAILABLE',
      isActive: bed.isActive !== false,
      notes: bed.notes || '',
    });
    setBedModalOpen(true);
  };

  const handleSaveBed = async (e) => {
    e.preventDefault();
    if (!bedForm.bedNumber.trim()) {
      setFeedback({ type: 'danger', message: 'Bed number is required.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const parsedPrice = bedForm.dailyPrice === '' ? null : Number(bedForm.dailyPrice);
      if (editingBed) {
        const payload = {
          bedNumber: bedForm.bedNumber.trim(),
          dailyPrice: parsedPrice,
          notes: bedForm.notes.trim(),
        };
        if (editingBed.status !== 'OCCUPIED') {
          payload.status = bedForm.status;
          payload.isActive = Boolean(bedForm.isActive);
        }
        await admissionService.updateBed(editingBed._id, payload);
        setFeedback({ type: 'success', message: `Bed ${bedForm.bedNumber.toUpperCase()} updated.` });
      } else {
        await admissionService.createBed({
          roomId: bedTargetRoom._id,
          bedNumber: bedForm.bedNumber.trim(),
          dailyPrice: parsedPrice,
          status: bedForm.status,
          notes: bedForm.notes.trim(),
        });
        setFeedback({
          type: 'success',
          message: `Bed ${bedTargetRoom.roomNumber}-${bedForm.bedNumber.toUpperCase()} added.`,
        });
      }
      setBedModalOpen(false);
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to save bed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggleMaintenance = async (bed) => {
    if (bed.status === 'OCCUPIED') return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextStatus = bed.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE';
      await admissionService.updateBed(bed._id, { status: nextStatus });
      await loadAll();
      setFeedback({
        type: 'success',
        message: `Bed ${bed.code} marked as ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to change bed maintenance status.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmSafeDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (deleteTarget.type === 'room') {
        await admissionService.deleteRoom(deleteTarget.item._id);
        setFeedback({ type: 'success', message: `Room ${deleteTarget.item.roomNumber} deleted safely.` });
      } else {
        await admissionService.deleteBed(deleteTarget.item._id);
        setFeedback({ type: 'success', message: `Bed ${deleteTarget.item.code} deleted safely.` });
      }
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'warning',
        message: err.response?.data?.message || 'Unsafe deletion blocked. Deactivate instead to preserve history.',
      });
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  if (loading && roomsData.rooms.length === 0) {
    return (
      <GlassPanel>
        <ClinicLoadingAnimation variant="inline" label="Loading Clinic Admission & Bed Settings" />
      </GlassPanel>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }} data-testid="admin-bed-admission-settings">
      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {/* Compact Live KPI Strip */}
      <div className="adm-kpi-grid">
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Total Rooms</span>
          <span className="adm-metric-box__value">
            {overview?.totalRooms ?? roomsData.summary?.totalRooms ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Total Beds</span>
          <span className="adm-metric-box__value">
            {overview?.totalBeds ?? roomsData.summary?.totalBeds ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Available Beds</span>
          <span className="adm-metric-box__value" style={{ color: 'var(--status-success)' }}>
            {overview?.availableBeds ?? roomsData.summary?.availableBeds ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Occupied Beds</span>
          <span className="adm-metric-box__value" style={{ color: '#f87171' }}>
            {overview?.occupiedBeds ?? roomsData.summary?.occupiedBeds ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Maintenance</span>
          <span className="adm-metric-box__value" style={{ color: 'var(--status-warning)' }}>
            {overview?.maintenanceBeds ?? roomsData.summary?.maintenanceBeds ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Active Admissions</span>
          <span className="adm-metric-box__value" style={{ color: 'var(--accent-primary)' }}>
            {overview?.activeAdmissions ?? 0}
          </span>
        </div>
        <div className="adm-metric-box">
          <span className="adm-metric-box__label">Pending Bed Payments</span>
          <span className="adm-metric-box__value" style={{ color: 'var(--status-warning)' }}>
            {overview?.pendingAdmissionPayments ?? 0}
            {overview?.pendingAdmissionBalance > 0
              ? ` (${Number(overview.pendingAdmissionBalance).toFixed(0)} ${currency})`
              : ''}
          </span>
        </div>
      </div>

      {/* Section 1: Global Daily Pricing & Priority Rules */}
      <GlassPanel elevated>
        <form onSubmit={handleSaveGlobalPricing} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
                <DollarSign size={17} style={{ color: 'var(--accent-primary)' }} />
                Global Daily Admission Pricing &amp; Priority Rules
              </h3>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                Pricing Priority: <strong>1. Bed-Specific Price</strong> → <strong>2. Room-Specific Price</strong> → <strong>3. Global Default Price</strong>. Existing admissions always keep their original agreed daily price.
              </p>
            </div>
            <GlassButton
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<ExternalLink size={13} />}
              onClick={() => navigate('/admin/admissions')}
            >
              Open Admissions Tracker
            </GlassButton>
          </div>

          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassInput
              type="number"
              min="0"
              step="0.01"
              label={`Global Default Daily Bed Price (${currency}/day) *`}
              value={globalDailyPrice}
              onChange={(e) => setGlobalDailyPrice(e.target.value)}
            />
            <GlassInput
              type="number"
              min="0"
              max="720"
              step="1"
              label="Late-Discharge Grace Window (Minutes)"
              value={globalGraceMins}
              onChange={(e) => setGlobalGraceMins(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <ShieldCheck size={14} style={{ color: 'var(--status-success)' }} />
              All price &amp; room changes are audited and restricted to authorized administrators.
            </span>
            <GlassButton type="submit" size="sm" loading={saving} leftIcon={<Save size={14} />}>
              Save Global Pricing
            </GlassButton>
          </div>
        </form>
      </GlassPanel>

      {/* Section 2: Room & Bed Management */}
      <GlassPanel elevated>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.8rem' }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.45rem', margin: 0 }}>
              <Building2 size={17} style={{ color: 'var(--accent-primary)' }} />
              Clinic Rooms &amp; Beds ({filteredRooms.length})
            </h3>
            <p style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
              Create rooms, auto-generate bed numbers, set room or bed daily prices, toggle maintenance, and safely deactivate or delete unused rooms/beds.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <GlassButton type="button" size="sm" variant="secondary" leftIcon={<RefreshCw size={13} />} onClick={loadAll}>
              Refresh
            </GlassButton>
            <GlassButton type="button" size="sm" leftIcon={<Plus size={14} />} onClick={openCreateRoom}>
              Add New Room
            </GlassButton>
          </div>
        </div>

        {/* Search & Inactive Toggle */}
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          <div style={{ flex: '1 1 220px', maxWidth: '380px' }}>
            <GlassInput
              placeholder="Search room number, name, type, or bed..."
              value={roomSearch}
              onChange={(e) => setRoomSearch(e.target.value)}
              leftIcon={<Search size={14} />}
            />
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            <span>Show Inactive Rooms</span>
          </label>
        </div>

        {/* Room Cards */}
        {filteredRooms.length === 0 ? (
          <div style={{ padding: '1.25rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.86rem' }}>
            No rooms match your filter. Click <strong>Add New Room</strong> to configure admission rooms and beds.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {filteredRooms.map((room) => {
              const roomPriceBadge = priceSourceBadge(room.priceSource);
              const isInactive = !room.isActive || room.roomStatus === 'INACTIVE';
              return (
                <GlassCard
                  key={room._id}
                  style={{
                    padding: '0.85rem 0.95rem',
                    opacity: isInactive ? 0.72 : 1,
                    borderLeft: `4px solid ${
                      isInactive
                        ? 'var(--text-muted)'
                        : room.roomStatus === 'MAINTENANCE'
                          ? 'var(--status-warning)'
                          : room.occupiedBedsCount > 0
                            ? '#06b6d4'
                            : 'var(--status-success)'
                    }`,
                  }}
                >
                  {/* Room Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.65rem' }}>
                    <div style={{ minWidth: 0, flex: '1 1 220px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.96rem' }}>
                          {room.roomNumber} — {room.name}
                        </strong>
                        <span className="glass-sidebar__badge" style={{ fontSize: '0.68rem' }}>
                          {room.wardType}
                        </span>
                        <span className="glass-sidebar__badge" style={{ ...statusBadgeStyle(room.roomStatus), fontSize: '0.68rem' }}>
                          {room.roomStatus}
                        </span>
                        <span className="glass-sidebar__badge" style={{ ...roomPriceBadge.style, fontSize: '0.68rem' }}>
                          {Number(room.effectiveRoomPrice ?? roomsData.pricing?.dailyBedPrice ?? 400).toFixed(0)} {currency}/day · {roomPriceBadge.label}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                        {room.floor || 'Ground Floor'} · Beds: <strong>{room.totalBedsCount ?? (room.beds || []).length}</strong> ({room.availableBedsCount ?? 0} available, {room.occupiedBedsCount ?? 0} occupied)
                        {room.description ? ` · ${room.description}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.38rem', flexWrap: 'wrap' }}>
                      <GlassButton type="button" size="sm" variant="secondary" leftIcon={<Plus size={13} />} onClick={() => openCreateBed(room)}>
                        Add Bed
                      </GlassButton>
                      <GlassButton type="button" size="sm" variant="secondary" leftIcon={<Edit3 size={13} />} onClick={() => openEditRoom(room)}>
                        Edit Room
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        leftIcon={<Power size={13} />}
                        disabled={saving || room.occupiedBedsCount > 0}
                        onClick={() => handleToggleRoomActive(room)}
                      >
                        {isInactive ? 'Enable' : 'Disable'}
                      </GlassButton>
                      <GlassButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        leftIcon={<Trash2 size={13} />}
                        disabled={saving || room.occupiedBedsCount > 0}
                        onClick={() => setDeleteTarget({ type: 'room', item: room })}
                      >
                        Delete
                      </GlassButton>
                    </div>
                  </div>

                  {/* Responsive Beds Grid */}
                  {(room.beds || []).length === 0 ? (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '0.45rem 0' }}>
                      No beds configured in this room yet. Click <strong>Add Bed</strong> to add beds.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '0.55rem' }}>
                      {(room.beds || []).map((bed) => {
                        const pBadge = priceSourceBadge(bed.priceSource);
                        const isOcc = bed.status === 'OCCUPIED';
                        const bedInactive = bed.isActive === false;
                        return (
                          <div
                            key={bed._id}
                            className="glass-surface"
                            style={{
                              padding: '0.62rem 0.72rem',
                              borderRadius: '11px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.4rem',
                              opacity: bedInactive ? 0.65 : 1,
                              border: isOcc ? '1px solid rgba(239, 68, 68, 0.35)' : undefined,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 800, fontSize: '0.84rem' }}>
                                <BedDouble size={14} style={{ color: 'var(--accent-primary)' }} />
                                <span>{bed.bedNumber}</span>
                                <code style={{ fontSize: '0.72rem', opacity: 0.8 }}>{bed.code}</code>
                              </span>
                              <span
                                className="glass-sidebar__badge"
                                style={{
                                  ...statusBadgeStyle(bedInactive ? 'INACTIVE' : bed.status),
                                  fontSize: '0.66rem',
                                }}
                              >
                                {bedInactive ? 'INACTIVE' : bed.status}
                              </span>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', fontSize: '0.78rem' }}>
                              <strong>
                                {Number(bed.effectiveDailyPrice ?? room.effectiveRoomPrice ?? 400).toFixed(2)} {currency}/day
                              </strong>
                              <span className="glass-sidebar__badge" style={{ ...pBadge.style, fontSize: '0.64rem' }}>
                                {pBadge.label}
                              </span>
                            </div>

                            {isOcc && bed.currentAdmissionId?.patientId && (
                              <div style={{ fontSize: '0.73rem', color: '#fca5a5' }}>
                                Patient: <strong>{bed.currentAdmissionId.patientId.fullName}</strong> ({bed.currentAdmissionId.admissionNumber})
                              </div>
                            )}

                            {bed.notes && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                                {bed.notes}
                              </div>
                            )}

                            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.15rem' }}>
                              <GlassButton
                                type="button"
                                size="sm"
                                variant="secondary"
                                leftIcon={<Edit3 size={12} />}
                                onClick={() => openEditBed(room, bed)}
                              >
                                Edit
                              </GlassButton>
                              {!isOcc && !bedInactive && (
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  leftIcon={bed.status === 'MAINTENANCE' ? <CheckCircle2 size={12} /> : <Wrench size={12} />}
                                  disabled={saving}
                                  onClick={() => handleQuickToggleMaintenance(bed)}
                                >
                                  {bed.status === 'MAINTENANCE' ? 'Available' : 'Maintenance'}
                                </GlassButton>
                              )}
                              {!isOcc && (
                                <GlassButton
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  leftIcon={<Trash2 size={12} />}
                                  disabled={saving}
                                  onClick={() => setDeleteTarget({ type: 'bed', item: bed })}
                                >
                                  Delete
                                </GlassButton>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </GlassCard>
              );
            })}
          </div>
        )}
      </GlassPanel>

      {/* Create / Edit Room Modal */}
      <GlassModal
        isOpen={roomModalOpen}
        onClose={() => setRoomModalOpen(false)}
        title={editingRoom ? `Edit Room — ${editingRoom.roomNumber}` : 'Create New Admission Room'}
        footer={
          <>
            <GlassButton type="button" variant="ghost" onClick={() => setRoomModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" form="bed-room-form" loading={saving} leftIcon={<Save size={14} />}>
              {editingRoom ? 'Save Room Changes' : 'Create Room & Generate Beds'}
            </GlassButton>
          </>
        }
      >
        <form id="bed-room-form" onSubmit={handleSaveRoom} className="bmc-form">
          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassInput
              label="Room Number *"
              required
              placeholder="e.g. R104 or ROOM-01"
              value={roomForm.roomNumber}
              onChange={(e) => setRoomForm((p) => ({ ...p, roomNumber: e.target.value }))}
            />
            <GlassInput
              label="Room Name *"
              required
              placeholder="e.g. Private Admission Room 04"
              value={roomForm.name}
              onChange={(e) => setRoomForm((p) => ({ ...p, name: e.target.value }))}
            />
          </div>

          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassSelect
              label="Room Type"
              value={roomForm.wardType}
              onChange={(e) => setRoomForm((p) => ({ ...p, wardType: e.target.value }))}
              options={ROOM_TYPE_OPTIONS}
            />
            <GlassSelect
              label="Room Status"
              value={roomForm.roomStatus}
              onChange={(e) => setRoomForm((p) => ({ ...p, roomStatus: e.target.value }))}
              options={ROOM_STATUS_OPTIONS}
            />
          </div>

          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassInput
              type="number"
              min="0"
              step="0.01"
              label={`Room Daily Price (${currency}, blank = Global ${globalDailyPrice})`}
              placeholder={`Leave blank to use Global (${globalDailyPrice} ${currency})`}
              value={roomForm.dailyPrice}
              onChange={(e) => setRoomForm((p) => ({ ...p, dailyPrice: e.target.value }))}
            />
            <GlassInput
              label="Floor / Location"
              placeholder="Ground Floor / 1st Floor"
              value={roomForm.floor}
              onChange={(e) => setRoomForm((p) => ({ ...p, floor: e.target.value }))}
            />
          </div>

          {!editingRoom ? (
            <GlassInput
              type="number"
              min="0"
              max="30"
              label="Number of Beds to Auto-Generate"
              value={roomForm.initialBedsCount}
              onChange={(e) => setRoomForm((p) => ({ ...p, initialBedsCount: e.target.value }))}
            />
          ) : (
            <GlassInput
              type="number"
              min="0"
              max="30"
              label="Add Additional Auto-Generated Beds (Optional)"
              value={roomForm.addBedsCount}
              onChange={(e) => setRoomForm((p) => ({ ...p, addBedsCount: e.target.value }))}
            />
          )}

          <GlassInput
            label="Optional Description"
            placeholder="Room amenities, oxygen supply, or clinical notes..."
            value={roomForm.description}
            onChange={(e) => setRoomForm((p) => ({ ...p, description: e.target.value }))}
          />
        </form>
      </GlassModal>

      {/* Create / Edit Bed Modal */}
      <GlassModal
        isOpen={bedModalOpen}
        onClose={() => setBedModalOpen(false)}
        title={
          editingBed
            ? `Edit Bed — ${editingBed.code}`
            : `Add Bed to Room ${bedTargetRoom?.roomNumber || ''}`
        }
        footer={
          <>
            <GlassButton type="button" variant="ghost" onClick={() => setBedModalOpen(false)}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" form="bed-item-form" loading={saving} leftIcon={<Save size={14} />}>
              {editingBed ? 'Save Bed Changes' : 'Create Bed'}
            </GlassButton>
          </>
        }
      >
        <form id="bed-item-form" onSubmit={handleSaveBed} className="bmc-form">
          <div className="bmc-form-grid bmc-form-grid--2">
            <GlassInput
              label="Bed Number *"
              required
              placeholder="e.g. B1, B02"
              value={bedForm.bedNumber}
              onChange={(e) => setBedForm((p) => ({ ...p, bedNumber: e.target.value }))}
            />
            <GlassInput
              type="number"
              min="0"
              step="0.01"
              label={`Bed Price Override (${currency}, blank = inherit Room/Global)`}
              placeholder={`Inherit (${bedTargetRoom?.effectiveRoomPrice ?? globalDailyPrice} ${currency})`}
              value={bedForm.dailyPrice}
              onChange={(e) => setBedForm((p) => ({ ...p, dailyPrice: e.target.value }))}
            />
          </div>

          {editingBed?.status === 'OCCUPIED' ? (
            <GlassNotification
              type="info"
              message="This bed is currently occupied. You can adjust its future price override or notes (existing patient admission keeps its original rate), but status cannot be changed until discharge."
            />
          ) : (
            <div className="bmc-form-grid bmc-form-grid--2">
              <GlassSelect
                label="Bed Status"
                value={bedForm.status}
                onChange={(e) => setBedForm((p) => ({ ...p, status: e.target.value }))}
                options={BED_STATUS_OPTIONS}
              />
              {editingBed && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', paddingTop: '1.35rem', fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(bedForm.isActive)}
                    onChange={(e) => setBedForm((p) => ({ ...p, isActive: e.target.checked }))}
                  />
                  <span>Bed Active (Assignable)</span>
                </label>
              )}
            </div>
          )}

          <GlassInput
            label="Bed Notes (Optional)"
            placeholder="e.g. Near window, pediatric rails, oxygen port..."
            value={bedForm.notes}
            onChange={(e) => setBedForm((p) => ({ ...p, notes: e.target.value }))}
          />
        </form>
      </GlassModal>

      {/* Safe Delete Confirmation Modal */}
      <GlassModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Confirm Safe Delete — ${deleteTarget?.type === 'room' ? deleteTarget?.item?.roomNumber : deleteTarget?.item?.code}`}
        footer={
          <>
            <GlassButton type="button" variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </GlassButton>
            <GlassButton type="button" variant="danger" loading={saving} leftIcon={<Trash2 size={14} />} onClick={handleConfirmSafeDelete}>
              Delete Permanently
            </GlassButton>
          </>
        }
      >
        <GlassNotification
          type="warning"
          message={
            deleteTarget?.type === 'room'
              ? `Deleting Room ${deleteTarget?.item?.roomNumber} is only permitted if it has zero active or historical patient admissions. If admissions exist, deletion will be blocked automatically and you can disable the room instead.`
              : `Deleting Bed ${deleteTarget?.item?.code} is only permitted if it has zero active or historical admissions. Otherwise disable or mark under maintenance instead.`
          }
        />
      </GlassModal>
    </div>
  );
}
