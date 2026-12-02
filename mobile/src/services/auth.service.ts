import type {
  Account,
  APIResponse,
  AuthResult,
  ChangePasswordInput,
  EmailInput,
  LoginInput,
  RegisterCustomerInput,
  RegisterResult,
  ResetPasswordInput,
  SessionInfo,
  UpdateProfileInput,
  VerifyEmailInput,
} from "@stayreco/shared";
import { apiService, multipart } from "./ApiService";

/** JPEG, PNG hoặc WebP, tối đa 10MB (field `file`); ảnh mới thay ảnh cũ. */
export const uploadAvatar = async (form: FormData): Promise<Account> => {
  const { data } = await apiService.post<APIResponse<Account>>("/me/avatar", form, multipart);
  return data.data;
};

export const deleteAvatar = async (): Promise<void> => {
  await apiService.delete("/me/avatar");
};

export const login = async (payload: LoginInput): Promise<APIResponse<AuthResult>> => {
  const { data } = await apiService.post<APIResponse<AuthResult>>("/auth/login", payload);
  return data;
};

// shortcut: kiểu payload viết tay vì nhánh này chưa có `GoogleSignInInput`/`AppleSignInInput` của shared (PR #173); đổi sang kiểu shared khi merge develop.
/** ID token Google; email chưa có tài khoản thì tạo customer mới. Kết quả giống login. */
export const googleSignIn = async (payload: { idToken: string }): Promise<APIResponse<AuthResult>> => {
  const { data } = await apiService.post<APIResponse<AuthResult>>("/auth/google", payload);
  return data;
};

/** Identity token Apple; `fullName` chỉ Apple trả ở lần đăng nhập đầu tiên. */
export const appleSignIn = async (payload: {
  identityToken: string;
  fullName?: string;
}): Promise<APIResponse<AuthResult>> => {
  const { data } = await apiService.post<APIResponse<AuthResult>>("/auth/apple", payload);
  return data;
};

/** Tạo tài khoản PENDING_VERIFICATION và gửi mã 6 số qua email; chưa cấp token. */
export const registerCustomer = async (
  payload: RegisterCustomerInput,
): Promise<APIResponse<RegisterResult>> => {
  const { data } = await apiService.post<APIResponse<RegisterResult>>("/auth/register/customer", payload);
  return data;
};

/** Xác thực mã 6 số và đăng nhập luôn (kết quả giống login). */
export const verifyEmail = async (payload: VerifyEmailInput): Promise<APIResponse<AuthResult>> => {
  const { data } = await apiService.post<APIResponse<AuthResult>>("/auth/verify-email", payload);
  return data;
};

export const resendVerification = async (payload: EmailInput): Promise<void> => {
  await apiService.post("/auth/resend-verification", payload);
};

export const forgotPassword = async (payload: EmailInput): Promise<void> => {
  await apiService.post("/auth/forgot-password", payload);
};

/** Token lấy từ liên kết trong email, hiệu lực 30 phút. */
export const resetPassword = async (payload: ResetPasswordInput): Promise<void> => {
  await apiService.post("/auth/reset-password", payload);
};

export const getMe = async (): Promise<APIResponse<Account>> => {
  const { data } = await apiService.get<APIResponse<Account>>("/auth/me");
  return data;
};

/** `everywhere`: đăng xuất mọi thiết bị, kể cả máy này. */
export const logout = async (everywhere = false): Promise<void> => {
  await apiService.post(everywhere ? "/auth/logout-all" : "/auth/logout");
};

/** Các thiết bị đang đăng nhập; `current` là máy này. */
export const getSessions = async (): Promise<SessionInfo[]> => {
  const { data } = await apiService.get<APIResponse<SessionInfo[]>>("/auth/sessions");
  return data.data;
};

export const revokeSession = async (sessionId: string): Promise<void> => {
  await apiService.delete(`/auth/sessions/${sessionId}`);
};

/** Giữ phiên trên máy này, đăng xuất các thiết bị khác. */
export const changePassword = async (payload: ChangePasswordInput): Promise<void> => {
  await apiService.post("/auth/change-password", payload);
};

/** Field của role khác trả VALIDATION_ERROR: customer chỉ gửi fullName, phone, dateOfBirth, gender, nationality. */
export const updateProfile = async (payload: UpdateProfileInput): Promise<Account> => {
  const { data } = await apiService.patch<APIResponse<Account>>("/me/profile", payload);
  return data.data;
};
