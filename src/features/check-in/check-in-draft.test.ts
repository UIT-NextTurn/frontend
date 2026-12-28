import {
  CHECK_IN_DRAFT_KEY_PREFIX,
  clearCheckInDraft,
  readCheckInDraft,
  saveCheckInDraft,
} from './check-in-draft';

describe('check-in-draft', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('saves, restores, and clears form drafts keyed by receptionPointId', () => {
    const draft = {
      activeTab: 'walkin' as const,
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
      appointmentInput: '',
    };

    expect(saveCheckInDraft('rp-1', draft)).toBe(true);
    expect(readCheckInDraft('rp-1')).toEqual(draft);
    expect(readCheckInDraft('rp-other')).toBeNull();

    clearCheckInDraft('rp-1');
    expect(readCheckInDraft('rp-1')).toBeNull();
  });

  it('returns null for corrupt JSON and handles sessionStorage errors safely', () => {
    const draft = {
      activeTab: 'walkin' as const,
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
      appointmentInput: '',
    };

    window.sessionStorage.setItem(`${CHECK_IN_DRAFT_KEY_PREFIX}rp-1`, '{corrupt json');
    expect(readCheckInDraft('rp-1')).toBeNull();

    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const removeItemSpy = jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(saveCheckInDraft('rp-1', draft)).toBe(false);
    expect(readCheckInDraft('rp-1')).toBeNull();
    expect(() => clearCheckInDraft('rp-1')).not.toThrow();

    setItemSpy.mockRestore();
    getItemSpy.mockRestore();
    removeItemSpy.mockRestore();

    jest.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(saveCheckInDraft('rp-1', draft)).toBe(false);
    expect(readCheckInDraft('rp-1')).toBeNull();
    expect(() => clearCheckInDraft('rp-1')).not.toThrow();
  });
});
