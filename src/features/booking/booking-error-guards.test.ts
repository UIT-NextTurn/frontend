import { isMissingOrInvalidHoldError, isSlotConflictError } from './booking-error-guards';

describe('booking-error-guards', () => {
  describe('isSlotConflictError', () => {
    it.each(['APPT_002', 'CAL_014', 'CAL_013'])('returns true for %s', (errorCode) => {
      expect(isSlotConflictError({ errorCode })).toBe(true);
    });

    it.each([undefined, 'APPT_008', 'CAL_015', 'CAL_016', 'APPT_010', 'APPT_011', 'SYS_001'])(
      'returns false for %s',
      (errorCode) => {
        expect(isSlotConflictError({ errorCode })).toBe(false);
      }
    );
  });

  describe('isMissingOrInvalidHoldError', () => {
    it.each(['CAL_013', 'CAL_015', 'CAL_016', 'APPT_010', 'APPT_011'])(
      'returns true for %s',
      (errorCode) => {
        expect(isMissingOrInvalidHoldError({ errorCode })).toBe(true);
      }
    );

    it.each([undefined, 'APPT_002', 'APPT_008', 'CAL_014', 'SYS_001'])(
      'returns false for %s',
      (errorCode) => {
        expect(isMissingOrInvalidHoldError({ errorCode })).toBe(false);
      }
    );
  });
});
