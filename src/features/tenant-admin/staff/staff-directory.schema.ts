import { z } from 'zod';

import { serviceResponseSchema } from '@/features/tenant-admin/services/service-catalog.schema';

export const STAFF_ROLES = ['ADMIN', 'COUNTER', 'SERVICE_POINT'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const BACKEND_STAFF_ROLES = ['ADMIN', 'COUNTER', 'SPECIALIST'] as const;
export type BackendStaffRole = (typeof BACKEND_STAFF_ROLES)[number];

export function toBackendStaffRole(role: StaffRole): BackendStaffRole {
  return role === 'SERVICE_POINT' ? 'SPECIALIST' : role;
}

export function fromBackendStaffRole(role: BackendStaffRole): StaffRole {
  return role === 'SPECIALIST' ? 'SERVICE_POINT' : role;
}

export function parseStaffRoleQueryToBackend(
  rawRole: string | null | undefined
): BackendStaffRole | undefined {
  const trimmed = rawRole?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed === 'SERVICE_POINT' || trimmed === 'SPECIALIST') {
    return 'SPECIALIST';
  }
  if (trimmed === 'ADMIN' || trimmed === 'COUNTER') {
    return trimmed;
  }
  return undefined;
}

export const STAFF_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type StaffStatus = (typeof STAFF_STATUSES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  ADMIN: 'Quản trị viên cơ sở',
  COUNTER: 'Nhân viên quầy',
  SERVICE_POINT: 'Điểm phục vụ',
};

export const SERVICE_POINT_NO_LOGIN_CAPTION = 'Danh sách phân ca — không đăng nhập nền tảng';

export const VN_PHONE_PATTERN = /^(0[35789])[0-9]{8}$/;

export const staffResponseSchema = z.object({
  id: z.string().min(1),
  staffCode: z.string().min(1),
  keycloakUserId: z.string().nullable().optional(),
  fullName: z.string().min(1),
  email: z.string().nullable().optional(),
  phoneNumber: z.string().nullable().optional(),
  role: z.enum(STAFF_ROLES),
  status: z.enum(STAFF_STATUSES),
  assignedServices: z.array(serviceResponseSchema).optional().default([]),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export type StaffItem = z.infer<typeof staffResponseSchema>;

export const backendStaffResponseSchema = staffResponseSchema
  .extend({
    role: z.enum(BACKEND_STAFF_ROLES),
  })
  .transform((staff): StaffItem => ({
    ...staff,
    role: fromBackendStaffRole(staff.role),
  }));

export const createStaffSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Họ tên phải có ít nhất 2 ký tự.')
    .max(100, 'Họ tên không được vượt quá 100 ký tự.'),
  email: z
    .string()
    .trim()
    .pipe(z.email({ error: 'Vui lòng nhập địa chỉ email hợp lệ.' })),
  phoneNumber: z
    .string()
    .trim()
    .regex(
      VN_PHONE_PATTERN,
      'Số điện thoại phải gồm 10 chữ số Việt Nam bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
    ),
  role: z.enum(STAFF_ROLES),
  initialPassword: z.string().trim().optional(),
});

export type CreateStaffPayload = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Họ tên phải có ít nhất 2 ký tự.')
    .max(100, 'Họ tên không được vượt quá 100 ký tự.'),
  phoneNumber: z
    .string()
    .trim()
    .regex(
      VN_PHONE_PATTERN,
      'Số điện thoại phải gồm 10 chữ số Việt Nam bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
    ),
  role: z.enum(STAFF_ROLES),
  status: z.enum(STAFF_STATUSES),
});

export type UpdateStaffPayload = z.infer<typeof updateStaffSchema>;

export const assignStaffServicesSchema = z.object({
  serviceIds: z
    .array(z.string().trim().min(1))
    .transform((ids) => Array.from(new Set(ids)))
    .refine((ids) => ids.length >= 1, {
      message: 'Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.',
    }),
});

export type AssignStaffServicesPayload = z.infer<typeof assignStaffServicesSchema>;

export const STAFF_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  STF_001: () => 'Email hoặc thông tin nhân sự đã tồn tại trong cơ sở này.',
  STF_002: () => 'Không tìm thấy nhân sự yêu cầu hoặc nhân sự đã bị xóa.',
  STF_003: () => 'Nhân sự hiện đang ngừng hoạt động nên không thể thực hiện thao tác này.',
  STF_004: () => 'Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.',
  STF_005: () => 'Không thể đồng bộ tài khoản đăng nhập cho nhân sự lúc này. Vui lòng thử lại sau.',
  STF_006: () =>
    'Không thể ngừng hoạt động nhân sự vì vẫn còn ca làm việc đã lên lịch hoặc lịch hẹn sắp tới.',
  STF_007: () =>
    'Không thể xóa vĩnh viễn nhân sự đã có lịch sử phục vụ hoặc đánh giá. Vui lòng chuyển nhân sự sang trạng thái ngừng hoạt động.',
  SVC_002: () => 'Một hoặc nhiều dịch vụ được chọn không tồn tại hoặc đã ngừng hoạt động.',
};
