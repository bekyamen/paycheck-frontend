"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type {
  UserProfile,
  VerificationResult,
  VerificationHistoryRange,
  VerificationHistoryItem,
} from "@/lib/api";
import {
  verifyManual,
  verifyText,
  verifyUrl,
  verifyImageWithProgress,
  getVerificationHistory,
} from "@/lib/api";
import { compressReceiptImage } from "@/lib/imageCompressor";
import { detectQrInReceiptFile } from "@/lib/qrClientDetector";
import { haptic } from "@/lib/telegram";
import LiveReceiptScanner from "@/components/ui/LiveReceiptScanner";
import { BankLogo } from "@/components/ui/BankLogos";
import {
  formatGregorianDateTime,
  formatEthiopianDateTime,
  formatRelativeFromVerification,
} from "@/lib/dateUtils";

interface VerifyPaymentScreenProps {
  user: UserProfile;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  onLogout?: () => void;
  onBack?: () => void;
  onOpenPlans?: () => void;
  onScannerOpenChange?: (open: boolean) => void;
}

type VerifyTab = "photo" | "ref";
type RefSubMode = "manual" | "sms";

const RANGE_META: Record<VerificationHistoryRange, { btn: string; caption: string }> = {
  today: { btn: "Today", caption: "Verified today" },
  week: { btn: "Last 7 days", caption: "Verified (7d)" },
  month: { btn: "Last 30 days", caption: "Verified (30d)" },
  all: { btn: "All time", caption: "Verified total" },
};

function formatEtbAmount(num: number): string {
  if (!Number.isFinite(num)) return "0.00";
  return num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatRecentTimestamp(isoStr: string | null): { dateText: string; agoText: string } {
  if (!isoStr) return { dateText: "—", agoText: "" };
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return { dateText: "—", agoText: "" };

  const dateText = d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const diffMin = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60000));
  let agoText = "Just now";
  if (diffMin >= 1440) {
    const days = Math.floor(diffMin / 1440);
    const hrs = Math.floor((diffMin % 1440) / 60);
    agoText = `${days}d ${hrs}h ago`;
  } else if (diffMin >= 60) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    agoText = `${hrs}h ${mins}m ago`;
  } else if (diffMin >= 1) {
    agoText = `${diffMin}m ago`;
  }
  return { dateText, agoText };
}

function ProviderBadgeIcon({ provider, size = 26 }: { provider: string; size?: number }) {
  return <BankLogo bank={provider} size={size} />;
}

export default function VerifyPaymentScreen({
  user,
  showToast,
  onLogout,
  onBack,
  onOpenPlans,
  onScannerOpenChange,
}: VerifyPaymentScreenProps) {
  const [tab, setTab] = useState<VerifyTab>("photo");
  const [refSubMode, setRefSubMode] = useState<RefSubMode>("manual");
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  const openScanner = useCallback(() => {
    setIsScannerOpen(true);
    onScannerOpenChange?.(true);
  }, [onScannerOpenChange]);

  const closeScanner = useCallback(() => {
    setIsScannerOpen(false);
    onScannerOpenChange?.(false);
  }, [onScannerOpenChange]);

  // Date filter + summary gauge + recent feed
  const [range, setRange] = useState<VerificationHistoryRange>("today");
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [summaryAmount, setSummaryAmount] = useState(0);
  const [summaryCount, setSummaryCount] = useState(0);
  const [byProvider, setByProvider] = useState<Record<string, { amount: number; count: number }>>({});
  const [recentItems, setRecentItems] = useState<VerificationHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  // Quick photo upload & staged gallery preview state
  const [uploadingImage, setUploadingImage] = useState(false);
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [stagedCaption, setStagedCaption] = useState<string>("");
  const [stagedProvider, setStagedProvider] = useState<"CBE" | "TELEBIRR" | "AWASH" | "DASHEN" | "CBE_BIRR" | "BOA" | undefined>(undefined);
  const [stagedQrPayload, setStagedQrPayload] = useState<string | undefined>(undefined);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const stagedPreviewUrlRef = useRef<string | null>(null);
  const qrScanTokenRef = useRef<number>(0);
  const dateMenuRef = useRef<HTMLDivElement | null>(null);
  const recentItemsRef = useRef<VerificationHistoryItem[]>([]);
  const pendingLocalRef = useRef<VerificationHistoryItem[]>([]);

  useEffect(() => {
    return () => {
      if (stagedPreviewUrlRef.current) {
        URL.revokeObjectURL(stagedPreviewUrlRef.current);
        stagedPreviewUrlRef.current = null;
      }
    };
  }, []);

  // Reference / SMS form state
  const [provider, setProvider] = useState<"CBE" | "TELEBIRR" | "AWASH" | "DASHEN" | "CBE_BIRR" | "BOA" | "">("");
  const [providerError, setProviderError] = useState("");
  const [txnReference, setTxnReference] = useState("");
  const [boaSenderSuffix, setBoaSenderSuffix] = useState("");
  const [boaPromptSuffix, setBoaPromptSuffix] = useState("");
  const [amount, setAmount] = useState("");
  const [smsText, setSmsText] = useState("");
  const [smsExpectedAmount, setSmsExpectedAmount] = useState("");

  // Active result card
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);

  const mergeServerHistory = useCallback((data: Awaited<ReturnType<typeof getVerificationHistory>>) => {
    const serverRecent = Array.isArray(data?.recent) ? data.recent : [];
    const serverKeys = new Set(
      serverRecent.map((item) => `${String(item.provider).toUpperCase()}:${item.txnReference}`)
    );

    const nowMs = Date.now();
    const pendingLocal = pendingLocalRef.current.filter(
      (item) =>
        nowMs - new Date(item.createdAt).getTime() < 60000 &&
        !serverKeys.has(`${String(item.provider).toUpperCase()}:${item.txnReference}`)
    );
    pendingLocalRef.current = pendingLocal;

    const merged = [...pendingLocal, ...serverRecent].slice(0, 15);
    recentItemsRef.current = merged;
    setRecentItems(merged);

    let totalAmt = Number(data?.summary?.totalAmount || 0);
    let totalCnt = Number(data?.summary?.totalCount || 0);
    const nextByProv: Record<string, { amount: number; count: number }> = {
      ...(data?.summary?.byProvider || {}),
    };

    for (const item of pendingLocal) {
      if (item.status === "VERIFIED" && item.amount > 0) {
        totalAmt += item.amount;
        totalCnt += 1;
        const prev = nextByProv[item.provider] || { amount: 0, count: 0 };
        nextByProv[item.provider] = {
          amount: Number(prev.amount || 0) + item.amount,
          count: Number(prev.count || 0) + 1,
        };
      }
    }

    setSummaryAmount(totalAmt);
    setSummaryCount(totalCnt);
    setByProvider(nextByProv);
  }, []);

  const loadHistory = useCallback(
    async (targetRange: VerificationHistoryRange) => {
      try {
        const data = await getVerificationHistory(targetRange, 15);
        mergeServerHistory(data);
      } catch {
        // Keep optimistic UI items intact if history endpoint fails temporarily
      } finally {
        setHistoryLoading(false);
      }
    },
    [mergeServerHistory]
  );

  const applyVerificationInstant = useCallback(
    (res: VerificationResult, targetRange: VerificationHistoryRange) => {
      const prov = String(res.provider || "").toUpperCase();
      const ref = res.txnReference || res.reference ? String(res.txnReference || res.reference) : "";
      if (!ref && res.status !== "VERIFIED") return;

      const existing = recentItemsRef.current.find(
        (item) =>
          (res.id && item.id === res.id) ||
          (ref && item.txnReference === ref && String(item.provider).toUpperCase() === (prov || "CBE"))
      );
      const wasAlreadyVerified = Boolean(existing && existing.status === "VERIFIED");

      const nowIso = new Date().toISOString();
      const amountNum = Number(res.amount || 0);
      const newItem: VerificationHistoryItem = {
        id: res.id || existing?.id || `local-${Date.now()}`,
        provider: prov && prov !== "UNKNOWN" ? prov : existing?.provider || "CBE",
        txnReference: ref || existing?.txnReference || "—",
        amount: Number.isFinite(amountNum) ? amountNum : 0,
        expectedAmount:
          res.expectedAmount !== undefined && res.expectedAmount !== null ? Number(res.expectedAmount) : null,
        payerName: res.payerName || existing?.payerName || null,
        payerPhone: res.payerPhone || existing?.payerPhone || null,
        receivingAccount: res.receivingAccount || existing?.receivingAccount || null,
        status: res.status,
        verifiedAt: res.verifiedAt || (res.status === "VERIFIED" ? nowIso : existing?.verifiedAt || null),
        createdAt: existing?.createdAt || nowIso,
      };

      const nextPending = pendingLocalRef.current.filter(
        (item) => !(item.txnReference === newItem.txnReference && item.provider === newItem.provider)
      );
      nextPending.unshift(newItem);
      pendingLocalRef.current = nextPending.slice(0, 10);

      const nextList = recentItemsRef.current.filter(
        (item) =>
          item.id !== newItem.id &&
          !(item.txnReference === newItem.txnReference && item.provider === newItem.provider)
      );
      const updatedList = [newItem, ...nextList].slice(0, 15);
      recentItemsRef.current = updatedList;
      setRecentItems(updatedList);
      setHistoryLoading(false);

      if (res.status === "VERIFIED" && !wasAlreadyVerified && newItem.amount > 0) {
        setSummaryAmount((prev) => prev + newItem.amount);
        setSummaryCount((prev) => prev + 1);
        setByProvider((prev) => {
          const cur = prev[newItem.provider] || { amount: 0, count: 0 };
          return {
            ...prev,
            [newItem.provider]: {
              amount: Number(cur.amount || 0) + newItem.amount,
              count: Number(cur.count || 0) + 1,
            },
          };
        });
      }

      void loadHistory(targetRange);
    },
    [loadHistory]
  );

  useEffect(() => {
    let active = true;
    getVerificationHistory(range, 15)
      .then((data) => {
        if (!active) return;
        mergeServerHistory(data);
      })
      .catch(() => {
        // Keep UI functional even if history fails temporarily
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mergeServerHistory, range]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dateMenuRef.current && !dateMenuRef.current.contains(e.target as Node)) {
        setRangeMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function handleResultHaptic(status?: string) {
    if (status === "VERIFIED") haptic("success");
    else haptic("error");
  }

  function clearStagedGalleryFile() {
    qrScanTokenRef.current += 1;
    if (stagedPreviewUrlRef.current) {
      URL.revokeObjectURL(stagedPreviewUrlRef.current);
      stagedPreviewUrlRef.current = null;
    }
    setStagedFile(null);
    setStagedPreviewUrl(null);
    setStagedCaption("");
    setStagedProvider(undefined);
    setStagedQrPayload(undefined);
    if (uploadInputRef.current) uploadInputRef.current.value = "";
  }

  async function handleQuickUploadChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    haptic("selection");
    setResult(null);
    setStagedProvider(undefined);
    setStagedQrPayload(undefined);

    if (stagedPreviewUrlRef.current) {
      URL.revokeObjectURL(stagedPreviewUrlRef.current);
      stagedPreviewUrlRef.current = null;
    }

    const isPdf = file.type === "application/pdf";
    const previewUrl = isPdf ? null : URL.createObjectURL(file);
    stagedPreviewUrlRef.current = previewUrl;

    setStagedFile(file);
    setStagedPreviewUrl(previewUrl);
    setStagedCaption(isPdf ? "PDF receipt selected — tap Verify to check payment." : "Checking receipt for QR code…");
    if (uploadInputRef.current) uploadInputRef.current.value = "";

    const token = ++qrScanTokenRef.current;
    try {
      const scan = await detectQrInReceiptFile(file, previewUrl || undefined);
      if (qrScanTokenRef.current === token) {
        setStagedCaption(scan.caption);
        setStagedQrPayload(scan.rawValue || undefined);
        if (scan.kind === "TELEBIRR") {
          setStagedProvider("TELEBIRR");
        } else if (scan.kind === "CBE") {
          setStagedProvider("CBE");
        } else if (scan.kind === "AWASH") {
          setStagedProvider("AWASH");
        } else if (scan.kind === "DASHEN") {
          setStagedProvider("DASHEN");
        } else if (scan.kind === "CBE_BIRR") {
          setStagedProvider("CBE_BIRR");
        } else if (scan.kind === "BOA") {
          setStagedProvider("BOA");
        } else {
          setStagedProvider(undefined);
        }
      }
    } catch {
      if (qrScanTokenRef.current === token) {
        setStagedCaption("Receipt selected — tap Verify to scan and check payment.");
        setStagedProvider(undefined);
      }
    }
  }

  async function handleVerifyStagedGallery() {
    if (!stagedFile || uploadingImage) return;

    haptic("selection");
    setUploadingImage(true);
    setResult(null);
    showToast("Scanning & verifying receipt…", "info");

    try {
      const payload =
        stagedFile.type === "application/pdf"
          ? stagedFile
          : await compressReceiptImage(stagedFile, {
              maxDimension: 1400,
              maxHeight: 2600,
              quality: 0.85,
              fileName: stagedFile.name,
            });

      const parsedExpected = amount && !isNaN(parseFloat(amount)) ? parseFloat(amount) : undefined;
      const targetProvider = stagedProvider || provider || undefined;
      const res = await verifyImageWithProgress(payload, parsedExpected, targetProvider, undefined, stagedQrPayload);
      setResult(res);
      handleResultHaptic(res.status);
      applyVerificationInstant(res, range);
      clearStagedGalleryFile();
    } catch (err: unknown) {
      haptic("error");
      const msg = (err as Error).message || "Image verification failed";
      setResult({ status: "INVALID_RECEIPT", message: msg });
      showToast(msg, "error");
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleVerifyManual(e: React.FormEvent) {
    e.preventDefault();
    if (!provider) {
      setProviderError("Please select a provider");
      showToast("Please select a provider", "error");
      return;
    }
    setProviderError("");
    if (!txnReference.trim()) {
      showToast(
        provider === "AWASH"
          ? "Please paste the Awash Bank receipt link (https://awashpay.awashbank.com:8225/...)"
          : provider === "BOA"
          ? "Please enter a BOA reference (e.g. FT262597FRJ6) or BOA slip URL"
          : "Please enter a transaction reference (e.g. FT...)",
        "error"
      );
      return;
    }
    const cleanBoaSuffix = boaSenderSuffix.replace(/\D/g, "");
    if (provider === "BOA" && cleanBoaSuffix && cleanBoaSuffix.length !== 5) {
      showToast("Sender BOA account suffix must be exactly 5 digits", "error");
      return;
    }
    const isOptionalAmountProvider = provider === "AWASH" || provider === "BOA";
    const rawNum = amount.trim() ? parseFloat(amount) : undefined;
    if (!isOptionalAmountProvider && (rawNum === undefined || isNaN(rawNum) || rawNum <= 0)) {
      showToast("Please enter a valid payment amount", "error");
      return;
    }
    if (isOptionalAmountProvider && rawNum !== undefined && (isNaN(rawNum) || rawNum <= 0)) {
      showToast("Expected amount must be a positive number", "error");
      return;
    }

    setLoading(true);
    setResult(null);
    setBoaPromptSuffix("");
    try {
      const res = await verifyManual({
        provider,
        txnReference: txnReference.trim(),
        ...(provider === "BOA" && cleanBoaSuffix.length === 5 ? { senderAccount: cleanBoaSuffix } : {}),
        ...(rawNum !== undefined && !isNaN(rawNum)
          ? isOptionalAmountProvider
            ? { expectedAmount: rawNum }
            : { amount: rawNum }
          : {}),
      });
      setResult(res);
      handleResultHaptic(res.status);
      applyVerificationInstant(res, range);
    } catch (err: unknown) {
      haptic("error");
      const errObj = err as Error & { verificationResult?: VerificationResult };
      const msg = errObj.message || "Verification failed";
      const fallbackRes = errObj.verificationResult || { status: "INVALID_RECEIPT", message: msg };
      setResult(fallbackRes);
      if (fallbackRes.status === "FLAGGED_DUPLICATE" || fallbackRes.status === "FAILED_UPSTREAM") {
        applyVerificationInstant(fallbackRes, range);
      }
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifySms(e: React.FormEvent) {
    e.preventDefault();
    const raw = smsText.trim();
    if (!raw || raw.length < 5) {
      showToast("Paste the SMS confirmation or receipt link first", "error");
      return;
    }
    const parsedExp = smsExpectedAmount.trim() ? parseFloat(smsExpectedAmount) : undefined;
    const expectedAmount = parsedExp && parsedExp > 0 ? parsedExp : undefined;

    setLoading(true);
    setResult(null);
    try {
      const isPureUrl = /^https:\/\/\S+$/i.test(raw);
      const res = isPureUrl
        ? await verifyUrl({ receiptUrl: raw, expectedAmount })
        : await verifyText({ rawText: raw, expectedAmount });
      setResult(res);
      handleResultHaptic(res.status);
      applyVerificationInstant(res, range);
    } catch (err: unknown) {
      haptic("error");
      const errObj = err as Error & { verificationResult?: VerificationResult };
      const msg = errObj.message || "SMS/Link verification failed";
      const fallbackRes = errObj.verificationResult || { status: "INVALID_RECEIPT", message: msg };
      setResult(fallbackRes);
      if (fallbackRes.status === "FLAGGED_DUPLICATE" || fallbackRes.status === "FAILED_UPSTREAM") {
        applyVerificationInstant(fallbackRes, range);
      }
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }

  const isQuotaExceeded = Boolean(
    result && (result.status === "QUOTA_EXCEEDED" || result.code === "QUOTA_EXCEEDED")
  );

  const isSubscriptionExpired = Boolean(
    result &&
      !isQuotaExceeded &&
      (result.code === "SUBSCRIPTION_EXPIRED" ||
        /subscription.*(expired|ended|finished)|credits?.*(expired|finished|exhausted)|payment required|status code 402/i.test(
          result.message || ""
        ))
  );

  const isReceiptTooOld = Boolean(
    result &&
      (result.code === "RECEIPT_TOO_OLD" ||
        /older than \d+ hours|receipt.*expired|የደረሰኝ ጊዜ አልፏል/i.test(result.message || ""))
  );

  const isWrongReceiver = Boolean(
    result &&
      !isSubscriptionExpired &&
      !isReceiptTooOld &&
      (result.status === "ACCOUNT_NOT_REGISTERED" ||
        result.status === "WRONG_RECEIVER" ||
        result.code === "ACCOUNT_NOT_REGISTERED" ||
        result.code === "WRONG_RECEIVER" ||
        /not registered|account not registered|wrong receiver|receiver account mismatch|receiver mismatch|not to your registered/i.test(
          result.message || ""
        ))
  );

  const isNeedsReview = Boolean(
    result && (result.status === "NEEDS_REVIEW" || result.awashResult === "NEEDS_REVIEW")
  );

  const isUnverifiable = Boolean(
    result && (result.code === "UNVERIFIABLE" || result.awashResult === "UNVERIFIABLE")
  );

  const isNeedsInput = Boolean(
    result && (result.status === "NEEDS_INPUT" || result.code === "NEEDS_SENDER_SUFFIX")
  );

  const isPendingUpstream = Boolean(
    result &&
      !isSubscriptionExpired &&
      !isReceiptTooOld &&
      !isNeedsReview &&
      !isNeedsInput &&
      (result.status === "FAILED_UPSTREAM" || result.status === "PENDING")
  );

  const isUnreadable = Boolean(
    result &&
      !isSubscriptionExpired &&
      !isReceiptTooOld &&
      !isWrongReceiver &&
      !isPendingUpstream &&
      !isNeedsReview &&
      !isNeedsInput &&
      !isUnverifiable &&
      (result.status === "INVALID_RECEIPT" ||
        result.status === "INVALID" ||
        result.status === "REJECTED" ||
        result.status === "UNKNOWN" ||
        result.status === "FAILED")
  );

  // Compute circular gauge geometry (344° C-arc with symmetric gap at 12 o'clock)
  const ringR = 88;
  const ringC = 2 * Math.PI * ringR;
  const arcSpan = ringC * (344 / 360);
  const providerColors: Record<string, string> = {
    TELEBIRR: "#00a6fb",
    CBE: "#f59e0b",
    CBE_BIRR: "#10b981",
    AWASH: "#22c55e",
    DASHEN: "#3b82f6",
    BOA: "#a855f7",
  };
  const providerEntries = Object.entries(byProvider).filter(([, v]) => Number(v?.amount || 0) > 0);
  const ringSegments = providerEntries.reduce<Array<{ provider: string; color: string; len: number; offset: number }>>(
    (acc, [prov, info]) => {
      const prevOffset = acc.length > 0 ? acc[acc.length - 1].offset + acc[acc.length - 1].len : 0;
      const share = summaryAmount > 0 ? Number(info.amount) / summaryAmount : 0;
      const len = Math.max(8, arcSpan * share);
      acc.push({ provider: prov, color: providerColors[prov] || "#30d158", len, offset: prevOffset });
      return acc;
    },
    []
  );

  return (
    <div className="cf-vp-screen">
      {/* ── LIVE CAMERA SCANNER MODAL ── */}
      {isScannerOpen && (
        <LiveReceiptScanner
          onClose={closeScanner}
          expectedAmount={amount && !isNaN(parseFloat(amount)) ? parseFloat(amount) : undefined}
          provider={stagedProvider || provider || undefined}
          onVerified={(verifiedRes) => {
            setResult(verifiedRes);
            closeScanner();
            applyVerificationInstant(verifiedRes, range);
          }}
          showToast={showToast}
        />
      )}

      {/* Hidden quick photo / PDF upload input */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,application/pdf"
        style={{ display: "none" }}
        onChange={handleQuickUploadChange}
      />

      {/* ── TOP HEADER & DATE FILTER ── */}
      <div className="cf-vp-topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          {onBack && (
            <button
              type="button"
              className="cf-vp-date-btn"
              style={{ padding: "7px 11px" }}
              onClick={() => {
                haptic("selection");
                onBack();
              }}
              aria-label="Go back"
            >
              <span>‹</span>
              <span>Back</span>
            </button>
          )}
          <div className="cf-vp-brand-pill">
            <span>⚡</span>
            <span>{user.fullName.split(" ")[0]}</span>
          </div>
        </div>

        <div className="cf-vp-top-actions">
          {onLogout && !user.isAdmin && (
            <button
              type="button"
              onClick={onLogout}
              style={{
                background: "rgba(255, 69, 58, 0.14)",
                border: "1px solid rgba(255, 69, 58, 0.28)",
                color: "#ff6b63",
                fontSize: "12px",
                fontWeight: 700,
                padding: "6px 10px",
                borderRadius: "10px",
                cursor: "pointer",
              }}
            >
              Sign Out
            </button>
          )}

          <div ref={dateMenuRef} className="cf-vp-date-wrap">
            <button
              type="button"
              className="cf-vp-date-btn"
              onClick={() => {
                haptic("selection");
                setRangeMenuOpen((prev) => !prev);
              }}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
              <span>{RANGE_META[range].btn}</span>
              <span style={{ fontSize: "10px", opacity: 0.75 }}>▾</span>
            </button>

            {rangeMenuOpen && (
              <div className="cf-vp-date-menu">
                {(Object.keys(RANGE_META) as VerificationHistoryRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`cf-vp-date-opt ${range === r ? "active" : ""}`}
                    onClick={() => {
                      haptic("selection");
                      setRange(r);
                      setRangeMenuOpen(false);
                    }}
                  >
                    {RANGE_META[r].btn}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── CIRCULAR VERIFIED SUMMARY GAUGE ── */}
      <div className="cf-vp-ring-wrap">
        <svg className="cf-vp-ring-svg" viewBox="0 0 220 220" aria-hidden="true">
          {summaryAmount <= 0 || summaryCount <= 0 ? (
            <circle
              cx="110"
              cy="110"
              r={ringR}
              fill="none"
              stroke="#6c7179"
              strokeWidth="17"
              strokeLinecap="round"
              strokeDasharray={`${arcSpan.toFixed(2)} ${ringC.toFixed(2)}`}
              transform="rotate(-82 110 110)"
            />
          ) : (
            <>
              <circle
                cx="110"
                cy="110"
                r={ringR}
                fill="none"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="17"
                strokeLinecap="round"
                strokeDasharray={`${arcSpan.toFixed(2)} ${ringC.toFixed(2)}`}
                transform="rotate(-82 110 110)"
              />
              {ringSegments.map((seg) => (
                <circle
                  key={seg.provider}
                  cx="110"
                  cy="110"
                  r={ringR}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="17"
                  strokeLinecap="round"
                  strokeDasharray={`${seg.len.toFixed(2)} ${ringC.toFixed(2)}`}
                  strokeDashoffset={-seg.offset}
                  transform="rotate(-82 110 110)"
                />
              ))}
            </>
          )}
        </svg>

        {/* Subtle watermark provider marks */}
        <svg className="cf-vp-ring-watermark" viewBox="0 0 220 220" aria-hidden="true" style={{ opacity: 0.14 }}>
          <polygon points="82,48 85,54 91,54 86,58 88,64 82,60 76,64 78,58 73,54 79,54" fill="#eab308" />
          <circle cx="122" cy="46" r="7" fill="none" stroke="#9ca3af" strokeWidth="2" />
          <path d="M148 66c4-3 10-3 14 0M146 72c6-3 12-3 18 0" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <path d="M52 106h12M58 100v12" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
        </svg>

        <div className="cf-vp-ring-center">
          <div className="cf-vp-ring-label">{RANGE_META[range].caption}</div>
          <div className="cf-vp-ring-amount">ETB {formatEtbAmount(summaryAmount)}</div>
          <div className="cf-vp-ring-count">
            {summaryCount} {summaryCount === 1 ? "payment" : "payments"}
          </div>
        </div>
      </div>

      {/* ── 2-OPTION SEGMENTED SWITCHER ── */}
      <div className="cf-vp-seg-bar" role="tablist" aria-label="Verification method">
        <button
          type="button"
          className={`cf-vp-seg-btn ${tab === "photo" ? "active" : ""}`}
          onClick={() => {
            haptic("selection");
            setTab("photo");
          }}
        >
          Photo / Scan
        </button>
        <button
          type="button"
          className={`cf-vp-seg-btn ${tab === "ref" ? "active" : ""}`}
          onClick={() => {
            haptic("selection");
            setTab("ref");
          }}
        >
          Reference / SMS
        </button>
      </div>

      {/* ── PHOTO / SCAN ACTIONS ── */}
      {tab === "photo" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {stagedFile ? (
            <div className="cf-vp-staged-wrap">
              <div className="cf-vp-cta-row">
                <div className="cf-vp-thumb-box">
                  <div className="cf-vp-thumb-card">
                    {stagedPreviewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={stagedPreviewUrl} alt="Selected receipt preview" />
                    ) : (
                      <span className="cf-vp-thumb-pdf">PDF</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="cf-vp-thumb-clear"
                    disabled={uploadingImage}
                    onClick={() => {
                      haptic("selection");
                      clearStagedGalleryFile();
                    }}
                    aria-label="Remove selected receipt"
                    title="Remove receipt"
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                <button
                  type="button"
                  className="cf-vp-verify-pill-btn"
                  disabled={uploadingImage}
                  onClick={() => void handleVerifyStagedGallery()}
                >
                  {uploadingImage ? (
                    <>
                      <span className="cf-vp-spinner-dark" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <span>Verify</span>
                  )}
                </button>
              </div>
              {stagedCaption && <div className="cf-vp-staged-note">{stagedCaption}</div>}
            </div>
          ) : (
            <div className="cf-vp-cta-row">
              <button
                type="button"
                className="cf-vp-take-btn"
                onClick={() => {
                  haptic("selection");
                  openScanner();
                }}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#111827"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span>Take a picture</span>
              </button>

              <button
                type="button"
                className="cf-vp-upload-btn"
                disabled={uploadingImage}
                onClick={() => {
                  haptic("selection");
                  uploadInputRef.current?.click();
                }}
                aria-label="Upload receipt image or PDF"
                title="Upload screenshot or photo"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#e5a922"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ opacity: uploadingImage ? 0.45 : 1 }}
                >
                  <rect x="3" y="5" width="14" height="14" rx="2.5" />
                  <circle cx="7.5" cy="9.5" r="1.2" fill="#e5a922" stroke="none" />
                  <path d="M4 17l4-4 3 3 2.5-2.5L17 17" />
                  <path d="M19 9V3m0 0l-2.5 2.5M19 3l2.5 2.5" />
                </svg>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── REFERENCE / SMS PANEL ── */}
      {tab === "ref" && (
        <div className="cf-vp-ref-card">
          <div className="cf-vp-ref-subtabs">
            <button
              type="button"
              className={`cf-vp-ref-subbtn ${refSubMode === "manual" ? "active" : ""}`}
              onClick={() => {
                haptic("selection");
                setRefSubMode("manual");
              }}
            >
              Reference Number
            </button>
            <button
              type="button"
              className={`cf-vp-ref-subbtn ${refSubMode === "sms" ? "active" : ""}`}
              onClick={() => {
                haptic("selection");
                setRefSubMode("sms");
              }}
            >
              Paste SMS / Link
            </button>
          </div>

          {refSubMode === "manual" ? (
            <form onSubmit={handleVerifyManual} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div className="form-group">
                <label className="form-label" htmlFor="manual-provider">
                  Bank / Provider
                </label>
                <select
                  id="manual-provider"
                  className={`form-input form-select ${providerError ? "error" : ""}`}
                  value={provider}
                  onChange={(e) => {
                    haptic("selection");
                    setProvider(e.target.value as "CBE" | "TELEBIRR" | "AWASH" | "DASHEN" | "CBE_BIRR" | "BOA" | "");
                    setProviderError("");
                    setBoaSenderSuffix("");
                  }}
                  disabled={loading}
                >
                  <option value="">Please select a provider</option>
                  <option value="CBE">Commercial Bank of Ethiopia (CBE)</option>
                  <option value="CBE_BIRR">CBE Birr</option>
                  <option value="TELEBIRR">Telebirr</option>
                  <option value="AWASH">Awash Bank (Beta)</option>
                  <option value="DASHEN">Dashen Bank</option>
                  <option value="BOA">Bank of Abyssinia (BOA)</option>
                </select>
                {providerError && (
                  <span style={{ color: "#ff453a", fontSize: "12px", fontWeight: 600, marginTop: "4px", display: "block" }}>
                    {providerError}
                  </span>
                )}
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="txn-ref">
                  {provider === "AWASH"
                    ? "Awash Receipt Link (HTTPS)"
                    : provider === "BOA"
                    ? "BOA Reference or Slip Link"
                    : "Transaction Reference"}
                </label>
                <input
                  id="txn-ref"
                  className="form-input"
                  type="text"
                  placeholder={
                    provider === "CBE"
                      ? "e.g. FT26286ZF0XC"
                      : provider === "AWASH"
                      ? "https://awashpay.awashbank.com:8225/-2KG6Z..."
                      : provider === "BOA"
                      ? "e.g. FT262597FRJ6 or https://cs.bankofabyssinia.com/..."
                      : provider === "TELEBIRR"
                      ? "e.g. DA83..."
                      : "Select a provider first"
                  }
                  value={txnReference}
                  onChange={(e) => setTxnReference(e.target.value)}
                  disabled={loading}
                />
              </div>

              {provider === "BOA" && (
                <div className="form-group">
                  <label className="form-label" htmlFor="boa-sender-suffix">
                    Sender Account Last 5 Digits (Optional if in ref/link)
                  </label>
                  <input
                    id="boa-sender-suffix"
                    className="form-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={5}
                    placeholder="e.g. 11795 (last 5 digits of payer's BOA account)"
                    value={boaSenderSuffix}
                    onChange={(e) => setBoaSenderSuffix(e.target.value.replace(/\D/g, "").slice(0, 5))}
                    disabled={loading}
                  />
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="txn-amount">
                  {provider === "AWASH" || provider === "BOA" ? "Expected Amount (ETB, Optional)" : "Amount (ETB)"}
                </label>
                <input
                  id="txn-amount"
                  className="form-input"
                  type="number"
                  step="any"
                  placeholder="e.g. 500.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={loading}
                />
              </div>

              <button type="submit" className={`btn btn-primary ${loading ? "btn-loading" : ""}`} disabled={loading}>
                {loading ? "Checking Reference..." : "⚡ Verify Reference"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifySms} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div className="form-group">
                <label className="form-label" htmlFor="sms-raw-input">
                  SMS Confirmation or Receipt URL
                </label>
                <textarea
                  id="sms-raw-input"
                  className="form-input"
                  rows={3}
                  placeholder="Paste full Telebirr / CBE / BOA confirmation SMS or Awash / BOA / CBE / Telebirr https:// receipt link..."
                  value={smsText}
                  onChange={(e) => setSmsText(e.target.value)}
                  disabled={loading}
                  style={{ resize: "vertical" }}
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="sms-expected-amount">
                  Expected Amount (Optional)
                </label>
                <input
                  id="sms-expected-amount"
                  className="form-input"
                  type="number"
                  step="any"
                  placeholder="e.g. 500.00"
                  value={smsExpectedAmount}
                  onChange={(e) => setSmsExpectedAmount(e.target.value)}
                  disabled={loading}
                />
              </div>

              <button type="submit" className={`btn btn-primary ${loading ? "btn-loading" : ""}`} disabled={loading}>
                {loading ? "Verifying SMS / Link..." : "⚡ Verify SMS / Link"}
              </button>
            </form>
          )}
        </div>
      )}

      {/* ── ACTIVE VERIFICATION RESULT CARD ── */}
      {result && (
        <div
          className="card"
          style={{
            marginBottom: "18px",
            padding: "16px",
            border:
              result.status === "VERIFIED"
                ? "2px solid #30d158"
                : result.status === "FLAGGED_DUPLICATE"
                ? "2px solid #ff453a"
                : result.status === "AMOUNT_MISMATCH" || isWrongReceiver || isPendingUpstream || isSubscriptionExpired || isNeedsReview || isNeedsInput
                ? "2px solid #ff9f0a"
                : "2px solid #ff453a",
            background:
              result.status === "VERIFIED"
                ? "rgba(48, 209, 88, 0.12)"
                : result.status === "FLAGGED_DUPLICATE"
                ? "rgba(255, 69, 58, 0.12)"
                : result.status === "AMOUNT_MISMATCH" || isWrongReceiver || isPendingUpstream || isSubscriptionExpired || isNeedsReview || isNeedsInput
                ? "rgba(255, 159, 10, 0.14)"
                : "rgba(255, 69, 58, 0.12)",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", marginBottom: "12px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "12px",
                  background:
                    result.status === "VERIFIED"
                      ? "#30d158"
                      : result.status === "AMOUNT_MISMATCH" || isWrongReceiver || isPendingUpstream || isSubscriptionExpired || isReceiptTooOld || isNeedsReview || isNeedsInput
                      ? "#ff9f0a"
                      : "#ff453a",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "20px",
                  color: result.status === "AMOUNT_MISMATCH" || isWrongReceiver || isPendingUpstream || isSubscriptionExpired || isReceiptTooOld || isNeedsReview || isNeedsInput ? "#000" : "#fff",
                  flexShrink: 0,
                }}
              >
                {result.status === "VERIFIED" ? "✓" : isSubscriptionExpired ? "💳" : isReceiptTooOld ? "⏱️" : isPendingUpstream ? "⏳" : isNeedsInput ? "✏️" : isUnverifiable ? "?" : result.status === "AMOUNT_MISMATCH" || isWrongReceiver || isNeedsReview ? "!" : "✕"}
              </div>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: "17px", fontWeight: 800 }}>
                  {result.status === "VERIFIED"
                    ? "Verified / ተረጋግጧል"
                    : result.status === "FLAGGED_DUPLICATE"
                    ? "Duplicate Payment! / የተደገመ ክፍያ"
                    : isQuotaExceeded
                    ? "Limit Reached / ገደብ አልቋል"
                    : isSubscriptionExpired
                    ? "Telebirr Service Paused"
                    : isNeedsInput
                    ? "Last 5 Sender Digits Required"
                    : isNeedsReview
                    ? "Needs Review / ክለሳ ያስፈልጋል"
                    : isUnverifiable
                    ? "Unverifiable / ማንበብ አልተቻለም"
                    : isReceiptTooOld
                    ? "Receipt Expired / ጊዜው አልፏል"
                    : isPendingUpstream
                    ? "Pending Verification — Retry"
                    : result.status === "AMOUNT_MISMATCH"
                    ? result.awashResult === "UNDERPAID"
                      ? "Underpaid / ያልተሟላ ክፍያ"
                      : "Amount Mismatch"
                    : isWrongReceiver
                    ? "Account not registered — አካውንት አልተመዘገበም"
                    : result.status === "INVALID_RECEIPT" && result.code !== "UNSUPPORTED_BANK"
                    ? "Couldn't read the receipt — ደረሰኙን ማንበብ አልቻልንም"
                    : "Verification Failed"}
                </h3>
                <p className="text-muted text-xs" style={{ marginTop: "2px", whiteSpace: "pre-line" }}>
                  {result.status === "VERIFIED"
                    ? "Legitimate payment received in your designated account."
                    : result.status === "FLAGGED_DUPLICATE"
                    ? result.message || "Warning: This receipt was already verified! Do NOT release goods."
                    : isQuotaExceeded
                    ? result.message || "Verification limit reached. Upgrade or buy a top-up pack."
                    : isSubscriptionExpired
                    ? result.message || "Telebirr verification subscription/credits have finished. Please renew your Telebirr verification plan or contact support."
                    : isNeedsInput
                    ? result.message || "Enter the last 5 digits of the sender's BOA account to verify (no credit was deducted)."
                    : isNeedsReview
                    ? result.message || "Receiver account matched, but name did not match. No credit deducted."
                    : isUnverifiable
                    ? result.message || "Receipt page could not be parsed right now. No credit deducted."
                    : isReceiptTooOld
                    ? result.message || "This receipt is older than allowed limit. Please request a recent receipt."
                    : isPendingUpstream
                    ? result.message || "Could not reach the bank right now. Saved as pending — no credit deducted."
                    : result.status === "AMOUNT_MISMATCH"
                    ? result.message || "Amount on receipt does not match expected payment."
                    : result.status === "INVALID_RECEIPT" && result.code !== "UNSUPPORTED_BANK"
                    ? "We couldn't read the payment details from this receipt. Upload a clearer photo showing the amount, date, and transaction ID — or forward the SMS text.\n\nየክፍያ ዝርዝሩን ከዚህ ደረሰኝ ማንበብ አልቻልንም። መጠኑ፣ ቀኑ እና የግብይት ቁጥሩ የሚታዩበት ግልጽ ፎቶ ይላኩ — ወይም የSMS ጽሑፉን ያስተላልፉ።"
                    : result.message || "Could not confirm payment."}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setResult(null)}
              aria-label="Close result"
              style={{
                background: "rgba(255,255,255,0.08)",
                border: "none",
                color: "#cfd6e2",
                width: "28px",
                height: "28px",
                borderRadius: "50%",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>

          {isNeedsInput && (result.txnReference || result.reference) && (
            <form
              style={{
                background: "rgba(255, 159, 10, 0.14)",
                border: "1px solid rgba(255, 159, 10, 0.35)",
                borderRadius: "12px",
                padding: "12px",
                margin: "8px 0 12px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
              onSubmit={async (e) => {
                e.preventDefault();
                const ref = (result.txnReference || result.reference || "").trim();
                const cleanSuffix = boaPromptSuffix.replace(/\D/g, "");
                if (!ref || cleanSuffix.length !== 5) {
                  showToast("Enter the last 5 digits of the sender's BOA account", "error");
                  haptic("error");
                  return;
                }
                const parsedExp = amount.trim() ? parseFloat(amount) : undefined;
                const exp =
                  result.expectedAmount && Number(result.expectedAmount) > 0
                    ? Number(result.expectedAmount)
                    : parsedExp && parsedExp > 0
                    ? parsedExp
                    : undefined;
                haptic("selection");
                setLoading(true);
                try {
                  const completed = await verifyManual({
                    provider: "BOA",
                    txnReference: ref,
                    senderAccount: cleanSuffix,
                    ...(exp ? { expectedAmount: exp } : {}),
                  });
                  setBoaPromptSuffix("");
                  setResult(completed);
                  handleResultHaptic(completed.status);
                  applyVerificationInstant(completed, range);
                } catch (err: unknown) {
                  haptic("error");
                  const errObj = err as Error & { verificationResult?: VerificationResult };
                  const msg = errObj.message || "BOA verification failed";
                  const nextRes = errObj.verificationResult || { status: "INVALID_RECEIPT", message: msg };
                  setResult(nextRes);
                  showToast(msg, "error");
                } finally {
                  setLoading(false);
                }
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "12px" }}>
                <span className="text-muted">BOA Reference:</span>
                <code style={{ fontWeight: 700, color: "#60a5fa" }}>{result.txnReference || result.reference}</code>
              </div>
              <input
                className="form-input"
                type="text"
                inputMode="numeric"
                maxLength={5}
                placeholder="Last 5 digits of sender's BOA account (e.g. 11795)"
                value={boaPromptSuffix}
                onChange={(e) => setBoaPromptSuffix(e.target.value.replace(/\D/g, "").slice(0, 5))}
                disabled={loading}
              />
              <button
                type="submit"
                className="btn"
                disabled={loading || boaPromptSuffix.length !== 5}
                style={{ background: "#ff9f0a", color: "#111827", fontWeight: 700 }}
              >
                {loading ? "Verifying BOA..." : "⚡ Complete BOA Verification"}
              </button>
            </form>
          )}

          {isQuotaExceeded && onOpenPlans && (
            <div style={{ margin: "10px 0 12px" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  haptic("selection");
                  onOpenPlans();
                }}
              >
                💎 View Plans & Top-Up Packs
              </button>
            </div>
          )}

          {isPendingUpstream && String(result.provider || "").toUpperCase() === "TELEBIRR" && (result.txnReference || result.reference) && (
            <div style={{ margin: "10px 0 12px" }}>
              <button
                type="button"
                className="btn"
                disabled={loading}
                style={{ background: "#ff9f0a", color: "#111827", fontWeight: 700 }}
                onClick={async () => {
                  const ref = (result.txnReference || result.reference)!;
                  const exp = result.expectedAmount ? Number(result.expectedAmount) : undefined;
                  haptic("selection");
                  setLoading(true);
                  try {
                    const retried = await verifyUrl({
                      receiptUrl: `https://transactioninfo.ethiotelecom.et/receipt/${encodeURIComponent(ref)}`,
                      ...(exp && exp > 0 ? { expectedAmount: exp } : {}),
                    });
                    setResult(retried);
                    handleResultHaptic(retried.status);
                    applyVerificationInstant(retried, range);
                  } catch (err: unknown) {
                    haptic("error");
                    const errObj = err as Error & { verificationResult?: VerificationResult };
                    const msg = errObj.message || "Retry failed";
                    const nextRes = errObj.verificationResult || { ...result, message: msg };
                    setResult(nextRes);
                    showToast(msg, "error");
                  } finally {
                    setLoading(false);
                  }
                }}
              >
                {loading ? "Retrying Telebirr..." : "🔄 Retry Verification Now"}
              </button>
            </div>
          )}

          {isReceiptTooOld && (
            <div
              style={{
                background: "rgba(255, 159, 10, 0.15)",
                border: "1px solid rgba(255, 159, 10, 0.35)",
                borderRadius: "10px",
                padding: "10px 12px",
                margin: "8px 0 12px",
                fontSize: "12px",
                color: "#ff9f0a",
              }}
            >
              ⏱️ <strong>Receipt Expired:</strong>{" "}
              {result.provider === "AWASH"
                ? "Awash receipts must be verified within 24 hours of completion to prevent reuse of old receipts."
                : "Payments must be verified within 72 hours of completion to prevent reuse of old receipts."}
            </div>
          )}

          {isUnreadable && (
            <div
              style={{
                background: "rgba(255, 214, 10, 0.15)",
                border: "1px solid rgba(255, 214, 10, 0.3)",
                borderRadius: "10px",
                padding: "10px 12px",
                margin: "8px 0 12px",
                fontSize: "12px",
                color: "#ffd60a",
              }}
            >
              💡 <strong>Tip:</strong> Hold steady, use good light, and keep the whole receipt clear.
            </div>
          )}

          {result.status === "VERIFIED" ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "11px",
                padding: "14px",
                background: "rgba(0, 0, 0, 0.28)",
                borderRadius: "14px",
                fontSize: "14px",
                border: "1px solid rgba(48, 209, 88, 0.25)",
              }}
            >
              {/* Provider Row */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "17px" }}>🏦</span>
                  <span style={{ fontWeight: 800, letterSpacing: "0.5px", fontSize: "15px" }}>
                    {String(result.provider || "TELEBIRR").toUpperCase()}
                  </span>
                </div>
                <BankLogo bank={result.provider || "TELEBIRR"} size={26} />
              </div>

              {/* Amount Row */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "17px" }}>💰</span>
                  <span style={{ fontSize: "18px", fontWeight: 800, color: "#30d158" }}>
                    ETB{" "}
                    {(() => {
                      const n = Number(result.settledAmount ?? result.amount ?? 0);
                      if (isNaN(n)) return "0";
                      return n % 1 === 0
                        ? n.toLocaleString("en-US")
                        : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    })()}
                  </span>
                </div>
                {result.expectedAmount && Number(result.expectedAmount) === Number(result.settledAmount ?? result.amount) && (
                  <span className="badge" style={{ background: "rgba(48, 209, 88, 0.2)", color: "#30d158", fontSize: "11px" }}>
                    Exact Match
                  </span>
                )}
              </div>

              {/* Reference Row */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "17px" }}>🔖</span>
                  <code style={{ fontSize: "14px", fontWeight: 800, color: "#60a5fa", letterSpacing: "0.5px" }}>
                    {result.txnReference || result.reference || "—"}
                  </code>
                </div>
              </div>

              {/* Party / Sender & Masked Receiver Rows */}
              {["AWASH", "BOA"].includes(String(result.provider || "").toUpperCase()) ? (
                <>
                  {(result.payerName || result.senderAccount) && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "13px", gap: "8px" }}>
                      <span className="text-muted">Sender / ላኪ:</span>
                      <strong style={{ textAlign: "right" }}>
                        {result.payerName || "—"}
                        {result.senderAccount ? ` (${result.senderAccount})` : ""}
                      </strong>
                    </div>
                  )}
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "13px", gap: "8px" }}>
                    <span className="text-muted">Receiver / ተቀባይ:</span>
                    <strong style={{ textAlign: "right" }}>
                      {result.receivingAccount || "—"}
                      {result.receiverName ? ` (${result.receiverName})` : ""}
                    </strong>
                  </div>
                </>
              ) : (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "17px" }}>👥</span>
                    <strong style={{ fontSize: "14px" }}>
                      {(() => {
                        const candidate =
                          result.to_name ||
                          (result.raw as any)?.to_name ||
                          result.receiverName ||
                          result.receiverParty ||
                          (result.raw as any)?.pdf_link_data?.to_name ||
                          (result.raw as any)?.link_receipt_data?.credited_party_name ||
                          result.accountHolderName;
                        if (candidate && typeof candidate === "string" && candidate.trim()) {
                          return candidate.trim();
                        }
                        if (
                          result.receivingAccount &&
                          !/[*]/.test(result.receivingAccount) &&
                          isNaN(Number(result.receivingAccount))
                        ) {
                          return result.receivingAccount;
                        }
                        return result.payerName || "SADA";
                      })()}
                    </strong>
                  </div>
                </div>
              )}

              {/* Date & Ethiopian Calendar & Relative Time Rows */}
              {(() => {
                const rawTxDate = result.transactionDate || result.verifiedAt;
                const txDate = rawTxDate ? new Date(rawTxDate) : new Date();
                const validTx = isNaN(txDate.getTime()) ? new Date() : txDate;

                const rawVerifyDate = result.verifiedAt;
                const verifyDate = rawVerifyDate ? new Date(rawVerifyDate) : new Date();
                const validVerify = isNaN(verifyDate.getTime()) ? new Date() : verifyDate;

                const gregStr = formatGregorianDateTime(validTx);
                const ethStr = formatEthiopianDateTime(validTx);
                const relStr = formatRelativeFromVerification(validTx, validVerify);

                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: "3px", marginTop: "4px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "17px" }}>📅</span>
                      <span style={{ fontWeight: 600 }}>{gregStr}</span>
                    </div>
                    {ethStr && (
                      <div style={{ paddingLeft: "26px", color: "var(--tg-theme-hint-color, #9ca3af)", fontSize: "13px" }}>
                        ({ethStr})
                      </div>
                    )}
                    {relStr && (
                      <div style={{ paddingLeft: "26px", color: "#30d158", fontSize: "12px", fontWeight: 600 }}>
                        {relStr}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "7px", fontSize: "13.5px" }}>
              {result.amount !== undefined && result.amount !== null && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="text-muted">Amount:</span>
                  <strong>
                    {!isNaN(Number(result.amount)) ? Number(result.amount).toFixed(2) : String(result.amount)} ETB
                  </strong>
                </div>
              )}
              {(result.txnReference || result.reference) && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="text-muted">Ref:</span>
                  <code>{result.txnReference || result.reference}</code>
                </div>
              )}
              {result.payerName && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="text-muted">Sender / ላኪ:</span>
                  <span>{result.payerName}</span>
                </div>
              )}
              {result.receivingAccount && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="text-muted">Receiver / ተቀባይ:</span>
                  <span>{result.receivingAccount}</span>
                </div>
              )}
              {result.shortfall !== undefined && result.shortfall > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#fbbf24" }}>
                  <span>Shortfall / የጎደለ:</span>
                  <strong>{Number(result.shortfall).toFixed(2)} ETB</strong>
                </div>
              )}
              {result.provider && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="text-muted">Provider:</span>
                  <span>{result.provider}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── RECENT VERIFICATIONS SECTION ── */}
      <div className="cf-vp-recent-hdr">
        <span className="cf-vp-recent-title">RECENT</span>
      </div>

      <div className="cf-vp-recent-list">
        {historyLoading ? (
          <div className="cf-vp-tx-card" style={{ justifyContent: "center", color: "#8c96a6", fontSize: "13px" }}>
            Loading recent activity...
          </div>
        ) : recentItems.length === 0 ? (
          <div className="cf-vp-tx-card" style={{ justifyContent: "center", color: "#8c96a6", fontSize: "13px" }}>
            No recent verifications yet. Scan or upload a receipt above.
          </div>
        ) : (
          recentItems.map((tx) => {
            const prov = String(tx.provider || "CBE").toUpperCase();
            const isVerified = tx.status === "VERIFIED";
            const isDup = tx.status === "FLAGGED_DUPLICATE";
            const isMismatch = tx.status === "AMOUNT_MISMATCH";
            const isPending = tx.status === "PENDING";
            const isRejected = tx.status === "REJECTED";

            const badgeClass = isVerified
              ? "verified"
              : isDup
              ? "duplicate"
              : isMismatch || isPending
              ? "mismatch"
              : "failed";
            const badgeText = isVerified
              ? "Verified"
              : isDup
              ? "Duplicate"
              : isMismatch
              ? "Mismatch"
              : isPending
              ? "Pending"
              : isRejected
              ? "Rejected"
              : "Failed";
            const dotColor = isVerified ? "#22c55e" : isMismatch || isPending ? "#f59e0b" : "#ef4444";

            const sub = (tx as any).receiverName || tx.payerName || (tx.receivingAccount ? `To ${tx.receivingAccount}` : "Receipt check");
            const { dateText, agoText } = formatRecentTimestamp(tx.verifiedAt || tx.createdAt);

            return (
              <div key={tx.id} className="cf-vp-tx-card">
                <div className="cf-vp-tx-icon">
                  <ProviderBadgeIcon provider={prov} />
                  <span className="cf-vp-tx-dot" style={{ background: dotColor }} />
                </div>

                <div className="cf-vp-tx-main">
                  <div className="cf-vp-tx-prov">{prov}</div>
                  <div className="cf-vp-tx-sub">{sub}</div>
                  <span className={`cf-vp-tx-badge ${badgeClass}`}>{badgeText}</span>
                </div>

                <div className="cf-vp-tx-right">
                  <div className="cf-vp-tx-amt">ETB {formatEtbAmount(tx.amount)}</div>
                  <div className="cf-vp-tx-ref">{tx.txnReference || (tx as any).reference || "—"}</div>
                  <div className="cf-vp-tx-date">{dateText}</div>
                  {agoText && <div className="cf-vp-tx-ago">{agoText}</div>}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
