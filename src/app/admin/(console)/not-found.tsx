import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

/**
 * Platform Governance segment 404 boundary contained inside
 * `PlatformGovernanceShell`.
 */
export default function AdminConsoleNotFound() {
  return (
    <RouteRecoveryView
      mode="platform"
      kind="not-found"
      contained
      eyebrow="Quản trị nền tảng"
      title="Không tìm thấy trang quản trị"
      description="Đường dẫn bạn truy cập không thuộc phân hệ quản trị nền tảng hiện có."
      alertTitle="Phân hệ không tồn tại"
      alertMessage="Vui lòng kiểm tra lại đường dẫn hoặc quay về trang tổng quan Quản trị nền tảng."
      primaryAction={{
        href: '/admin',
        label: 'Về tổng quan nền tảng',
      }}
    />
  );
}
