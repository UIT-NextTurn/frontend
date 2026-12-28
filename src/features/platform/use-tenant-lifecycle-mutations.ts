'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { ENTERPRISE_QUOTA_PRESET } from '@/features/platform/quota-preset';
import {
  QUOTA_ELEVATION_RETRY_FAILED_MESSAGE,
  TENANT_ALREADY_PROCESSED_MESSAGE,
  type ApproveWarning,
  type TenantMonitoringRow,
} from '@/features/platform/tenant.types';

export interface PartialQuotaFailureBanner {
  tenantId: string;
  tenantName: string;
  message: string;
  retryFailed: boolean;
}

export interface UseTenantLifecycleMutationsOptions {
  selectedTenantId: string;
  activeTenant: TenantMonitoringRow | null;
  onCloseDrawer: () => void;
}

/**
 * Encapsulates Platform Tenant lifecycle mutations (approve + Standard Quota
 * elevation retry, reject, suspend, activate, soft-delete) and shared cache
 * invalidation across tenants, pending badge, quotas, and overview queries.
 */
export function useTenantLifecycleMutations({
  selectedTenantId,
  activeTenant,
  onCloseDrawer,
}: UseTenantLifecycleMutationsOptions) {
  const queryClient = useQueryClient();

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [deleteConflict016, setDeleteConflict016] = useState(false);
  const [statusConfirmMode, setStatusConfirmMode] = useState<'suspend' | 'activate' | null>(null);
  const [statusConfirmTenant, setStatusConfirmTenant] = useState<TenantMonitoringRow | null>(null);
  const [quotaWarningBanner, setQuotaWarningBanner] = useState<PartialQuotaFailureBanner | null>(
    null
  );

  const invalidatePlatformQueries = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['platform', 'tenants'] }),
      queryClient.invalidateQueries({ queryKey: ['platform', 'pending-badge'] }),
      queryClient.invalidateQueries({ queryKey: ['platform', 'quotas'] }),
      queryClient.invalidateQueries({ queryKey: ['platform', 'overview'] }),
      ...(selectedTenantId
        ? [queryClient.invalidateQueries({ queryKey: ['platform', 'tenant', selectedTenantId] })]
        : []),
    ]);
  }, [queryClient, selectedTenantId]);

  const resetMutationErrors = useCallback(() => {
    setActionError(null);
    setDeleteConflict016(false);
  }, []);

  const openStatusConfirm = useCallback(
    (tenant: TenantMonitoringRow, mode: 'suspend' | 'activate') => {
      setActionError(null);
      setStatusConfirmTenant(tenant);
      setStatusConfirmMode(mode);
    },
    []
  );

  const closeStatusConfirm = useCallback(() => {
    setStatusConfirmMode(null);
    setStatusConfirmTenant(null);
    setActionError(null);
  }, []);

  const handleApprove = useCallback(
    async (tenant: TenantMonitoringRow) => {
      setIsMutating(true);
      setActionError(null);
      try {
        const response = await fetch(
          `/api/admin/tenants/${encodeURIComponent(tenant.id)}/approve`,
          {
            method: 'POST',
          }
        );
        if (response.status === 401) {
          notifyPortalSessionExpired();
          return;
        }
        const payload = (await response.json()) as {
          success?: boolean;
          errorCode?: string;
          message?: string;
          warning?: ApproveWarning;
        };

        if (!response.ok) {
          if (payload.errorCode === 'TENANT_019') {
            setToastMessage(TENANT_ALREADY_PROCESSED_MESSAGE);
            onCloseDrawer();
            await invalidatePlatformQueries();
            return;
          }
          setActionError(payload.message ?? 'Không thể phê duyệt cơ sở. Vui lòng thử lại.');
          return;
        }

        setToastMessage('Đã phê duyệt cơ sở.');
        if (payload.warning?.code === 'QUOTA_ELEVATION_FAILED') {
          setQuotaWarningBanner({
            tenantId: tenant.id,
            tenantName: tenant.tenantName,
            message: payload.warning.message,
            retryFailed: false,
          });
        }
        onCloseDrawer();
        await invalidatePlatformQueries();
      } catch {
        setActionError('Không thể kết nối đến nền tảng phê duyệt cơ sở.');
      } finally {
        setIsMutating(false);
      }
    },
    [invalidatePlatformQueries, onCloseDrawer]
  );

  const handleRetryStandardQuota = useCallback(async () => {
    if (!quotaWarningBanner) {
      return;
    }
    setIsMutating(true);
    try {
      const response = await fetch(
        `/api/admin/tenants/${encodeURIComponent(quotaWarningBanner.tenantId)}/quotas`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ENTERPRISE_QUOTA_PRESET),
        }
      );

      if (response.status === 401) {
        notifyPortalSessionExpired();
        return;
      }

      if (!response.ok) {
        setQuotaWarningBanner((prev) =>
          prev
            ? {
                ...prev,
                message: QUOTA_ELEVATION_RETRY_FAILED_MESSAGE,
                retryFailed: true,
              }
            : null
        );
        return;
      }

      setQuotaWarningBanner(null);
      setToastMessage('Đã cập nhật hạn ngạch.');
      await invalidatePlatformQueries();
    } catch {
      setQuotaWarningBanner((prev) =>
        prev
          ? {
              ...prev,
              message: QUOTA_ELEVATION_RETRY_FAILED_MESSAGE,
              retryFailed: true,
            }
          : null
      );
    } finally {
      setIsMutating(false);
    }
  }, [invalidatePlatformQueries, quotaWarningBanner]);

  const handleRejectConfirm = useCallback(
    async (reason: string) => {
      if (!activeTenant) {
        return;
      }
      setIsMutating(true);
      setActionError(null);
      try {
        const response = await fetch(
          `/api/admin/tenants/${encodeURIComponent(activeTenant.id)}/reject`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason }),
          }
        );
        if (response.status === 401) {
          notifyPortalSessionExpired();
          return;
        }
        const payload = (await response.json()) as {
          errorCode?: string;
          message?: string;
        };

        if (!response.ok) {
          if (payload.errorCode === 'TENANT_019') {
            setToastMessage(TENANT_ALREADY_PROCESSED_MESSAGE);
            onCloseDrawer();
            await invalidatePlatformQueries();
            return;
          }
          setActionError(payload.message ?? 'Không thể từ chối hồ sơ.');
          return;
        }

        setToastMessage('Đã từ chối hồ sơ.');
        onCloseDrawer();
        await invalidatePlatformQueries();
      } catch {
        setActionError('Không thể kết nối đến nền tảng quản lý cơ sở.');
      } finally {
        setIsMutating(false);
      }
    },
    [activeTenant, invalidatePlatformQueries, onCloseDrawer]
  );

  const handleDeleteConfirm = useCallback(async () => {
    if (!activeTenant) {
      return;
    }
    setIsMutating(true);
    setActionError(null);
    setDeleteConflict016(false);
    try {
      const response = await fetch(`/api/admin/tenants/${encodeURIComponent(activeTenant.id)}`, {
        method: 'DELETE',
      });
      if (response.status === 401) {
        notifyPortalSessionExpired();
        return;
      }
      const payload = (await response.json()) as {
        errorCode?: string;
        message?: string;
      };

      if (!response.ok) {
        if (payload.errorCode === 'TENANT_016') {
          setDeleteConflict016(true);
          return;
        }
        setActionError(payload.message ?? 'Không thể xóa cơ sở.');
        return;
      }

      setToastMessage('Đã xóa cơ sở khỏi danh sách.');
      onCloseDrawer();
      await invalidatePlatformQueries();
    } catch {
      setActionError('Không thể kết nối đến nền tảng quản lý cơ sở.');
    } finally {
      setIsMutating(false);
    }
  }, [activeTenant, invalidatePlatformQueries, onCloseDrawer]);

  const handleStatusTransitionConfirm = useCallback(async () => {
    if (!statusConfirmTenant || !statusConfirmMode) {
      return;
    }
    setIsMutating(true);
    setActionError(null);
    try {
      const response = await fetch(
        `/api/admin/tenants/${encodeURIComponent(statusConfirmTenant.id)}/${statusConfirmMode}`,
        { method: 'POST' }
      );
      if (response.status === 401) {
        notifyPortalSessionExpired();
        return;
      }
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) {
        setActionError(payload.message ?? 'Không thể cập nhật trạng thái cơ sở.');
        return;
      }

      setToastMessage(
        statusConfirmMode === 'suspend' ? 'Đã tạm ngưng cơ sở.' : 'Đã kích hoạt cơ sở.'
      );
      closeStatusConfirm();
      onCloseDrawer();
      await invalidatePlatformQueries();
    } catch {
      setActionError('Không thể kết nối đến nền tảng quản lý cơ sở.');
    } finally {
      setIsMutating(false);
    }
  }, [
    closeStatusConfirm,
    invalidatePlatformQueries,
    onCloseDrawer,
    statusConfirmMode,
    statusConfirmTenant,
  ]);

  return {
    toastMessage,
    setToastMessage,
    actionError,
    isMutating,
    deleteConflict016,
    statusConfirmMode,
    statusConfirmTenant,
    quotaWarningBanner,
    invalidatePlatformQueries,
    resetMutationErrors,
    openStatusConfirm,
    closeStatusConfirm,
    handleApprove,
    handleRetryStandardQuota,
    handleRejectConfirm,
    handleDeleteConfirm,
    handleStatusTransitionConfirm,
  };
}
