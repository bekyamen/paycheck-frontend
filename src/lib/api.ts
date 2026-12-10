const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "";

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("cf_token");
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: HeadersInit
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extraHeaders as Record<string, string>),
  };

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      cache: method === "GET" ? "no-store" : "default",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Network error. Please check your internet connection and try again.");
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    let msg = data?.error || data?.message || `Request failed (${res.status})`;
    if (data?.details) {
      try {
        const issues = typeof data.details === "string" ? JSON.parse(data.details) : data.details;
        if (Array.isArray(issues)) {
          msg = issues.map((i: { message: string }) => i.message).join(", ");
        }
      } catch {
        msg = `${msg}: ${data.details}`;
      }
    }
    const err = new Error(msg) as Error & {
      verificationResult?: unknown;
      statusCode?: number;
      data?: Record<string, unknown>;
    };
    err.statusCode = res.status;
    err.data = data;
    if (data && typeof data === "object" && "status" in data) {
      err.verificationResult = data;
    }
    throw err;
  }

  return data as T;
}

// ── Auth ──────────────────────────────────────────────────────────────────────
export interface UserProfile {
  id: string;
  fullName: string;
  phone: string | null;
  role: string;
  isAdmin?: boolean;
  accountType?: string | null;
  businessName?: string | null;
  organizationId?: string;
  organizationName?: string;
  branchId?: string | null;
  branchName?: string | null;
  branchCount?: number | null;
  declaredBranchCount?: number | null;
  needsBranchSetup?: boolean;
  branch?: { id: string; name: string } | null;
  telegramId?: string | null;
  telegramLinked?: boolean;
  accountsCount?: number;
  cashiersCount?: number;
}

export interface MiniAppAuthResponse {
  token?: string;
  needsRegistration?: boolean;
  user?: UserProfile;
}

export function miniappAuth(initData: string): Promise<MiniAppAuthResponse> {
  return request("POST", "/api/miniapp/auth", { initData });
}

export function miniappLink(initData: string): Promise<{ ok: boolean }> {
  return request("POST", "/api/miniapp/link", { initData });
}

export function miniappUnlink(): Promise<{ ok: boolean; message: string }> {
  return request("POST", "/api/miniapp/unlink");
}

export interface TelegramPhoneLoginPayload {
  initData: string;
  phone?: string;
  contact?: {
    phone_number?: string;
    first_name?: string;
    last_name?: string;
    user_id?: number | string;
  };
  response?: string;
}

export function telegramPhoneLogin(
  payload: TelegramPhoneLoginPayload
): Promise<{ message: string; token: string; user: UserProfile }> {
  return request("POST", "/api/auth/telegram-login", payload);
}

function getTgInitData(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return window.Telegram?.WebApp?.initData || undefined;
}

export function getMe(): Promise<{ user: UserProfile }> {
  return request("GET", "/api/auth/me");
}

export interface RegisterPayload {
  fullName: string;
  phone: string;
  accountType: "business" | "personal";
  businessName?: string;
  branchCount?: number;
  contact?: {
    phone_number?: string;
    first_name?: string;
    last_name?: string;
    user_id?: number | string;
  };
  initData?: string;
}

export function register(
  payload: RegisterPayload
): Promise<{ message: string; token: string; user: UserProfile }> {
  return request("POST", "/api/auth/register", {
    ...payload,
    initData: payload.initData || getTgInitData(),
  });
}

export function login(
  phone: string,
  pinCode: string,
  initData?: string
): Promise<{ message: string; token: string; user: UserProfile }> {
  return request("POST", "/api/auth/login", {
    phone,
    pinCode,
    initData: initData || getTgInitData(),
  });
}

export interface CashierPasswordLoginPayload {
  password: string;
  fullName?: string;
  branchId?: string;
  initData?: string;
}

export type CashierInfo = UserProfile;

export function cashierPasswordLogin(
  payload: CashierPasswordLoginPayload
): Promise<{ message: string; token: string; cashier: UserProfile; user: UserProfile }> {
  return request("POST", "/api/auth/cashier-login", {
    ...payload,
    initData: payload.initData || getTgInitData(),
  });
}

export function cashierTokenLogin(payload: { pin: string; branchId?: string }): Promise<{ token: string; cashier: UserProfile }> {
  return cashierPasswordLogin({ password: payload.pin, branchId: payload.branchId });
}

export function logout(): Promise<{ message: string }> {
  return request("POST", "/api/auth/logout");
}

// ── Receiving Accounts ────────────────────────────────────────────────────────
export interface BankAccount {
  id: string;
  organizationId?: string;
  bankName: "CBE" | "TELEBIRR" | "AWASH" | "DASHEN" | "CBE_BIRR" | "BOA" | string;
  accountNumber: string;
  accountHolderName: string;
  isActive: boolean;
  createdAt: string;
}

export interface AccountsResponse {
  accounts: BankAccount[];
  grouped: {
    CBE?: BankAccount[];
    TELEBIRR?: BankAccount[];
    AWASH?: BankAccount[];
    DASHEN?: BankAccount[];
    CBE_BIRR?: BankAccount[];
    BOA?: BankAccount[];
    [key: string]: BankAccount[] | undefined;
  };
}

export async function getAccounts(): Promise<AccountsResponse> {
  const data = await request<AccountsResponse>("GET", "/api/settings/accounts");
  return {
    accounts: Array.isArray(data?.accounts) ? data.accounts : [],
    grouped: data?.grouped || { CBE: [], TELEBIRR: [], AWASH: [], DASHEN: [], CBE_BIRR: [], BOA: [] },
  };
}

export interface AddAccountPayload {
  bankName: string;
  accountNumber: string;
  accountHolderName: string;
}

export async function addAccount(payload: AddAccountPayload): Promise<{ message: string; account: BankAccount }> {
  return request("POST", "/api/settings/accounts", payload);
}

export async function updateAccount(id: string, accountHolderName: string): Promise<{ message: string; account: BankAccount }> {
  return request("PATCH", `/api/settings/accounts/${id}`, { accountHolderName });
}

export async function toggleAccount(id: string, isActive: boolean): Promise<{ message: string; account: BankAccount }> {
  return request("PATCH", `/api/settings/accounts/${id}/toggle`, { isActive });
}

export async function deleteAccount(id: string): Promise<{ message: string; ok: boolean }> {
  return request("DELETE", `/api/settings/accounts/${id}`);
}

// ── Branches Management ───────────────────────────────────────────────────────
export interface BranchItem {
  id: string;
  name: string;
  location: string | null;
  phone: string | null;
  email: string | null;
  status: "ACTIVE" | "INACTIVE" | string;
  staffCount: number;
  verificationCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BranchListResponse {
  branches: BranchItem[];
  branchCount: number;
  declaredBranchCount: number | null;
  maxBranchesAllowed: number | null;
  planCode: string;
  planName: string;
}

export interface CreateBranchPayload {
  name: string;
  location?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: "ACTIVE" | "INACTIVE";
}

export interface UpdateBranchPayload {
  name?: string;
  location?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: "ACTIVE" | "INACTIVE";
}

export async function getBranches(): Promise<BranchListResponse> {
  return request<BranchListResponse>("GET", "/api/branches");
}

export async function createBranch(payload: CreateBranchPayload): Promise<{
  branch: BranchItem;
  branchCount: number;
  declaredBranchCount: number | null;
  maxBranchesAllowed: number | null;
}> {
  return request("POST", "/api/branches", payload);
}

export async function updateBranch(
  id: string,
  payload: UpdateBranchPayload
): Promise<{ branch: BranchItem }> {
  return request("PATCH", `/api/branches/${id}`, payload);
}

export async function deleteBranch(
  id: string,
  options?: { confirmArchive?: boolean; reassignToBranchId?: string }
): Promise<{ message: string; archivedId: string; branchCount: number; reassignedToBranchId: string | null }> {
  return request("DELETE", `/api/branches/${id}`, options || {});
}

// ── Cashiers Management ───────────────────────────────────────────────────────
export interface CashierItem {
  id: string;
  fullName: string;
  role: string;
  branchId: string | null;
  branchName: string | null;
  isActive: boolean;
  createdAt: string;
}

export async function getCashiers(): Promise<CashierItem[]> {
  const data = await request<{ cashiers?: CashierItem[] }>("GET", "/api/cashiers");
  return Array.isArray(data?.cashiers) ? data.cashiers : [];
}

export interface CreateCashierPayload {
  fullName: string;
  password: string;
  branchId?: string | null;
}

export async function createCashier(payload: CreateCashierPayload): Promise<{ message: string; cashier: CashierItem }> {
  return request("POST", "/api/cashiers", payload);
}

export interface UpdateCashierPayload {
  fullName?: string;
  password?: string;
  active?: boolean;
  branchId?: string | null;
}

export async function updateCashier(id: string, payload: UpdateCashierPayload): Promise<{ message: string; cashier: CashierItem }> {
  return request("PATCH", `/api/cashiers/${id}`, payload);
}

export async function setCashierStatus(id: string, active: boolean): Promise<{ message: string; cashier: CashierItem }> {
  return request("PATCH", `/api/cashiers/${id}/status`, { active });
}

export async function deleteCashier(id: string): Promise<{ message: string; ok: boolean }> {
  return request("DELETE", `/api/cashiers/${id}`);
}

// ── Payment Verification ──────────────────────────────────────────────────────
export interface VerificationResult {
  id?: string;
  status:
    | "VERIFIED"
    | "FLAGGED_DUPLICATE"
    | "AMOUNT_MISMATCH"
    | "INVALID"
    | "INVALID_RECEIPT"
    | "FAILED_UPSTREAM"
    | "NEEDS_REVIEW"
    | "NEEDS_INPUT"
    | string;
  code?: string;
  awashResult?: string;
  mismatchReason?: string;
  shortfall?: number;
  provider?: string;
  txnReference?: string;
  reference?: string;
  to_name?: string;
  amount?: number | string;
  settledAmount?: number | string;
  expectedAmount?: number | string;
  payerName?: string;
  payerPhone?: string;
  senderAccount?: string;
  receiverName?: string;
  receiverParty?: string;
  accountHolderName?: string;
  receivingAccount?: string;
  transactionType?: string;
  transactionDate?: string;
  verifiedAt?: string;
  message?: string;
  raw?: any;
}

export function verifyManual(payload: {
  provider: string;
  txnReference: string;
  amount?: number;
  expectedAmount?: number;
  senderAccount?: string;
  payerPhone?: string;
}): Promise<VerificationResult> {
  return request("POST", "/api/verify/manual", payload);
}

export function verifyText(payload: {
  rawText: string;
  expectedAmount?: number;
}): Promise<VerificationResult> {
  return request("POST", "/api/verify/text", payload);
}

export function verifyUrl(payload: {
  receiptUrl: string;
  expectedAmount?: number;
}): Promise<VerificationResult> {
  return request("POST", "/api/verify/url", payload);
}

export async function verifyImage(file: File, expectedAmount?: number, provider?: string): Promise<VerificationResult> {
  return verifyImageWithProgress(file, expectedAmount, provider);
}

/**
 * Direct PayProof API Verification for TELEBIRR, AWASH, DASHEN, and CBE_BIRR receipts.
 * Commercial Bank of Ethiopia (CBE) and Bank of Abyssinia (BOA) never use PayProof.
 */
export async function verifyTelebirrReceiptPayProof(
  file: File,
  expectedAmount?: number,
  onStage?: (stage: "reading" | "checking_bank") => void,
  provider: "TELEBIRR" | "AWASH" | "DASHEN" | "CBE_BIRR" = "TELEBIRR",
  qrPayload?: string,
  liveCapture?: boolean
): Promise<VerificationResult> {
  const token = getToken();
  const formData = new FormData();
  formData.append("receipt", file);
  if (expectedAmount) {
    formData.append("expectedAmount", expectedAmount.toString());
  }
  formData.append("provider", provider);
  if (qrPayload) {
    formData.append("qrPayload", qrPayload);
  }
  if (liveCapture) {
    formData.append("liveCapture", "1");
  }

  const useStream = Boolean(onStage);
  const url = `${BASE_URL}/api/verify-receipt${useStream ? "?stream=1" : ""}`;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (useStream) headers.Accept = "application/x-ndjson";

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: formData,
    });
  } catch {
    throw new Error("Could not connect to the Telebirr verification server. Please check your internet connection.");
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();

  if (useStream && contentType.includes("application/x-ndjson") && res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalHttpStatus = res.status;
    let finalResult: VerificationResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed) as {
            stage?: "reading" | "checking_bank";
            done?: boolean;
            httpStatus?: number;
            result?: VerificationResult & { error?: string };
          };
          if (evt.stage && onStage) {
            onStage(evt.stage);
          } else if (evt.done && evt.result) {
            finalHttpStatus = evt.httpStatus || 200;
            finalResult = evt.result;
          }
        } catch {}
      }
    }

    if (buffer.trim()) {
      try {
        const evt = JSON.parse(buffer.trim());
        if (evt.done && evt.result) {
          finalHttpStatus = evt.httpStatus || 200;
          finalResult = evt.result;
        }
      } catch {}
    }

    if (!finalResult) {
      throw new Error("Could not verify receipt right now. Please try again.");
    }
    const maybeErr = (finalResult as VerificationResult & { error?: string }).error;
    if (!finalResult.status && (finalHttpStatus >= 400 || maybeErr)) {
      throw new Error(maybeErr || finalResult.message || "Telebirr verification failed");
    }
    return finalResult;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.status) {
    throw new Error(data?.error || data?.message || "Telebirr verification failed");
  }
  return data as VerificationResult;
}

export async function verifyImageWithProgress(
  file: File,
  expectedAmount?: number,
  provider?: string,
  onStage?: (stage: "reading" | "checking_bank") => void,
  qrPayload?: string,
  liveCapture?: boolean,
  providerHint?: string
): Promise<VerificationResult> {
  // If explicitly Telebirr, Awash, Dashen, or CBE Birr, route through PayProof dedicated endpoint
  const upperProvider = provider?.toUpperCase();
  if (
    upperProvider === "TELEBIRR" ||
    upperProvider === "AWASH" ||
    upperProvider === "DASHEN" ||
    upperProvider === "CBE_BIRR"
  ) {
    return verifyTelebirrReceiptPayProof(file, expectedAmount, onStage, upperProvider, qrPayload, liveCapture);
  }

  const token = getToken();
  const formData = new FormData();
  formData.append("receipt", file);
  if (expectedAmount) {
    formData.append("expectedAmount", expectedAmount.toString());
  }
  if (provider) {
    formData.append("provider", provider);
  }
  if (providerHint) {
    formData.append("providerHint", providerHint);
  }
  if (qrPayload) {
    formData.append("qrPayload", qrPayload);
  }
  if (liveCapture) {
    formData.append("liveCapture", "1");
  }

  const useStream = Boolean(onStage);
  const url = `${BASE_URL}/api/verify/image${useStream ? "?stream=1" : ""}`;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (useStream) headers.Accept = "application/x-ndjson";

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: formData,
    });
  } catch {
    throw new Error("Could not connect to the verification server. Please check your internet connection.");
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();

  if (useStream && contentType.includes("application/x-ndjson") && res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalHttpStatus = res.status;
    let finalResult: VerificationResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed) as {
            stage?: "reading" | "checking_bank";
            done?: boolean;
            httpStatus?: number;
            result?: VerificationResult & { error?: string };
          };
          if (evt.stage && onStage) {
            onStage(evt.stage);
          } else if (evt.done && evt.result) {
            finalHttpStatus = evt.httpStatus || 200;
            finalResult = evt.result;
          }
        } catch {
          // ignore malformed line
        }
      }
    }

    if (buffer.trim()) {
      try {
        const evt = JSON.parse(buffer.trim());
        if (evt.done && evt.result) {
          finalHttpStatus = evt.httpStatus || 200;
          finalResult = evt.result;
        }
      } catch {
        // ignore trailing partial
      }
    }

    if (!finalResult) {
      throw new Error("Could not verify receipt right now. Please try again.");
    }
    const maybeErr = (finalResult as VerificationResult & { error?: string }).error;
    if (!finalResult.status && (finalHttpStatus >= 400 || maybeErr)) {
      throw new Error(maybeErr || finalResult.message || "Image verification failed");
    }
    return finalResult;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok && !data?.status) {
    throw new Error(data?.error || data?.message || "Image verification failed");
  }
  return data as VerificationResult;
}

export type VerificationHistoryRange = "today" | "week" | "month" | "all";

export interface VerificationHistoryItem {
  id: string;
  provider: string;
  txnReference: string;
  amount: number;
  expectedAmount: number | null;
  payerName: string | null;
  payerPhone: string | null;
  receivingAccount: string | null;
  status: string;
  verifiedAt: string | null;
  createdAt: string;
}

export interface VerificationHistoryResponse {
  range: VerificationHistoryRange;
  summary: {
    totalAmount: number;
    totalCount: number;
    byProvider: Record<string, { amount: number; count: number }>;
  };
  recent: VerificationHistoryItem[];
}

export function getVerificationHistory(
  range: VerificationHistoryRange = "today",
  limit = 15
): Promise<VerificationHistoryResponse> {
  return request(
    "GET",
    `/api/verify/history?range=${encodeURIComponent(range)}&limit=${encodeURIComponent(String(limit))}&_t=${Date.now()}`
  );
}

// ── Plans, Usage & Top-Up Billing ─────────────────────────────────────────────
export interface PublicPlanOption {
  billingCycleMonths: 1 | 3 | 12;
  priceEtb: number;
  verificationsPerMonth: number;
}

export interface PublicPlan {
  code: "FREE" | "BASIC" | "BUSINESS";
  name: string;
  nameAm: string;
  monthlyVerifications: number;
  options: PublicPlanOption[];
}

export interface PublicTopupPack {
  code: "PACK_250" | "PACK_500" | "PACK_1000";
  name: string;
  nameAm: string;
  priceEtb: number;
  verifications: number;
  expiryMonths: number;
}

export interface BillingCatalog {
  plans: PublicPlan[];
  packs: PublicTopupPack[];
  expiryMonths: number;
  rolloverEnabled: boolean;
  paymentAccounts: Array<{
    provider: "CBE" | "TELEBIRR";
    accountNumber: string;
    accountHolderName: string;
  }>;
}

export interface ActivePackSummary {
  id: string;
  packCode: string;
  remainingCredits: number;
  totalCredits: number;
  expiresAt: string | null;
}

export interface QuotaBalanceSummary {
  organizationId: string;
  planCode: "FREE" | "BASIC" | "BUSINESS";
  planName: string;
  planNameAm: string;
  billingCycleMonths: number;
  status: string;
  monthlyAllowance: number;
  carriedOver: number;
  usedInPeriod: number;
  planRemaining: number;
  topupRemaining: number;
  totalRemaining: number;
  monthlyResetAt: string;
  periodEnd: string;
  pendingPlanCode: string | null;
  pendingBillingCycleMonths: number | null;
  rolloverEnabled: boolean;
  activePacks: ActivePackSummary[];
}

export interface UsageLedgerEntry {
  id: string;
  entryType: string;
  allowanceSource: string;
  delta: number;
  balanceAfter: number;
  provider?: string | null;
  txnReference?: string | null;
  verificationResult?: string | null;
  reason: string;
  createdAt: string;
}

export interface BillingPaymentSummary {
  id: string;
  kind: string;
  targetCode: string;
  billingCycleMonths: number;
  amountEtb: number;
  requiredAmountEtb?: number;
  provider: string;
  txnReference: string;
  status: string;
  rejectionReason?: string | null;
  purchaseIntentId?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

export function getBillingCatalog(): Promise<BillingCatalog> {
  return request("GET", "/api/billing/catalog");
}

export function getBillingBalance(): Promise<{
  balance: QuotaBalanceSummary;
  recentLedger: UsageLedgerEntry[];
  recentPayments?: BillingPaymentSummary[];
}> {
  return request("GET", `/api/billing/balance?_t=${Date.now()}`);
}

export function changeBillingPlan(payload: {
  planCode: "FREE" | "BASIC" | "BUSINESS";
  billingCycleMonths?: 1 | 3 | 12;
}): Promise<{
  ok: boolean;
  requiresPayment?: boolean;
  amountEtb?: number;
  immediate?: boolean;
  effectiveAt?: string;
  balance?: QuotaBalanceSummary;
}> {
  return request("POST", "/api/billing/change-plan", {
    ...payload,
    initData: getTgInitData(),
  });
}

export function createBillingPurchaseIntent(payload: {
  kind: "SUBSCRIPTION" | "TOPUP_PACK";
  targetCode: string;
  billingCycleMonths?: 1 | 3 | 12;
}): Promise<{
  intent: {
    id: string;
    kind: string;
    targetCode: string;
    billingCycleMonths: number;
    requiredAmountEtb: number;
    paidAmountEtb: number;
    status: string;
    createdAt: string;
  };
  accounts: Array<{ provider: "CBE" | "TELEBIRR"; accountNumber: string; accountHolderName: string }>;
}> {
  return request("POST", "/api/billing/intent", {
    ...payload,
    initData: getTgInitData(),
  });
}

export function submitBillingPayment(payload: {
  kind?: "SUBSCRIPTION" | "TOPUP_PACK";
  targetCode?: string;
  billingCycleMonths?: 1 | 3 | 12;
  provider: "CBE" | "TELEBIRR";
  txnReference?: string;
  proofText?: string;
  purchaseIntentId?: string;
}): Promise<{
  message: string;
  pending?: boolean;
  code?: string;
  paymentId?: string;
  balance?: QuotaBalanceSummary;
  overpaymentEtb?: number;
  switchedFromSelected?: boolean;
  fallbackNotice?: string;
}> {
  return request("POST", "/api/billing/pay", {
    ...payload,
    initData: getTgInitData(),
  });
}

// ── Owner Transaction Report ─────────────────────────────────────────────────

export type OwnerReportRange = "today" | "7d" | "30d" | "all" | "custom";

export interface OwnerReportBranchOption {
  id: string;
  name: string;
  location: string | null;
  status: string;
}

export interface OwnerReportProviderBreakdown {
  provider: string;
  label: string;
  totalRequests: number;
  verifiedCount: number;
  verifiedAmountEtb: number;
  duplicateCount: number;
  mismatchCount: number;
  unverifiableCount: number;
  failedCount: number;
}

export interface CashierBreakdownRow {
  cashierId: string;
  fullName: string;
  role: string;
  phone: string | null;
  isActive: boolean;
  branchId: string | null;
  branchName: string;
  totalRequests: number;
  verifiedCount: number;
  verifiedAmountEtb: number;
  duplicateCount: number;
  mismatchCount: number;
  unverifiableCount: number;
  failedCount: number;
  successRatePct: number;
  amountSharePct: number;
  lastActiveAt: string | null;
  byProvider: Array<{
    provider: string;
    label: string;
    totalRequests: number;
    verifiedCount: number;
    verifiedAmountEtb: number;
  }>;
}

export interface OwnerTransactionRow {
  id: string;
  provider: string;
  providerLabel: string;
  txnReference: string;
  amount: number;
  expectedAmount: number | null;
  payerName: string | null;
  payerPhone: string | null;
  receivingAccount: string | null;
  status: string;
  outcomeBucket: "VERIFIED" | "FAILED" | "UNVERIFIABLE";
  resultCode: string | null;
  mismatchReason: string | null;
  branchId: string | null;
  branchName: string;
  cashierId: string;
  cashierName: string;
  cashierRole: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface OwnerTransactionReportResult {
  window: {
    range: OwnerReportRange;
    startDate: string | null;
    endDate: string | null;
    periodDays: number | null;
  };
  filters: {
    branchId: string;
    cashierId: string;
    provider: string;
    status: string;
  };
  branches: OwnerReportBranchOption[];
  summary: {
    totalRequests: number;
    verifiedCount: number;
    verifiedAmountEtb: number;
    duplicateCount: number;
    mismatchCount: number;
    unverifiableCount: number;
    failedCount: number;
    successRatePct: number;
    activeCashiersCount: number;
    totalCashiersCount: number;
  };
  byProvider: OwnerReportProviderBreakdown[];
  cashiers: CashierBreakdownRow[];
  transactionsTotalMatched: number;
  transactions: OwnerTransactionRow[];
}

export function getOwnerTransactionReport(params?: {
  range?: OwnerReportRange;
  startDate?: string;
  endDate?: string;
  branchId?: string;
  cashierId?: string;
  provider?: string;
  status?: string;
  limit?: number;
}): Promise<OwnerTransactionReportResult> {
  const sp = new URLSearchParams();
  if (params?.range) sp.set("range", params.range);
  if (params?.startDate) sp.set("startDate", params.startDate);
  if (params?.endDate) sp.set("endDate", params.endDate);
  if (params?.branchId && params.branchId !== "all") sp.set("branchId", params.branchId);
  if (params?.cashierId && params.cashierId !== "all") sp.set("cashierId", params.cashierId);
  if (params?.provider && params.provider !== "ALL") sp.set("provider", params.provider);
  if (params?.status && params.status !== "ALL") sp.set("status", params.status);
  if (params?.limit) sp.set("limit", String(params.limit));
  sp.set("_t", String(Date.now()));
  return request("GET", `/api/reports/transactions?${sp.toString()}`);
}
