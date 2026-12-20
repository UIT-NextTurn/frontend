import { clearCheckInDraft, readCheckInDraft, saveCheckInDraft } from './check-in-draft';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('check-in-draft', () => {
  it('saves, restores, and clears form drafts keyed by receptionPointId', () => {
    const storage = createMemoryStorage();
    const draft = {
      activeTab: 'walkin' as const,
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
      appointmentInput: '',
    };

    expect(saveCheckInDraft('rp-1', draft, { storage })).toBe(true);
    expect(readCheckInDraft('rp-1', { storage })).toEqual(draft);
    expect(readCheckInDraft('rp-other', { storage })).toBeNull();

    clearCheckInDraft('rp-1', { storage });
    expect(readCheckInDraft('rp-1', { storage })).toBeNull();
  });
});
