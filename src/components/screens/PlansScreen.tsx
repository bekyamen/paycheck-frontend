"use client";
import { useState, useEffect, useCallback } from "react";
import {
  getBillingCatalog,
  getBillingBalance,
  changeBillingPlan,
  createBillingPurchaseIntent,
  submitBillingPayment,
  type BillingCatalog,
  type BillingPaymentSummary,
  type PublicPlan,
  type PublicTopupPack,
  type QuotaBalanceSummary,
  type UserProfile,
} from "@/lib/api";
import { haptic } from "@/lib/telegram";

export type PricingSubView = "overview" | "plans" | "topup" | "checkout";

interface PlansScreenProps {
  user: UserProfile;
  onBack?: () => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  initialView?: "overview" | "plans" | "topup";
  embedded?: boolean;
}

interface CheckoutSession {
  returnTo: "overview" | "plans" | "topup";
  kind: "SUBSCRIPTION" | "TOPUP_PACK";
  targetCode: string;
  title: string;
  subtitle: string;
  priceEtb: number;
  billingCycleMonths?: 1 | 3 | 12;
  purchaseIntentId?: string;
  shortfallEtb?: number;
  paidEtb?: number;
  pendingInfo?: string;
  accounts?: Array<{ provider: "CBE" | "TELEBIRR"; accountNumber: string; accountHolderName: string }>;
}

const DEFAULT_ACCOUNTS: Array<{
  provider: "CBE" | "TELEBIRR";
  accountNumber: string;
  accountHolderName: string;
}> = [
  { provider: "CBE", accountNumber: "1000299949374", accountHolderName: "Bereket Terefe" },
  { provider: "TELEBIRR", accountNumber: "0940395625", accountHolderName: "Bereket Terefe" },
];

const TIER_RANK: Record<string, number> = {
  FREE: 0,
  LITE: 1,
  BASIC: 2,
  BUSINESS: 3,
};

const PACK_META: Record<string, { label: string; labelAm: string; badge?: string }> = {
  PACK_250: { label: "Starter", labelAm: "መጀመሪያ" },
  PACK_500: { label: "Standard", labelAm: "መደበኛ", badge: "Popular" },
  PACK_1000: { label: "Best value", labelAm: "ምርጥ ዋጋ" },
};

function formatResetDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function formatPaymentDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function cycleSubtitle(cycle: 1 | 3 | 12, lang: "en" | "am"): string {
  if (lang === "am") {
    return cycle === 1 ? "ወርሃዊ" : cycle === 3 ? "3 ወራት" : "ዓመታዊ";
  }
  return cycle === 1 ? "Monthly" : cycle === 3 ? "3 months" : "Yearly";
}

function statusPillStyle(status: string): { bg: string; color: string; label: string } {
  switch (status) {
    case "VERIFIED":
      return { bg: "rgba(16, 185, 129, 0.16)", color: "#34d399", label: "Verified" };
    case "PENDING":
      return { bg: "rgba(56, 189, 248, 0.16)", color: "#38bdf8", label: "Pending" };
    case "ESCALATED":
      return { bg: "rgba(245, 158, 11, 0.18)", color: "#fbbf24", label: "Under review" };
    case "UNDERPAID":
      return { bg: "rgba(245, 158, 11, 0.18)", color: "#fbbf24", label: "Partial" };
    case "REFUNDED":
      return { bg: "rgba(148, 163, 184, 0.18)", color: "#cbd5e1", label: "Refunded" };
    default:
      return { bg: "rgba(239, 68, 68, 0.16)", color: "#f87171", label: "Rejected" };
  }
}

export default function PlansScreen({
  user,
  onBack,
  showToast,
  initialView = "overview",
  embedded = false,
}: PlansScreenProps) {
  const [lang, setLang] = useState<"en" | "am">("en");
  const [view, setView] = useState<PricingSubView>(initialView);
  const [catalog, setCatalog] = useState<BillingCatalog | null>(null);
  const [balance, setBalance] = useState<QuotaBalanceSummary | null>(null);
  const [recentPayments, setRecentPayments] = useState<BillingPaymentSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Plans sub-view state
  const [selectedCycle, setSelectedCycle] = useState<1 | 3 | 12>(1);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>("BASIC");
  const [schedulingPlan, setSchedulingPlan] = useState(false);

  // Top-up sub-view state
  const [selectedPackCode, setSelectedPackCode] = useState<string>("PACK_500");

  // Checkout sub-view state
  const [checkout, setCheckout] = useState<CheckoutSession | null>(null);
  const [payProvider, setPayProvider] = useState<"CBE" | "TELEBIRR" | "">("");
  const [providerError, setProviderError] = useState("");
  const [proofText, setProofText] = useState("");
  const [startingCheckout, setStartingCheckout] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isAdmin = user.isAdmin ?? (user.role === "OWNER" || user.role === "MANAGER" || user.role === "ADMIN");
  const orgTitle = user.organizationName ? `Admin – ${user.organizationName}` : "Business Admin";

  const applyLoadedBillingData = useCallback(
    (cat: BillingCatalog, bal: { balance: QuotaBalanceSummary; recentPayments?: BillingPaymentSummary[] }) => {
      setCatalog(cat);
      setBalance(bal.balance);
      setRecentPayments(bal.recentPayments || []);
      if (bal.balance.planCode === "FREE" || bal.balance.planCode === "LITE") {
        setSelectedPlanCode("BASIC");
      } else {
        setSelectedPlanCode("BUSINESS");
      }
    },
    []
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cat, bal] = await Promise.all([getBillingCatalog(), getBillingBalance()]);
      applyLoadedBillingData(cat, bal);
    } catch (err: unknown) {
      showToast((err as Error).message || "Failed to load plans", "error");
    } finally {
      setLoading(false);
    }
  }, [applyLoadedBillingData, showToast]);

  useEffect(() => {
    let active = true;
    Promise.all([getBillingCatalog(), getBillingBalance()])
      .then(([cat, bal]) => {
        if (active) applyLoadedBillingData(cat, bal);
      })
      .catch((err: unknown) => {
        if (active) showToast((err as Error).message || "Failed to load plans", "error");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyLoadedBillingData, showToast]);

  function toggleLang() {
    haptic("selection");
    setLang((prev) => (prev === "en" ? "am" : "en"));
  }

  async function beginCheckout(session: Omit<CheckoutSession, "purchaseIntentId" | "accounts">) {
    if (!isAdmin) {
      showToast(
        lang === "am" ? "ዕቅድ መግዛት የሚችሉት አድሚኖች ብቻ ናቸው።" : "Only business admins can purchase plans.",
        "error"
      );
      return;
    }

    setStartingCheckout(true);
    haptic("selection");
    try {
      const intentRes = await createBillingPurchaseIntent({
        kind: session.kind,
        targetCode: session.targetCode,
        billingCycleMonths: session.billingCycleMonths,
      });
      setCheckout({
        ...session,
        priceEtb: intentRes.intent.requiredAmountEtb,
        purchaseIntentId: intentRes.intent.id,
        accounts: intentRes.accounts,
      });
      setPayProvider("");
      setProviderError("");
      setProofText("");
      setView("checkout");
    } catch (err: unknown) {
      showToast((err as Error).message || "Could not start checkout", "error");
    } finally {
      setStartingCheckout(false);
    }
  }

  async function handlePlanContinue() {
    if (!catalog) return;
    const plan = catalog.plans.find((p) => p.code === selectedPlanCode);
    if (!plan) return;

    const currentRank = TIER_RANK[balance?.planCode || "FREE"] ?? 0;
    const targetRank = TIER_RANK[plan.code] ?? 0;

    // Free or downgrade -> schedule next period directly without immediate payment
    if (plan.code === "FREE" || targetRank < currentRank) {
      setSchedulingPlan(true);
      haptic("selection");
      try {
        const res = await changeBillingPlan({
          planCode: plan.code,
          billingCycleMonths: plan.code === "FREE" ? 1 : selectedCycle,
        });
        if (res.balance) setBalance(res.balance);
        haptic("success");
        showToast(
          lang === "am"
            ? `የሚቀጥለው ዙር ዕቅድ ወደ ${plan.nameAm} ተቀይሯል።`
            : `${plan.name} scheduled for your next billing period.`,
          "success"
        );
        setView("overview");
      } catch (err: unknown) {
        haptic("error");
        showToast((err as Error).message || "Could not change plan", "error");
      } finally {
        setSchedulingPlan(false);
      }
      return;
    }

    const opt = plan.options.find((o) => o.billingCycleMonths === selectedCycle) ?? plan.options[0];
    if (!opt) return;

    await beginCheckout({
      returnTo: "plans",
      kind: "SUBSCRIPTION",
      targetCode: plan.code,
      title: lang === "am" ? plan.nameAm : plan.name,
      subtitle: `${plan.name} · ${cycleSubtitle(opt.billingCycleMonths, lang)}`,
      priceEtb: opt.priceEtb,
      billingCycleMonths: opt.billingCycleMonths,
    });
  }

  async function handleTopupContinue() {
    if (!catalog) return;
    const pack = catalog.packs.find((p) => p.code === selectedPackCode) ?? catalog.packs[1] ?? catalog.packs[0];
    if (!pack) return;

    await beginCheckout({
      returnTo: "topup",
      kind: "TOPUP_PACK",
      targetCode: pack.code,
      title: `${pack.verifications.toLocaleString()} verifications`,
      subtitle:
        lang === "am"
          ? `ቶፕ-አፕ · ${pack.verifications.toLocaleString()} ማረጋገጫዎች`
          : `Top-up · ${pack.verifications.toLocaleString()} verifications`,
      priceEtb: pack.priceEtb,
    });
  }

  async function handleResumeUnderpaid(payment: BillingPaymentSummary) {
    if (!payment.purchaseIntentId) return;
    const paid = payment.amountEtb || 0;
    const required = payment.requiredAmountEtb || paid;
    const shortfall = Math.max(0, required - paid);
    setCheckout({
      returnTo: "overview",
      kind: payment.kind === "TOPUP_PACK" ? "TOPUP_PACK" : "SUBSCRIPTION",
      targetCode: payment.targetCode,
      title: payment.targetCode,
      subtitle: `${payment.targetCode} · Remaining balance`,
      priceEtb: required,
      paidEtb: paid,
      shortfallEtb: shortfall,
      billingCycleMonths: (payment.billingCycleMonths as 1 | 3 | 12) || 1,
      purchaseIntentId: payment.purchaseIntentId,
    });
    setPayProvider("");
    setProviderError("");
    setProofText("");
    setView("checkout");
  }

  async function handleVerifyPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!checkout) return;
    if (!payProvider) {
      const msg = lang === "am" ? "እባክዎ መጀመሪያ የክፍያ አቅራቢ ይምረጡ።" : "Please select a provider";
      setProviderError(msg);
      showToast(msg, "error");
      return;
    }
    setProviderError("");
    if (proofText.trim().length < 6) {
      showToast(
        lang === "am"
          ? "እባክዎ የማረጋገጫ ቁጥሩን ወይም SMS ያስገቡ።"
          : "Paste the confirmation SMS or type the reference number.",
        "error"
      );
      return;
    }

    setSubmitting(true);
    haptic("selection");
    try {
      const res = await submitBillingPayment({
        kind: checkout.kind,
        targetCode: checkout.targetCode,
        billingCycleMonths: checkout.billingCycleMonths,
        provider: payProvider,
        proofText: proofText.trim(),
        purchaseIntentId: checkout.purchaseIntentId,
      });

      if (res.pending || res.code === "PAYMENT_PENDING") {
        haptic("selection");
        setCheckout({ ...checkout, pendingInfo: res.message });
        showToast(res.message || "Saved as pending. We will retry automatically.", "info");
        void loadData();
        return;
      }

      haptic("success");
      if (res.balance) setBalance(res.balance);
      setCheckout(null);
      setProofText("");
      setView("overview");
      const okMsg =
        lang === "am"
          ? "ክፍያው ተረጋግጧል! ዕቅድዎ ወይም ቶፕ-አፕዎ ነቅቷል።"
          : "Payment verified! Your plan or top-up is now active.";
      showToast(res.fallbackNotice ? `${okMsg} (${res.fallbackNotice})` : okMsg, "success");
      void loadData();
    } catch (err: unknown) {
      haptic("error");
      const errAny = err as Error & {
        data?: {
          code?: string;
          shortfallEtb?: number;
          paidEtb?: number;
          purchaseIntentId?: string;
        };
      };
      if (errAny.data?.code === "UNDERPAID") {
        setProofText("");
        setCheckout({
          ...checkout,
          purchaseIntentId: errAny.data.purchaseIntentId || checkout.purchaseIntentId,
          shortfallEtb: errAny.data.shortfallEtb,
          paidEtb: errAny.data.paidEtb,
          pendingInfo: undefined,
        });
        void loadData();
      }
      showToast(errAny.message || "Could not verify payment", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy(text: string, key: string) {
    haptic("selection");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(lang === "am" ? "ተቀድቷል!" : "Copied to clipboard", "success");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast("Copy failed — please copy manually", "info");
    }
  }

  async function handlePasteProof() {
    haptic("selection");
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        setProofText(clip.trim());
        showToast(lang === "am" ? "ተለጥፏል!" : "Pasted from clipboard", "success");
      } else {
        showToast("Clipboard is empty", "info");
      }
    } catch {
      showToast("Tap inside the box and paste manually", "info");
    }
  }

  // Active receiving accounts for Step 2 of checkout
  const accountsPool =
    checkout?.accounts && checkout.accounts.length > 0
      ? checkout.accounts
      : catalog?.paymentAccounts && catalog.paymentAccounts.length > 0
      ? catalog.paymentAccounts
      : DEFAULT_ACCOUNTS;
  const activeAccount = payProvider
    ? accountsPool.find((a) => a.provider === payProvider) ??
      DEFAULT_ACCOUNTS.find((a) => a.provider === payProvider) ??
      null
    : null;

  // Derived quota bar stats
  const planRemaining = balance?.planRemaining ?? 0;
  const planLimit = Math.max(1, balance?.monthlyAllowance ?? 15);
  const progressPct = Math.max(0, Math.min(100, Math.round((planRemaining / planLimit) * 100)));
  const progressColor =
    progressPct === 0 ? "#ef4444" : progressPct <= 25 ? "#f59e0b" : "#10b981";
  const isNearLimit = (balance?.totalRemaining ?? 0) <= 5 || progressPct <= 25;

  // Header helper matching screenshot layout
  function renderTopBar(title: string, subtitle: string, backHandler?: () => void) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          marginBottom: "18px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          {backHandler && (
            <button
              type="button"
              onClick={() => {
                haptic("selection");
                backHandler();
              }}
              aria-label="Back"
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "10px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: "#f8fafc",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          )}
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "19px", fontWeight: 800, color: "#f8fafc", lineHeight: 1.2 }}>{title}</h1>
            <p
              style={{
                fontSize: "12.5px",
                color: "#94a3b8",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleLang}
          style={{
            padding: "6px 12px",
            borderRadius: "999px",
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.14)",
            color: "#e2e8f0",
            fontSize: "12px",
            fontWeight: 700,
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          <span style={{ color: lang === "en" ? "#34d399" : "#94a3b8" }}>EN</span>
          {" · "}
          <span style={{ color: lang === "am" ? "#34d399" : "#94a3b8" }}>አማ</span>
        </button>
      </div>
    );
  }

  const greenBtnStyle: React.CSSProperties = {
    width: "100%",
    padding: "14px 18px",
    borderRadius: "14px",
    background: "linear-gradient(135deg, #0b7a56 0%, #059669 100%)",
    color: "#ffffff",
    fontSize: "15px",
    fontWeight: 700,
    border: "none",
    cursor: "pointer",
    boxShadow: "0 6px 20px rgba(5, 150, 105, 0.32)",
    transition: "transform 120ms ease, opacity 120ms ease",
  };

  const secondaryBtnStyle: React.CSSProperties = {
    width: "100%",
    padding: "13px 18px",
    borderRadius: "14px",
    background: "rgba(255,255,255,0.05)",
    color: "#f8fafc",
    fontSize: "15px",
    fontWeight: 700,
    border: "1px solid rgba(255,255,255,0.14)",
    cursor: "pointer",
  };

  // Loading state
  if (loading && !balance) {
    return (
      <div className={embedded ? "" : "screen"}>
        <div className={embedded ? "" : "screen-content"} style={{ padding: embedded ? "4px 0" : undefined }}>
          {renderTopBar("Paycheck", orgTitle, onBack)}
          <div className="card" style={{ padding: "28px", textAlign: "center", color: "#94a3b8" }}>
            {lang === "am" ? "ዕቅዶችን በመጫን ላይ..." : "Loading your plan & pricing..."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? "" : "screen"} style={embedded ? { paddingBottom: "16px" } : undefined}>
      <div
        className={embedded ? "" : "screen-content"}
        style={embedded ? { padding: "4px 0 8px" } : { paddingTop: "16px", paddingBottom: "100px" }}
      >
        {/* ── VIEW 1: OVERVIEW (Screenshot 1) ───────────────────────────── */}
        {view === "overview" && (
          <>
            {renderTopBar(
              lang === "am" ? "ዕቅድ እና ክፍያ" : "Paycheck",
              orgTitle,
              !embedded ? onBack : undefined
            )}

            {/* Quota Hero Card */}
            {balance && (
              <div
                className="card"
                style={{
                  marginBottom: "14px",
                  padding: "18px",
                  borderRadius: "18px",
                  background: "rgba(13, 21, 39, 0.85)",
                  border: "1px solid rgba(255,255,255,0.1)",
                }}
              >
                <div style={{ fontSize: "13px", color: "#94a3b8", fontWeight: 500, marginBottom: "6px" }}>
                  {lang === "am" ? "ቀሪ ማረጋገጫዎች" : "Verifications left"}
                </div>

                <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
                  <span style={{ fontSize: "36px", fontWeight: 800, color: "#ffffff", lineHeight: 1 }}>
                    {balance.planRemaining}
                  </span>
                  <span style={{ fontSize: "14.5px", color: "#94a3b8", fontWeight: 500 }}>
                    {lang === "am"
                      ? `ከ ${balance.monthlyAllowance} በዚህ ወር`
                      : `of ${balance.monthlyAllowance} this month`}
                  </span>
                  {balance.topupRemaining > 0 && (
                    <span
                      style={{
                        marginLeft: "auto",
                        padding: "3px 9px",
                        borderRadius: "999px",
                        background: "rgba(16, 185, 129, 0.16)",
                        color: "#34d399",
                        fontSize: "12px",
                        fontWeight: 700,
                      }}
                    >
                      +{balance.topupRemaining} {lang === "am" ? "ቶፕ-አፕ" : "top-up"}
                    </span>
                  )}
                </div>

                {/* Progress Bar */}
                <div
                  style={{
                    height: "7px",
                    borderRadius: "999px",
                    background: "rgba(255,255,255,0.1)",
                    overflow: "hidden",
                    marginBottom: "12px",
                  }}
                >
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: "100%",
                      borderRadius: "999px",
                      background: progressColor,
                      transition: "width 300ms ease",
                    }}
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "13px",
                    color: "#94a3b8",
                  }}
                >
                  <span style={{ fontWeight: 600, color: "#cbd5e1" }}>
                    {lang === "am" ? balance.planNameAm : `${balance.planName} plan`}
                  </span>
                  <span>
                    {lang === "am" ? "እድሳት" : "Resets"} {formatResetDate(balance.monthlyResetAt)}
                  </span>
                </div>

                {balance.pendingPlanCode && (
                  <div
                    style={{
                      marginTop: "10px",
                      padding: "7px 10px",
                      borderRadius: "10px",
                      background: "rgba(56, 189, 248, 0.12)",
                      color: "#7dd3fc",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                  >
                    {lang === "am"
                      ? `የሚቀጥለው ዙር ዕቅድ፡ ${balance.pendingPlanCode}`
                      : `Next billing period: ${balance.pendingPlanCode} plan`}
                  </div>
                )}
              </div>
            )}

            {/* Low-Quota Alert Banner */}
            {balance && isNearLimit && (
              <div
                style={{
                  marginBottom: "14px",
                  padding: "13px 15px",
                  borderRadius: "14px",
                  background:
                    balance.totalRemaining === 0
                      ? "rgba(239, 68, 68, 0.14)"
                      : "rgba(245, 158, 11, 0.14)",
                  border:
                    balance.totalRemaining === 0
                      ? "1px solid rgba(239, 68, 68, 0.35)"
                      : "1px solid rgba(245, 158, 11, 0.35)",
                  color: balance.totalRemaining === 0 ? "#fca5a5" : "#fcd34d",
                  fontSize: "13.5px",
                  lineHeight: 1.45,
                  fontWeight: 500,
                }}
              >
                {balance.totalRemaining === 0
                  ? lang === "am"
                    ? "ወርሃዊ ማረጋገጫዎ አልቋል። መስራትዎን ለመቀጠል ቶፕ-አፕ ይግዙ ወይም ዕቅድ ይምረጡ።"
                    : "You’ve used all your verifications. Top up or choose a plan to keep verifying."
                  : lang === "am"
                  ? `የ${balance.planNameAm} ገደብዎ ሊያልቅ ነው። መስራትዎን ለመቀጠል ቶፕ-አፕ ይግዙ ወይም ዕቅድ ይምረጡ።`
                  : `You’re almost at your ${balance.planName.toLowerCase()} limit. Top up or choose a plan to keep verifying.`}
              </div>
            )}

            {/* Primary & Secondary Action Buttons */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
              <button
                type="button"
                style={greenBtnStyle}
                onClick={() => {
                  haptic("selection");
                  setView("topup");
                }}
              >
                {lang === "am" ? "ቶፕ-አፕ ይግዙ" : "Top up"}
              </button>

              <button
                type="button"
                style={secondaryBtnStyle}
                onClick={() => {
                  haptic("selection");
                  setView("plans");
                }}
              >
                {lang === "am" ? "ዕቅድ ይምረጡ" : "Choose a plan"}
              </button>
            </div>

            {/* Recent Payments Card */}
            <div
              className="card"
              style={{
                padding: "16px",
                borderRadius: "16px",
                background: "rgba(13, 21, 39, 0.72)",
                border: "1px solid rgba(255,255,255,0.09)",
              }}
            >
              <div style={{ fontSize: "14.5px", fontWeight: 700, color: "#f8fafc", marginBottom: "10px" }}>
                {lang === "am" ? "የቅርብ ጊዜ ክፍያዎች" : "Recent payments"}
              </div>

              {recentPayments.length === 0 ? (
                <div style={{ fontSize: "13px", color: "#94a3b8" }}>
                  {lang === "am" ? "እስካሁን ምንም ክፍያ የለም።" : "No payments yet."}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {recentPayments.slice(0, 6).map((p) => {
                    const pill = statusPillStyle(p.status);
                    return (
                      <div
                        key={p.id}
                        style={{
                          paddingBottom: "10px",
                          borderBottom: "1px solid rgba(255,255,255,0.06)",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "10px",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "13.5px", fontWeight: 700, color: "#f1f5f9" }}>
                            {p.targetCode} · {p.provider}
                          </div>
                          <div style={{ fontSize: "12px", color: "#94a3b8" }}>
                            {p.amountEtb.toLocaleString()} ETB · {p.txnReference} · {formatPaymentDate(p.createdAt)}
                          </div>
                          {p.status === "UNDERPAID" && p.purchaseIntentId && (
                            <button
                              type="button"
                              onClick={() => void handleResumeUnderpaid(p)}
                              style={{
                                marginTop: "4px",
                                padding: "2px 8px",
                                borderRadius: "6px",
                                background: "rgba(245, 158, 11, 0.16)",
                                border: "1px solid rgba(245, 158, 11, 0.4)",
                                color: "#fcd34d",
                                fontSize: "11px",
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              Complete remaining payment →
                            </button>
                          )}
                        </div>
                        <span
                          style={{
                            padding: "4px 9px",
                            borderRadius: "999px",
                            background: pill.bg,
                            color: pill.color,
                            fontSize: "11.5px",
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          {pill.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── VIEW 2: CHOOSE A PLAN (Screenshot 2) ──────────────────────── */}
        {view === "plans" && catalog && (
          <>
            {renderTopBar(
              lang === "am" ? "ዕቅድ ይምረጡ" : "Choose a plan",
              orgTitle,
              () => setView("overview")
            )}

            {/* Billing Cycle Segmented Control */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: "4px",
                padding: "4px",
                borderRadius: "12px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.08)",
                marginBottom: "10px",
              }}
            >
              {([
                { c: 1 as const, en: "Monthly", am: "ወርሃዊ" },
                { c: 3 as const, en: "3 months", am: "3 ወራት" },
                { c: 12 as const, en: "Yearly", am: "ዓመታዊ" },
              ]).map((item) => {
                const active = selectedCycle === item.c;
                return (
                  <button
                    key={item.c}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      setSelectedCycle(item.c);
                      // If Lite was selected and switching away from monthly, bump to Basic
                      if (item.c !== 1 && selectedPlanCode === "LITE") {
                        setSelectedPlanCode("BASIC");
                      }
                    }}
                    style={{
                      padding: "8px 6px",
                      borderRadius: "9px",
                      border: "none",
                      background: active ? "rgba(16, 185, 129, 0.2)" : "transparent",
                      color: active ? "#34d399" : "#94a3b8",
                      fontSize: "13px",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {lang === "am" ? item.am : item.en}
                  </button>
                );
              })}
            </div>

            <p style={{ fontSize: "12.5px", color: "#94a3b8", marginBottom: "12px" }}>
              {lang === "am"
                ? "በ3 ወራት 10% እና በዓመታዊ 20% ይቆጥቡ።"
                : "Save 10% on 3 months and 20% on yearly."}
            </p>

            {/* Plan Selection Cards */}
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "18px" }}>
              {catalog.plans.map((plan: PublicPlan) => {
                const isCurrent = balance?.planCode === plan.code;
                const cycleOpt = plan.options.find((o) => o.billingCycleMonths === selectedCycle);
                const monthlyOpt = plan.options.find((o) => o.billingCycleMonths === 1);
                const unavailableInCycle = plan.code !== "FREE" && !cycleOpt;
                const displayPrice =
                  plan.code === "FREE" ? 0 : (cycleOpt?.priceEtb ?? monthlyOpt?.priceEtb ?? 0);
                const isSelected = selectedPlanCode === plan.code;

                return (
                  <button
                    key={plan.code}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      if (unavailableInCycle) {
                        setSelectedCycle(1);
                      }
                      setSelectedPlanCode(plan.code);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "14px 16px",
                      borderRadius: "16px",
                      background: isSelected ? "rgba(16, 185, 129, 0.08)" : "rgba(13, 21, 39, 0.78)",
                      border: isSelected
                        ? "2px solid #10b981"
                        : "1px solid rgba(255,255,255,0.1)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      cursor: "pointer",
                      opacity: unavailableInCycle ? 0.72 : 1,
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "16px", fontWeight: 700, color: "#f8fafc" }}>
                          {lang === "am" ? plan.nameAm : plan.name}
                        </span>
                        {isCurrent && (
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "rgba(16, 185, 129, 0.16)",
                              color: "#34d399",
                              fontSize: "11px",
                              fontWeight: 700,
                            }}
                          >
                            {lang === "am" ? "አሁን" : "Current"}
                          </span>
                        )}
                        {plan.code === "BASIC" && (
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "rgba(16, 185, 129, 0.2)",
                              color: "#34d399",
                              fontSize: "11px",
                              fontWeight: 700,
                            }}
                          >
                            {lang === "am" ? "ተመራጭ" : "Most popular"}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "13px", color: "#94a3b8", marginTop: "3px" }}>
                        {plan.monthlyVerifications.toLocaleString()}{" "}
                        {lang === "am" ? "ማረጋገጫዎች / ወር" : "verifications / month"}
                        {unavailableInCycle ? " · Monthly only" : ""}
                      </div>
                    </div>

                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontSize: "16px", fontWeight: 800, color: "#ffffff" }}>
                        {displayPrice.toLocaleString()} ETB
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom Plan Action CTA */}
            {(() => {
              const selPlan = catalog.plans.find((p) => p.code === selectedPlanCode);
              if (!selPlan) return null;
              const currentRank = TIER_RANK[balance?.planCode || "FREE"] ?? 0;
              const targetRank = TIER_RANK[selPlan.code] ?? 0;
              const isDowngrade = selPlan.code === "FREE" || targetRank < currentRank;
              const isSameFree = selPlan.code === "FREE" && balance?.planCode === "FREE";
              const isSamePaidCycle =
                selPlan.code === balance?.planCode &&
                balance?.billingCycleMonths === selectedCycle &&
                selPlan.code !== "FREE";
              const selOpt =
                selPlan.options.find((o) => o.billingCycleMonths === selectedCycle) ?? selPlan.options[0];
              const ctaPrice = selPlan.code === "FREE" ? 0 : (selOpt?.priceEtb ?? 0);

              let ctaLabel = "";
              if (isSameFree || isSamePaidCycle) {
                ctaLabel = lang === "am" ? "የአሁኑ ዕቅድዎ" : "Current plan";
              } else if (isDowngrade) {
                ctaLabel =
                  lang === "am"
                    ? `ለሚቀጥለው ዙር ወደ ${selPlan.nameAm} ቀይር`
                    : `Schedule ${selPlan.name} for next cycle`;
              } else {
                ctaLabel =
                  lang === "am"
                    ? `በ ${selPlan.nameAm} ይቀጥሉ · ${ctaPrice.toLocaleString()} ETB`
                    : `Continue with ${selPlan.name} · ${ctaPrice.toLocaleString()} ETB`;
              }

              return (
                <>
                  <button
                    type="button"
                    disabled={isSameFree || isSamePaidCycle || startingCheckout || schedulingPlan}
                    onClick={() => void handlePlanContinue()}
                    style={{
                      ...greenBtnStyle,
                      opacity: isSameFree || isSamePaidCycle || startingCheckout || schedulingPlan ? 0.5 : 1,
                    }}
                  >
                    {startingCheckout || schedulingPlan ? "Loading..." : ctaLabel}
                  </button>
                  <p style={{ fontSize: "12px", color: "#94a3b8", textAlign: "center", marginTop: "10px" }}>
                    {lang === "am"
                      ? "ከፍ ያለ ዕቅድ ወዲያውኑ ይጀምራል። ወርሃዊ ማረጋገጫዎች በየወሩ ይታደሳሉ።"
                      : "Upgrades start immediately. Plan verifications reset every month."}
                  </p>
                </>
              );
            })()}
          </>
        )}

        {/* ── VIEW 3: TOP UP (Screenshot 3) ─────────────────────────────── */}
        {view === "topup" && catalog && (
          <>
            {renderTopBar(
              lang === "am" ? "ቶፕ-አፕ" : "Top up",
              orgTitle,
              () => setView("overview")
            )}

            <p style={{ fontSize: "13.5px", color: "#94a3b8", marginBottom: "14px" }}>
              {lang === "am"
                ? "በማንኛውም ጊዜ ተጨማሪ ማረጋገጫ ይጨምሩ። ዝቅተኛው ቶፕ-አፕ 250 ETB ነው።"
                : "Add verifications any time. Minimum top-up is 250 ETB."}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "14px" }}>
              {catalog.packs.map((pack: PublicTopupPack) => {
                const isSelected = selectedPackCode === pack.code;
                const meta = PACK_META[pack.code] || { label: pack.name, labelAm: pack.nameAm };

                return (
                  <button
                    key={pack.code}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      setSelectedPackCode(pack.code);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "15px 16px",
                      borderRadius: "16px",
                      background: isSelected ? "rgba(16, 185, 129, 0.08)" : "rgba(13, 21, 39, 0.78)",
                      border: isSelected
                        ? "2px solid #10b981"
                        : "1px solid rgba(255,255,255,0.1)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      cursor: "pointer",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <span style={{ fontSize: "16px", fontWeight: 700, color: "#f8fafc" }}>
                          {pack.verifications.toLocaleString()}{" "}
                          {lang === "am" ? "ማረጋገጫዎች" : "verifications"}
                        </span>
                        {meta.badge && (
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: "999px",
                              background: "rgba(16, 185, 129, 0.2)",
                              color: "#34d399",
                              fontSize: "11px",
                              fontWeight: 700,
                            }}
                          >
                            {meta.badge}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: "13px", color: "#94a3b8", marginTop: "3px" }}>
                        {lang === "am" ? meta.labelAm : meta.label}
                      </div>
                    </div>

                    <div style={{ fontSize: "16px", fontWeight: 800, color: "#ffffff", flexShrink: 0 }}>
                      {pack.priceEtb.toLocaleString()} ETB
                    </div>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "8px",
                fontSize: "13px",
                color: "#94a3b8",
                marginBottom: "22px",
              }}
            >
              <span style={{ color: "#34d399", fontWeight: 800 }}>✓</span>
              <span>
                {lang === "am"
                  ? `ለ ${catalog.expiryMonths} ወራት ያገለግላል። ያልተሳኩ ማረጋገጫዎች ክሬዲት አይቀንሱም።`
                  : `Valid for ${catalog.expiryMonths} months. Failed checks never use a verification.`}
              </span>
            </div>

            {(() => {
              const selPack = catalog.packs.find((p) => p.code === selectedPackCode) ?? catalog.packs[0];
              if (!selPack) return null;
              return (
                <button
                  type="button"
                  disabled={startingCheckout}
                  onClick={() => void handleTopupContinue()}
                  style={{ ...greenBtnStyle, opacity: startingCheckout ? 0.6 : 1 }}
                >
                  {startingCheckout
                    ? "Preparing..."
                    : lang === "am"
                    ? `${selPack.priceEtb.toLocaleString()} ETB ይክፈሉ`
                    : `Pay ${selPack.priceEtb.toLocaleString()} ETB`}
                </button>
              );
            })()}
          </>
        )}

        {/* ── VIEW 4: STEP-BY-STEP CHECKOUT (Screenshot 4) ──────────────── */}
        {view === "checkout" && checkout && (
          <>
            {renderTopBar(
              `${lang === "am" ? "ክፍያ" : "Pay"} ${(checkout.shortfallEtb ?? checkout.priceEtb).toLocaleString()} ETB`,
              checkout.subtitle,
              () => setView(checkout.returnTo)
            )}

            {/* Underpayment Shortfall Banner */}
            {checkout.shortfallEtb !== undefined && checkout.shortfallEtb > 0 && (
              <div
                style={{
                  marginBottom: "14px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  background: "rgba(245, 158, 11, 0.14)",
                  border: "1px solid rgba(245, 158, 11, 0.4)",
                  fontSize: "13px",
                  color: "#fcd34d",
                  lineHeight: 1.45,
                }}
              >
                Partial payment verified ({checkout.paidEtb ?? 0} ETB). Pay the remaining{" "}
                <strong>{checkout.shortfallEtb.toLocaleString()} ETB</strong> below and submit your second reference.
              </div>
            )}

            {/* Pending Verification Banner */}
            {checkout.pendingInfo && (
              <div
                style={{
                  marginBottom: "14px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  background: "rgba(56, 189, 248, 0.14)",
                  border: "1px solid rgba(56, 189, 248, 0.4)",
                  fontSize: "13px",
                  color: "#bae6fd",
                  lineHeight: 1.45,
                }}
              >
                ⏳ {checkout.pendingInfo}
              </div>
            )}

            <form onSubmit={handleVerifyPayment} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Step 1: How did you pay? */}
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                  <span
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      background: "rgba(16, 185, 129, 0.2)",
                      color: "#34d399",
                      fontSize: "12.5px",
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    1
                  </span>
                  <span style={{ fontSize: "15px", fontWeight: 700, color: "#f8fafc" }}>
                    {lang === "am" ? "በምን ከፈሉ?" : "How did you pay?"}
                  </span>
                </div>

                <label htmlFor="checkout-provider" style={{ display: "none" }}>
                  {lang === "am" ? "የክፍያ አቅራቢ" : "Payment provider"}
                </label>
                <select
                  id="checkout-provider"
                  className={`form-input form-select ${providerError ? "error" : ""}`}
                  value={payProvider}
                  onChange={(e) => {
                    haptic("selection");
                    setPayProvider(e.target.value as "CBE" | "TELEBIRR" | "");
                    setProviderError("");
                  }}
                  disabled={submitting}
                >
                  <option value="">
                    {lang === "am" ? "እባክዎ አቅራቢ ይምረጡ" : "Please select a provider"}
                  </option>
                  <option value="CBE">Commercial Bank of Ethiopia (CBE)</option>
                  <option value="TELEBIRR">Telebirr</option>
                </select>
                {providerError && (
                  <div style={{ color: "#f87171", fontSize: "12.5px", fontWeight: 600, marginTop: "6px" }}>
                    {providerError}
                  </div>
                )}
              </div>

              {/* Step 2: Send the payment (Dynamic selected account + Copy) */}
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                  <span
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      background: "rgba(16, 185, 129, 0.2)",
                      color: "#34d399",
                      fontSize: "12.5px",
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    2
                  </span>
                  <span style={{ fontSize: "15px", fontWeight: 700, color: "#f8fafc" }}>
                    {lang === "am" ? "ክፍያውን ይላኩ" : "Send the payment"}
                  </span>
                </div>

                {activeAccount ? (
                  <div
                    className="card"
                    style={{
                      padding: "14px 16px",
                      borderRadius: "14px",
                      background: "rgba(13, 21, 39, 0.82)",
                      border: "1px solid rgba(255,255,255,0.1)",
                    }}
                  >
                    <div style={{ fontSize: "12.5px", color: "#94a3b8", marginBottom: "8px" }}>
                      {lang === "am"
                        ? `ትክክለኛውን ${(checkout.shortfallEtb ?? checkout.priceEtb).toLocaleString()} ETB ወደዚህ ይላኩ`
                        : `Send exactly ${(checkout.shortfallEtb ?? checkout.priceEtb).toLocaleString()} ETB to`}
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                      <div>
                        <div style={{ fontSize: "15.5px", fontWeight: 800, color: "#f8fafc" }}>
                          {activeAccount.accountHolderName}
                        </div>
                        <div style={{ fontSize: "14.5px", color: "#34d399", fontWeight: 700, marginTop: "2px", fontFamily: "monospace" }}>
                          {activeAccount.accountNumber}
                        </div>
                        <div style={{ fontSize: "11.5px", color: "#94a3b8", marginTop: "2px" }}>
                          {payProvider === "CBE"
                            ? "Commercial Bank of Ethiopia (CBE)"
                            : "Telebirr"}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopy(activeAccount.accountNumber, activeAccount.provider)}
                        style={{
                          padding: "8px 14px",
                          borderRadius: "10px",
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.14)",
                          color: copiedKey === activeAccount.provider ? "#34d399" : "#f8fafc",
                          fontSize: "13px",
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          flexShrink: 0,
                        }}
                      >
                        {copiedKey === activeAccount.provider ? "✓ Copied" : "📋 Copy"}
                      </button>
                    </div>

                    <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "10px" }}>
                      Pay to one of our official accounts only. Payments sent to any other account cannot be verified.
                    </div>
                  </div>
                ) : (
                  <div
                    className="card"
                    style={{
                      padding: "14px 16px",
                      borderRadius: "14px",
                      background: "rgba(13, 21, 39, 0.55)",
                      border: "1px dashed rgba(255,255,255,0.16)",
                      fontSize: "13px",
                      color: "#94a3b8",
                    }}
                  >
                    {lang === "am"
                      ? "የመክፈያ ሂሳብ ዝርዝር ለማየት እባክዎ ከላይ አቅራቢ (CBE ወይም Telebirr) ይምረጡ።"
                      : "Please select a provider above to see the payment account details."}
                  </div>
                )}
              </div>

              {/* Step 3: Submit your proof */}
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                  <span
                    style={{
                      width: "24px",
                      height: "24px",
                      borderRadius: "50%",
                      background: "rgba(16, 185, 129, 0.2)",
                      color: "#34d399",
                      fontSize: "12.5px",
                      fontWeight: 800,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    3
                  </span>
                  <span style={{ fontSize: "15px", fontWeight: 700, color: "#f8fafc" }}>
                    {lang === "am" ? "ማረጋገጫዎን ያስገቡ" : "Submit your proof"}
                  </span>
                </div>

                <div
                  className="card"
                  style={{
                    padding: "14px",
                    borderRadius: "14px",
                    background: "rgba(13, 21, 39, 0.82)",
                    border: "1px solid rgba(255,255,255,0.1)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "8px",
                    }}
                  >
                    <span style={{ fontSize: "13px", color: "#cbd5e1", fontWeight: 600 }}>
                      {lang === "am" ? "የማጣቀሻ ቁጥር ወይም የማረጋገጫ SMS" : "Reference number or confirmation SMS"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handlePasteProof()}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "8px",
                        background: "rgba(56, 189, 248, 0.14)",
                        border: "1px solid rgba(56, 189, 248, 0.3)",
                        color: "#38bdf8",
                        fontSize: "11.5px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Paste
                    </button>
                  </div>

                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder={
                      lang === "am"
                        ? "SMS ይለጥፉ ወይም የግብይት መለያ ቁጥር ያስገቡ"
                        : "Paste the SMS or type the reference number"
                    }
                    value={proofText}
                    onChange={(e) => setProofText(e.target.value)}
                    disabled={submitting}
                    style={{ resize: "vertical", fontSize: "13.5px" }}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{ ...greenBtnStyle, opacity: submitting ? 0.65 : 1 }}
              >
                {submitting
                  ? lang === "am"
                    ? "በማረጋገጥ ላይ..."
                    : "Verifying payment..."
                  : lang === "am"
                  ? "ክፍያዬን አረጋግጥ"
                  : "Verify my payment"}
              </button>

              <p style={{ fontSize: "12px", color: "#94a3b8", textAlign: "center", lineHeight: 1.45 }}>
                We check the reference with the provider. A pasted message alone is never trusted. Need help? Call{" "}
                <span style={{ color: "#cbd5e1", fontWeight: 600 }}>0940395625</span>.
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
