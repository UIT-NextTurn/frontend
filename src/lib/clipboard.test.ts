import { copyTextWithFallback } from './clipboard';

describe('copyTextWithFallback', () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const originalExecCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      });
    }
    if (originalExecCommand) {
      Object.defineProperty(document, 'execCommand', originalExecCommand);
    } else {
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: undefined,
      });
    }
  });

  it('uses navigator.clipboard.writeText when available and resolves true', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    await expect(copyTextWithFallback('https://nextturn.vn/check-in')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://nextturn.vn/check-in');
  });

  it('falls back to document.execCommand when navigator.clipboard.writeText rejects', async () => {
    const writeText = jest.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const execCommand = jest.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    await expect(copyTextWithFallback('fallback-text')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('returns false when both clipboard API and execCommand fail or throw', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: jest.fn(() => {
        throw new Error('execCommand blocked');
      }),
    });

    await expect(copyTextWithFallback('blocked-text')).resolves.toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('returns false when clipboard API is absent and execCommand is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: undefined,
    });

    await expect(copyTextWithFallback('unavailable-text')).resolves.toBe(false);
  });

  it('restores keyboard focus to the originating button with preventScroll after fallback execCommand copy', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execCommand = jest.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Sao chép';
    document.body.appendChild(button);
    button.focus();
    expect(document.activeElement).toBe(button);

    const focusSpy = jest.spyOn(button, 'focus');

    try {
      await expect(copyTextWithFallback('https://nextturn.vn/widget')).resolves.toBe(true);
      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(document.querySelector('textarea')).toBeNull();
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(button);
    } finally {
      button.remove();
    }
  });

  it('restores keyboard focus even when fallback execCommand throws, and skips detached elements', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });

    const button = document.createElement('button');
    button.type = 'button';
    document.body.appendChild(button);
    button.focus();
    const focusSpy = jest.spyOn(button, 'focus');

    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: jest.fn(() => {
        throw new Error('execCommand blocked');
      }),
    });

    try {
      await expect(copyTextWithFallback('blocked-text')).resolves.toBe(false);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(button);

      focusSpy.mockClear();
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: jest.fn(() => {
          button.remove();
          return true;
        }),
      });

      await expect(copyTextWithFallback('detached-text')).resolves.toBe(true);
      expect(focusSpy).not.toHaveBeenCalled();
    } finally {
      button.remove();
    }
  });
});
