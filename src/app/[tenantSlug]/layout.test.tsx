import { render, screen } from '@testing-library/react';

import { readProjectSource } from '@/lib/testing/read-project-source';

import TenantLayout from './layout';

function getWrapper(container: HTMLElement): HTMLElement {
  const wrapper = container.querySelector<HTMLElement>('[data-tenant-slug]');
  if (!wrapper) {
    throw new Error('Tenant layout wrapper was not rendered.');
  }
  return wrapper;
}

async function renderTenantLayout(tenantSlug: string) {
  const ui = await TenantLayout({
    params: Promise.resolve({ tenantSlug }),
    children: <p>Nội dung cơ sở</p>,
  });
  return render(ui);
}

describe('/[tenantSlug] layout', () => {
  const originalBranding = process.env.TENANT_BRANDING;

  afterEach(() => {
    if (originalBranding === undefined) {
      delete process.env.TENANT_BRANDING;
    } else {
      process.env.TENANT_BRANDING = originalBranding;
    }
    jest.restoreAllMocks();
  });

  it('injects the configured brand and contrast as inline custom properties', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-alpha': {
        brand: '#123456',
        contrast: '#FEDCBA',
        logo: 'https://cdn.example.com/pk-alpha.svg',
      },
    });

    const { container } = await renderTenantLayout('pk-alpha');
    const wrapper = getWrapper(container);

    expect(wrapper).toHaveAttribute('data-tenant-slug', 'pk-alpha');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#123456');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#FEDCBA');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-ink')).toBe('#123456');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-border')).toBe('#123456');
    expect(wrapper.style.getPropertyValue('--nt-tenant-focus-ring')).toBe('#123456');
    expect(wrapper).toContainElement(screen.getByText('Nội dung cơ sở'));
  });

  it('injects surface-safe ink, border, and focus tokens for a light tenant brand pair', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-sun': {
        brand: '#FACC15',
        contrast: '#13221D',
      },
    });

    const { container } = await renderTenantLayout('pk-sun');
    const wrapper = getWrapper(container);

    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#FACC15');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#13221D');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-ink')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-border')).toBe('#13221D');
    expect(wrapper.style.getPropertyValue('--nt-tenant-focus-ring')).toBe('#13221D');
  });

  it('leaves Operational, Lobby Display, and Platform Governance tokens untouched', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-alpha': { brand: '#123456', contrast: '#FEDCBA' },
    });

    const { container } = await renderTenantLayout('pk-alpha');
    const wrapper = getWrapper(container);

    for (const token of ['--nt-brand', '--nt-lobby-bg', '--nt-platform-accent', '--nt-paper']) {
      expect(wrapper.style.getPropertyValue(token)).toBe('');
    }
    expect(container.querySelector('style')).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--nt-tenant-brand')).toBe('');
  });

  it('renders the default pair for an unknown tenant slug', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-alpha': { brand: '#123456', contrast: '#FEDCBA' },
    });

    const { container } = await renderTenantLayout('pk-unknown');
    const wrapper = getWrapper(container);

    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#FFFFFF');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-ink')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-border')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-focus-ring')).toBe('#0E5A4F');
    expect(screen.getByText('Nội dung cơ sở')).toBeInTheDocument();
  });

  it('renders the default pair and warns when TENANT_BRANDING is malformed JSON', async () => {
    process.env.TENANT_BRANDING = '{"pk-alpha":';
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { container } = await renderTenantLayout('pk-alpha');
    const wrapper = getWrapper(container);

    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#FFFFFF');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('malformed JSON'));
  });

  it('keeps the configured pair when the logo URL is invalid', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-alpha': { brand: '#123456', contrast: '#FEDCBA', logo: 'javascript:alert(1)' },
    });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { container } = await renderTenantLayout('pk-alpha');
    const wrapper = getWrapper(container);

    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#123456');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#FEDCBA');
    expect(screen.getByText('Nội dung cơ sở')).toBeInTheDocument();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('logo'));
  });

  it('renders the default pair when contrast is missing', async () => {
    process.env.TENANT_BRANDING = JSON.stringify({
      'pk-alpha': { brand: '#123456' },
    });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { container } = await renderTenantLayout('pk-alpha');
    const wrapper = getWrapper(container);

    expect(wrapper.style.getPropertyValue('--nt-tenant-brand')).toBe('#0E5A4F');
    expect(wrapper.style.getPropertyValue('--nt-tenant-brand-contrast')).toBe('#FFFFFF');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('brand/contrast'));
  });

  it('never injects a style tag, root mutation, or raw HTML into the layout source', () => {
    const source = readProjectSource('src/app/[tenantSlug]/layout.tsx');

    expect(source).not.toContain('<style');
    expect(source).not.toContain(':root');
    expect(source).not.toContain('dangerouslySetInnerHTML');
  });
});
