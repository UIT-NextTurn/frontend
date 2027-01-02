import { z } from 'zod';

const versionSchema = z
  .number({ error: 'Phiên bản phiếu phải là số nguyên.' })
  .int('Phiên bản phiếu phải là số nguyên.')
  .min(0, 'Phiên bản phiếu không hợp lệ.');

const counterLabelSchema = z
  .string({ error: 'Quầy phục vụ không hợp lệ.' })
  .trim()
  .max(50, 'Quầy phục vụ không được vượt quá 50 ký tự.');

const optionalIdentifierSchema = z
  .string({ error: 'Giá trị không hợp lệ.' })
  .trim()
  .min(1, 'Giá trị không hợp lệ.')
  .max(100, 'Giá trị quá dài.');

export const callNextRequestSchema = z.object({
  serviceId: z
    .string({ error: 'Vui lòng chọn dịch vụ.' })
    .trim()
    .min(1, 'Vui lòng chọn dịch vụ.')
    .max(100, 'Mã dịch vụ không hợp lệ.'),
  counterStaffId: optionalIdentifierSchema.optional(),
  counterLabel: counterLabelSchema.optional(),
});

export type CallNextRequest = z.infer<typeof callNextRequestSchema>;

export const ticketTransitionRequestSchema = z.object({
  expectedVersion: versionSchema.optional(),
  counterLabel: counterLabelSchema.optional(),
});

export type TicketTransitionRequest = z.infer<typeof ticketTransitionRequestSchema>;

export const serveTicketRequestSchema = z.object({
  providerId: optionalIdentifierSchema.optional(),
  expectedVersion: versionSchema.optional(),
});

export type ServeTicketRequest = z.infer<typeof serveTicketRequestSchema>;

const optionalServicePointIdSchema = z
  .string({ error: 'Điểm phục vụ không hợp lệ.' })
  .trim()
  .max(100, 'Điểm phục vụ không hợp lệ.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const autoRouteSchema = z.boolean({ error: 'Tự động cân bằng không hợp lệ.' }).optional();

const reassignmentReasonSchema = z
  .string({ error: 'Lý do chuyển Điểm phục vụ không hợp lệ.' })
  .trim()
  .max(500, 'Lý do chuyển Điểm phục vụ không được vượt quá 500 ký tự.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const optionalAppointmentRefSchema = z
  .string({ error: 'Mã lịch hẹn không hợp lệ.' })
  .trim()
  .max(120, 'Mã lịch hẹn không vượt quá 120 ký tự.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const optionalAppointmentQrTokenSchema = z
  .string({ error: 'Mã QR lịch hẹn không hợp lệ.' })
  .trim()
  .max(4096, 'Mã QR lịch hẹn không hợp lệ.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

const optionalReceptionQrTokenSchema = z
  .string({ error: 'Mã QR Điểm tiếp đón không hợp lệ.' })
  .trim()
  .max(4096, 'Mã QR Điểm tiếp đón không hợp lệ.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

/**
 * Enforces the mutually exclusive Consensual Service Point Reassignment
 * selection required by the backend: either one explicit Service Point or
 * pooled auto-routing, never both and never neither.
 */
function refineServicePointSelection(
  values: { providerId?: string; autoRoute?: boolean },
  context: z.RefinementCtx
): void {
  if (values.autoRoute && values.providerId) {
    context.addIssue({
      code: 'custom',
      path: ['providerId'],
      message: 'Không thể vừa chọn Điểm phục vụ thay thế vừa bật Tự động cân bằng.',
    });
    return;
  }

  if (!values.autoRoute && !values.providerId) {
    context.addIssue({
      code: 'custom',
      path: ['providerId'],
      message: 'Vui lòng chọn Điểm phục vụ thay thế hoặc bật Tự động cân bằng.',
    });
  }
}

/**
 * Rejects an Immediate Intake payload that combines an explicit Service Point
 * with pooled auto-routing. Omitting both is valid: the backend keeps the
 * appointed Service Point and only auto-routes when none is appointed.
 */
function refineImmediateIntakeSelection(
  values: { providerId?: string; autoRoute?: boolean },
  context: z.RefinementCtx
): void {
  if (values.autoRoute && values.providerId) {
    context.addIssue({
      code: 'custom',
      path: ['providerId'],
      message: 'Không thể vừa chọn Điểm phục vụ thay thế vừa bật Tự động cân bằng.',
    });
  }
}

const immediateIntakeSelectionShape = {
  providerId: optionalServicePointIdSchema,
  autoRoute: autoRouteSchema,
  reason: reassignmentReasonSchema,
  counterStaffId: optionalIdentifierSchema.optional(),
  counterLabel: counterLabelSchema.optional(),
};

export const reassignAppointmentProviderRequestSchema = z
  .object({
    providerId: optionalServicePointIdSchema,
    autoRoute: autoRouteSchema,
    reason: reassignmentReasonSchema,
  })
  .superRefine(refineServicePointSelection);

export type ReassignAppointmentProviderRequest = z.input<
  typeof reassignAppointmentProviderRequestSchema
>;

export const reassignTicketProviderRequestSchema = z
  .object({
    providerId: optionalServicePointIdSchema,
    autoRoute: autoRouteSchema,
    reason: reassignmentReasonSchema,
    expectedVersion: versionSchema.optional(),
  })
  .superRefine(refineServicePointSelection);

export type ReassignTicketProviderRequest = z.input<typeof reassignTicketProviderRequestSchema>;

export const immediateIntakeTicketRequestSchema = z
  .object({
    ...immediateIntakeSelectionShape,
    expectedVersion: versionSchema.optional(),
  })
  .superRefine(refineImmediateIntakeSelection);

export type ImmediateIntakeTicketRequest = z.input<typeof immediateIntakeTicketRequestSchema>;

const optionalReceptionPointIdSchema = z
  .string({ error: 'Điểm tiếp đón không hợp lệ.' })
  .trim()
  .max(100, 'Điểm tiếp đón không hợp lệ.')
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined));

export const immediateIntakeAppointmentRequestSchema = z
  .object({
    appointmentId: optionalAppointmentRefSchema,
    qrToken: optionalAppointmentQrTokenSchema,
    receptionPointId: optionalReceptionPointIdSchema,
    receptionQrToken: optionalReceptionQrTokenSchema,
    ...immediateIntakeSelectionShape,
    expectedVersion: versionSchema.optional(),
  })
  .superRefine((values, context) => {
    refineImmediateIntakeSelection(values, context);
    if (!values.appointmentId && !values.qrToken) {
      context.addIssue({
        code: 'custom',
        path: ['appointmentId'],
        message: 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.',
      });
    }
  });

export type ImmediateIntakeAppointmentRequest = z.input<
  typeof immediateIntakeAppointmentRequestSchema
>;
