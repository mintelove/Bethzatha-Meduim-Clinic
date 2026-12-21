import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  UserPlus,
  Search,
  Edit3,
  KeyRound,
  Eye,
  Power,
  Copy,
  Check,
  Shield,
} from 'lucide-react';
import {
  GlassPanel,
  GlassCard,
  GlassButton,
  GlassInput,
  GlassSelect,
  GlassTable,
  GlassModal,
  GlassNotification,
} from '../../components/glass';
import { userService } from '../../services/user.service';
import { useAuth } from '../../context/AuthContext';
import PageHeader from '../../components/layout/PageHeader';
import PageContent from '../../components/layout/PageContent';

const ROLE_OPTIONS = [
  'SYSTEM_ADMIN',
  'OPD_DOCTOR',
  'LABORATORY',
  'RECEPTIONIST',
];

const formatDate = (iso, neverLabel) => {
  if (!iso) return neverLabel;
  return new Date(iso).toLocaleString();
};

export default function UserManagementPage() {
  const { t } = useTranslation();
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState({ totalAll: 0, activeCount: 0, inactiveCount: 0 });
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [detailsData, setDetailsData] = useState(null);

  // Form states
  const [createForm, setCreateForm] = useState({
    username: '',
    displayName: '',
    role: 'OPD_DOCTOR',
    department: '',
    initialPassword: '',
    isActive: true,
  });
  const [editForm, setEditForm] = useState({
    username: '',
    displayName: '',
    role: 'OPD_DOCTOR',
    department: '',
    isActive: true,
  });
  const [resetForm, setResetForm] = useState({
    generateTemporary: true,
    temporaryPassword: '',
  });
  const [generatedTempPassword, setGeneratedTempPassword] = useState('');
  const [copiedTemp, setCopiedTemp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await userService.listUsers({
        q: search.trim() || undefined,
        role: roleFilter,
        status: statusFilter,
        page,
        limit: 15,
      });
      setUsers(data.users || []);
      setSummary(data.summary || { totalAll: 0, activeCount: 0, inactiveCount: 0 });
      setMeta(data.meta || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load user accounts.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, page]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await userService.createUser(createForm);
      setCreateOpen(false);
      setCreateForm({
        username: '',
        displayName: '',
        role: 'OPD_DOCTOR',
        department: '',
        initialPassword: '',
        isActive: true,
      });
      setFeedback({ type: 'success', message: `Account "${createForm.username}" created.` });
      loadUsers();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message:
          err.response?.data?.details?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to create user.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (u) => {
    setEditTarget(u);
    setEditForm({
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      department: u.department || '',
      isActive: u.isActive,
    });
  };

  const handleEdit = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setSubmitting(true);
    try {
      await userService.updateUser(editTarget._id, editForm);
      setEditTarget(null);
      setFeedback({ type: 'success', message: `Account "${editForm.username}" updated.` });
      loadUsers();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message:
          err.response?.data?.details?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to update user.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (u) => {
    try {
      await userService.updateUserStatus(u._id, !u.isActive);
      setFeedback({
        type: 'success',
        message: `Account "${u.username}" ${!u.isActive ? 'activated' : 'deactivated'}.`,
      });
      loadUsers();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Unable to change account status.',
      });
    }
  };

  const openResetModal = (u) => {
    setResetTarget(u);
    setResetForm({ generateTemporary: true, temporaryPassword: '' });
    setGeneratedTempPassword('');
    setCopiedTemp(false);
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSubmitting(true);
    try {
      const payload = resetForm.generateTemporary
        ? { generateTemporary: true }
        : { temporaryPassword: resetForm.temporaryPassword, generateTemporary: false };

      const res = await userService.resetPassword(resetTarget._id, payload);
      if (res.temporaryPassword) {
        setGeneratedTempPassword(res.temporaryPassword);
      } else {
        setResetTarget(null);
      }
      setFeedback({
        type: 'success',
        message: `Password reset for "${resetTarget.username}". Mandatory change enabled for next login.`,
      });
      loadUsers();
    } catch (err) {
      setFeedback({
        type: 'danger',
        message:
          err.response?.data?.details?.[0]?.message ||
          err.response?.data?.message ||
          'Failed to reset password.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openDetails = async (u) => {
    try {
      const data = await userService.getUserDetails(u._id);
      setDetailsData(data);
    } catch (err) {
      setFeedback({
        type: 'danger',
        message: err.response?.data?.message || 'Failed to load user details.',
      });
    }
  };

  const columns = [
    {
      key: 'username',
      header: t('auth.username'),
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700 }}>{row.username}</span>
          {row.isInitialAccount && (
            <span className="glass-sidebar__badge">{t('users.initialBadge')}</span>
          )}
        </div>
      ),
    },
    { key: 'displayName', header: t('users.displayName') },
    {
      key: 'role',
      header: t('users.role'),
      render: (row) => t(`roles.${row.role}`),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <span
            style={{
              display: 'inline-block',
              alignSelf: 'flex-start',
              padding: '0.18rem 0.55rem',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 700,
              background: row.isActive ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
              color: row.isActive ? 'var(--status-success)' : 'var(--status-danger)',
            }}
          >
            {row.isActive ? t('common.active') : t('common.inactive')}
          </span>
          {row.mustChangePassword && (
            <span style={{ fontSize: '0.72rem', color: 'var(--status-warning)', fontWeight: 600 }}>
              {t('users.mustChangePassword')}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'lastLoginAt',
      header: t('users.lastLoginAt'),
      render: (row) => (
        <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
          {formatDate(row.lastLoginAt, t('common.never'))}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      render: (row) => {
        const isSelf = row._id === currentUser?._id;
        return (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            <GlassButton
              variant="secondary"
              size="sm"
              onClick={() => openDetails(row)}
              title={t('users.viewDetails')}
              aria-label={`${t('users.viewDetails')} ${row.username}`}
            >
              <Eye size={14} />
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              onClick={() => openEditModal(row)}
              title={t('users.editUser')}
              aria-label={`${t('users.editUser')} ${row.username}`}
            >
              <Edit3 size={14} />
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              onClick={() => openResetModal(row)}
              title={t('users.resetPassword')}
              aria-label={`${t('users.resetPassword')} ${row.username}`}
            >
              <KeyRound size={14} />
            </GlassButton>
            <GlassButton
              variant={row.isActive ? 'danger' : 'secondary'}
              size="sm"
              disabled={isSelf && row.isActive}
              onClick={() => handleToggleStatus(row)}
              title={row.isActive ? t('users.deactivate') : t('users.activate')}
              aria-label={`${row.isActive ? t('users.deactivate') : t('users.activate')} ${row.username}`}
            >
              <Power size={14} />
            </GlassButton>
          </div>
        );
      },
    },
  ];

  return (
    <PageContent>
      <PageHeader
        breadcrumb={[t('roles.SYSTEM_ADMIN'), t('nav.users')]}
        title={t('users.title')}
        description={t('users.subtitle')}
        actions={
          <GlassButton
            leftIcon={<UserPlus size={17} />}
            onClick={() => setCreateOpen(true)}
          >
            {t('users.createUser')}
          </GlassButton>
        }
      />

      <div className="dashboard-grid">
        <GlassCard>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {t('users.totalUsers')}
          </div>
          <div className="tabular-nums" style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '0.3rem' }}>
            {summary.totalAll}
          </div>
        </GlassCard>
        <GlassCard>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {t('users.activeUsers')}
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '0.3rem', color: 'var(--status-success)' }}
          >
            {summary.activeCount}
          </div>
        </GlassCard>
        <GlassCard>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            {t('users.inactiveUsers')}
          </div>
          <div
            className="tabular-nums"
            style={{ fontSize: '1.8rem', fontWeight: 800, marginTop: '0.3rem', color: 'var(--status-danger)' }}
          >
            {summary.inactiveCount}
          </div>
        </GlassCard>
      </div>

      {feedback && (
        <GlassNotification
          type={feedback.type}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <GlassPanel>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '0.85rem',
            marginBottom: '1rem',
          }}
        >
          <GlassInput
            placeholder={t('users.searchPlaceholder')}
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            leftIcon={<Search size={16} />}
          />
          <GlassSelect
            aria-label={t('users.filterRole')}
            value={roleFilter}
            onChange={(e) => {
              setPage(1);
              setRoleFilter(e.target.value);
            }}
            options={[
              { value: 'ALL', label: `${t('users.filterRole')}: ${t('common.all')}` },
              ...ROLE_OPTIONS.map((r) => ({ value: r, label: t(`roles.${r}`) })),
            ]}
          />
          <GlassSelect
            aria-label={t('users.filterStatus')}
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            options={[
              { value: 'ALL', label: `${t('users.filterStatus')}: ${t('common.all')}` },
              { value: 'ACTIVE', label: t('common.active') },
              { value: 'INACTIVE', label: t('common.inactive') },
            ]}
          />
        </div>

        <GlassTable
          columns={columns}
          rows={users}
          rowKey="_id"
          emptyMessage={loading ? t('common.loading') : t('users.emptyList')}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '1rem',
            flexWrap: 'wrap',
            gap: '0.5rem',
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {t('common.pageOf', { page: meta.page, totalPages: meta.totalPages })}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <GlassButton
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t('common.previous')}
            </GlassButton>
            <GlassButton
              variant="secondary"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t('common.next')}
            </GlassButton>
          </div>
        </div>
      </GlassPanel>

      {/* Create User Modal */}
      <GlassModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('users.createUser')}
        closeLabel={t('common.close')}
      >
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <GlassInput
            label={t('auth.username')}
            value={createForm.username}
            onChange={(e) => setCreateForm((p) => ({ ...p, username: e.target.value }))}
            required
          />
          <GlassInput
            label={t('users.displayName')}
            value={createForm.displayName}
            onChange={(e) => setCreateForm((p) => ({ ...p, displayName: e.target.value }))}
            required
          />
          <GlassSelect
            label={t('users.role')}
            value={createForm.role}
            onChange={(e) => setCreateForm((p) => ({ ...p, role: e.target.value }))}
            options={ROLE_OPTIONS.map((r) => ({ value: r, label: t(`roles.${r}`) }))}
          />
          <GlassInput
            label={t('users.department')}
            value={createForm.department}
            onChange={(e) => setCreateForm((p) => ({ ...p, department: e.target.value }))}
          />
          <GlassInput
            label={t('users.initialPassword')}
            type="password"
            value={createForm.initialPassword}
            onChange={(e) => setCreateForm((p) => ({ ...p, initialPassword: e.target.value }))}
            required
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '0.5rem' }}>
            <GlassButton variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </GlassButton>
            <GlassButton type="submit" loading={submitting}>
              {t('common.create')}
            </GlassButton>
          </div>
        </form>
      </GlassModal>

      {/* Edit / Rename User Modal */}
      <GlassModal
        isOpen={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={t('users.editUser')}
        closeLabel={t('common.close')}
      >
        {editTarget && (
          <form onSubmit={handleEdit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <GlassNotification type="info" message={t('users.renameNotice')} />
            <GlassInput
              label={t('auth.username')}
              value={editForm.username}
              onChange={(e) => setEditForm((p) => ({ ...p, username: e.target.value }))}
              required
            />
            <GlassInput
              label={t('users.displayName')}
              value={editForm.displayName}
              onChange={(e) => setEditForm((p) => ({ ...p, displayName: e.target.value }))}
              required
            />
            <GlassSelect
              label={t('users.role')}
              value={editForm.role}
              disabled={editTarget.isInitialAccount && editTarget.role === 'SYSTEM_ADMIN'}
              onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value }))}
              options={ROLE_OPTIONS.map((r) => ({ value: r, label: t(`roles.${r}`) }))}
            />
            <GlassInput
              label={t('users.department')}
              value={editForm.department}
              onChange={(e) => setEditForm((p) => ({ ...p, department: e.target.value }))}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem', marginTop: '0.5rem' }}>
              <GlassButton variant="secondary" onClick={() => setEditTarget(null)}>
                {t('common.cancel')}
              </GlassButton>
              <GlassButton type="submit" loading={submitting}>
                {t('common.save')}
              </GlassButton>
            </div>
          </form>
        )}
      </GlassModal>

      {/* Reset Password Modal */}
      <GlassModal
        isOpen={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`${t('users.resetPassword')} — ${resetTarget?.username || ''}`}
        closeLabel={t('common.close')}
      >
        {resetTarget && (
          generatedTempPassword ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <GlassNotification type="warning" message={t('users.tempPasswordNotice')} />
              <div
                className="glass-surface"
                style={{
                  padding: '0.9rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '0.75rem',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {t('users.tempPasswordLabel')}
                  </div>
                  <code style={{ fontSize: '1.1rem', fontWeight: 800 }}>
                    {generatedTempPassword}
                  </code>
                </div>
                <GlassButton
                  size="sm"
                  variant="secondary"
                  leftIcon={copiedTemp ? <Check size={14} /> : <Copy size={14} />}
                  onClick={() => {
                    navigator.clipboard?.writeText(generatedTempPassword);
                    setCopiedTemp(true);
                  }}
                >
                  {copiedTemp ? t('common.copied') : t('common.copy')}
                </GlassButton>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <GlassButton onClick={() => setResetTarget(null)}>
                  {t('common.close')}
                </GlassButton>
              </div>
            </div>
          ) : (
            <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={resetForm.generateTemporary}
                  onChange={(e) =>
                    setResetForm((p) => ({ ...p, generateTemporary: e.target.checked }))
                  }
                />
                <span>{t('users.generateTemp')}</span>
              </label>

              {!resetForm.generateTemporary && (
                <GlassInput
                  label={t('users.manualTemp')}
                  type="password"
                  value={resetForm.temporaryPassword}
                  onChange={(e) =>
                    setResetForm((p) => ({ ...p, temporaryPassword: e.target.value }))
                  }
                  required
                />
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem' }}>
                <GlassButton variant="secondary" onClick={() => setResetTarget(null)}>
                  {t('common.cancel')}
                </GlassButton>
                <GlassButton type="submit" loading={submitting}>
                  {t('users.resetPassword')}
                </GlassButton>
              </div>
            </form>
          )
        )}
      </GlassModal>

      {/* User Details Modal */}
      <GlassModal
        isOpen={Boolean(detailsData)}
        onClose={() => setDetailsData(null)}
        title={t('users.userDetails')}
        closeLabel={t('common.close')}
      >
        {detailsData && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <div
              className="glass-surface"
              style={{
                padding: '0.9rem 1rem',
                borderRadius: 'var(--radius-md)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))',
                gap: '0.65rem',
                fontSize: '0.84rem',
              }}
            >
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('auth.username')}</div>
                <div style={{ fontWeight: 700 }}>{detailsData.user.username}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.displayName')}</div>
                <div style={{ fontWeight: 700 }}>{detailsData.user.displayName}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.role')}</div>
                <div style={{ fontWeight: 700 }}>{t(`roles.${detailsData.user.role}`)}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('common.status')}</div>
                <div style={{ fontWeight: 700 }}>
                  {detailsData.user.isActive ? t('common.active') : t('common.inactive')}
                </div>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.userId')}</div>
                <code style={{ fontSize: '0.78rem' }}>{detailsData.user._id}</code>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.createdAt')}</div>
                <div>{formatDate(detailsData.user.createdAt, t('common.never'))}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.lastLoginAt')}</div>
                <div>{formatDate(detailsData.user.lastLoginAt, t('common.never'))}</div>
              </div>
              <div>
                <div style={{ color: 'var(--text-muted)' }}>{t('users.passwordChangedAt')}</div>
                <div>{formatDate(detailsData.user.passwordChangedAt, t('common.never'))}</div>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                <Shield size={16} style={{ color: 'var(--accent-primary)' }} />
                <span>{t('users.recentActivity')}</span>
              </div>
              {detailsData.recentLogs?.length ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: '210px', overflowY: 'auto' }}>
                  {detailsData.recentLogs.map((log) => (
                    <div
                      key={log._id}
                      className="glass-surface"
                      style={{
                        padding: '0.55rem 0.75rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.78rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                      }}
                    >
                      <span style={{ fontWeight: 700 }}>{log.action}</span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  {t('users.noActivity')}
                </p>
              )}
            </div>
          </div>
        )}
      </GlassModal>
    </PageContent>
  );
}
