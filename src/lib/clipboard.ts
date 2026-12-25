export type CopyFeedbackStatus = 'idle' | 'copied' | 'error';

/**
 * Copies text to the clipboard using the async Clipboard API when available,
 * falling back to a hidden read-only `<textarea>` and `document.execCommand('copy')`
 * for non-secure contexts or restricted environments.
 */
export async function copyTextWithFallback(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to execCommand fallback for non-secure contexts.
    }
  }

  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false;
  }

  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);

  try {
    textarea.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
    if (previousFocus?.isConnected) {
      previousFocus.focus({ preventScroll: true });
    }
  }
}
