import { render, screen } from '@testing-library/react';

import { PortalAccessDenied } from './portal-guard-view';

describe('PortalAccessDenied', () => {
  it.each([
    { theme: 'operational' as const, mainClass: 'bg-nt-paper' },
    { theme: 'platform' as const, mainClass: 'bg-nt-platform-rail' },
  ])(
    'renders the $theme variant with tokens, plain Vietnamese copy, and the authorized portal link',
    ({ theme, mainClass }) => {
      const { container } = render(
        <PortalAccessDenied
          authorizedPortal="/pk-alpha/tenant"
          message="Tài khoản này thuộc cơ sở khác và không có quyền truy cập mã cơ sở đang chọn."
          theme={theme}
        />
      );

      expect(screen.getByRole('main').className).toContain(mainClass);
      expect(
        screen.getByRole('heading', { level: 1, name: 'Không có quyền truy cập' })
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
      expect(screen.getByRole('alert')).not.toHaveTextContent('403');
      expect(screen.getByRole('alert')).toHaveTextContent('Tài khoản này thuộc cơ sở khác');
      expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
        'href',
        '/pk-alpha/tenant'
      );
      expect(container.textContent ?? '').not.toMatch(/403|keycloak/i);
      expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  );

  it('omits the portal link when no authorized destination is known', () => {
    render(
      <PortalAccessDenied
        authorizedPortal={null}
        message="Vai trò hiện tại không có quyền mở cổng làm việc này."
      />
    );

    expect(screen.queryByRole('link', { name: 'Quay lại cổng của bạn' })).not.toBeInTheDocument();
  });
});
