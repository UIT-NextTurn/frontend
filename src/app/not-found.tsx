import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

/**
 * Root-level localized 404 boundary for unmatched top-level URLs.
 */
export default function RootNotFound() {
  return (
    <RouteRecoveryView
      mode="operational"
      kind="not-found"
      title="Không tìm thấy trang"
      description="Đường dẫn bạn truy cập không tồn tại trên hệ thống NextTurn hoặc đã được thay đổi."
      alertTitle="Trang không tồn tại"
      alertMessage="Vui lòng kiểm tra lại địa chỉ đường dẫn hoặc quay về trang chủ để tiếp tục."
      primaryAction={{
        href: '/',
        label: 'Về trang chủ',
      }}
    />
  );
}
