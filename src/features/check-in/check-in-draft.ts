import { z } from 'zod';

export const CHECK_IN_DRAFT_KEY_PREFIX = 'nt.checkin.draft.v1:';

export const checkInTabSchema = z.enum(['appointment', 'walkin']);
export type CheckInTab = z.infer<typeof checkInTabSchema>;

export const checkInDraftSchema = z.object({
  activeTab: checkInTabSchema,
  serviceId: z.string(),
  customerPhone: z.string(),
  customerName: z.string(),
  appointmentInput: z.string(),
});

export type CheckInDraft = z.infer<typeof checkInDraftSchema>;

export interface CheckInDraftStorageOptions {
  storage?: Storage;
}

function resolveSessionStorage(explicit?: Storage): Storage | null {
  if (explicit) {
    return explicit;
  }
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function buildDraftKey(receptionPointId: string): string {
  return `${CHECK_IN_DRAFT_KEY_PREFIX}${receptionPointId.trim()}`;
}

/**
 * Saves an in-progress QR check-in form draft in `sessionStorage` keyed by the
 * resolved `receptionPointId` so a fresh dynamic QR scan restores entered
 * fields automatically (ISS-010 §C2).
 */
export function saveCheckInDraft(
  receptionPointId: string,
  draft: CheckInDraft,
  options: CheckInDraftStorageOptions = {}
): boolean {
  const id = receptionPointId.trim();
  if (!id) {
    return false;
  }

  const parsed = checkInDraftSchema.safeParse(draft);
  if (!parsed.success) {
    return false;
  }

  const storage = resolveSessionStorage(options.storage);
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(buildDraftKey(id), JSON.stringify(parsed.data));
    return true;
  } catch {
    return false;
  }
}

/**
 * Restores a previously saved check-in form draft for the given
 * `receptionPointId`, or returns `null` when absent or malformed.
 */
export function readCheckInDraft(
  receptionPointId: string,
  options: CheckInDraftStorageOptions = {}
): CheckInDraft | null {
  const id = receptionPointId.trim();
  if (!id) {
    return null;
  }

  const storage = resolveSessionStorage(options.storage);
  if (!storage) {
    return null;
  }

  try {
    const raw = storage.getItem(buildDraftKey(id));
    if (!raw) {
      return null;
    }
    const parsedJson: unknown = JSON.parse(raw);
    const parsed = checkInDraftSchema.safeParse(parsedJson);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Clears the saved check-in draft for `receptionPointId` after successful
 * Queue Ticket issuance.
 */
export function clearCheckInDraft(
  receptionPointId: string,
  options: CheckInDraftStorageOptions = {}
): void {
  const id = receptionPointId.trim();
  if (!id) {
    return;
  }

  const storage = resolveSessionStorage(options.storage);
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(buildDraftKey(id));
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
}
