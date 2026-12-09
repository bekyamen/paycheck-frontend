"use client";
import { useState, useEffect, useCallback } from "react";
import {
  getOwnerTransactionReport,
  type CashierBreakdownRow,
  type OwnerReportRange,
  type OwnerTransactionReportResult,
  type OwnerTransactionRow,
  type UserProfile,
} from "@/lib/api";
import { haptic } from "@/lib/telegram";

interface ReportsScreenProps {
  user: UserProfile;
  onBack?: () => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

const RANGE_OPTIONS: Array<{ id: OwnerReportRange; label: string }> = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "all", label: "All Time" },
  { id: "custom", label: "Custom" },
];

function formatEtb(amount: number): string {
  return Number(amount || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTimeEat(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    timeZone: "Africa/Addis_Ababa",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function statusBadgeStyle(status: string): { bg: string; color: string; label: string } {
  switch (status) {
    case "VERIFIED":
      return { bg: "rgba(16, 185, 129, 0.16)", color: "#34d399", label: "Verified" };
    case "FLAGGED_DUPLICATE":
      return { bg: "rgba(245, 158, 11, 0.18)", color: "#fbbf24", label: "Duplicate" };
    case "AMOUNT_MISMATCH":
      return { bg: "rgba(249, 115, 22, 0.18)", color: "#fb923c", label: "Mismatch" };
    case "FAILED_UPSTREAM":
      return { bg: "rgba(148, 163, 184, 0.18)", color: "#cbd5e1", label: "Unverifiable" };
    default:
      return { bg: "rgba(239, 68, 68, 0.16)", color: "#f87171", label: "Rejected" };
  }
}

export default function ReportsScreen({ user, onBack, showToast }: ReportsScreenProps) {
  const [range, setRange] = useState<OwnerReportRange>("7d");
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [branchId, setBranchId] = useState<string>("all");
  const [selectedCashierId, setSelectedCashierId] = useState<string>("all");
  const [providerFilter, setProviderFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [report, setReport] = useState<OwnerTransactionReportResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const isAdmin =
    user.isAdmin ?? (user.role === "OWNER" || user.role === "MANAGER" || user.role === "ADMIN");

  const loadReport = useCallback(
    async (silent = false) => {
      if (!isAdmin) return;
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const data = await getOwnerTransactionReport({
          range,
          startDate: range === "custom" ? startDate : undefined,
          endDate: range === "custom" ? endDate : undefined,
          branchId,
          cashierId: selectedCashierId,
          provider: providerFilter,
          status: statusFilter,
          limit: 60,
        });
        setReport(data);
      } catch (err: any) {
        showToast(err?.message || "Failed to load transaction report", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAdmin, range, startDate, endDate, branchId, selectedCashierId, providerFilter, statusFilter, showToast]
  );

  useEffect(() => {
    void loadReport(false);
  }, [loadReport]);

  if (!isAdmin) {
    return (
      <div className="screen-enter" style={{ padding: "40px 20px", textAlign: "center" }}>
        <div style={{ fontSize: "48px", marginBottom: "10px" }}>🔒</div>
        <h2 style={{ fontSize: "18px", fontWeight: 700, color: "#fff" }}>Owners & Admins Only</h2>
        <p style={{ fontSize: "13.5px", color: "#94a3b8", marginTop: "6px" }}>
          Transaction reports and per-cashier breakdowns are only visible to business admins.
        </p>
      </div>
    );
  }

  const selectedCashierObj: CashierBreakdownRow | undefined =
    selectedCashierId !== "all"
      ? report?.cashiers.find((c) => c.cashierId === selectedCashierId)
      : undefined;

  const windowSubtitle =
    report?.window.range === "all"
      ? "All recorded activity"
      : report?.window.startDate && report?.window.endDate
      ? report.window.startDate === report.window.endDate
        ? `EAT · ${report.window.startDate}`
        : `EAT · ${report.window.startDate} → ${report.window.endDate}`
      : "Per-cashier & branch overview";

  return (
    <div className="screen-enter" style={{ padding: "14px 14px 96px" }}>
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          {onBack && (
            <button
              type="button"
              onClick={() => {
                haptic("selection");
                onBack();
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
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          )}
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                fontSize: "20px",
                fontWeight: 800,
                color: "#fff",
                margin: 0,
                lineHeight: 1.2,
              }}
            >
              Transaction Report
            </h1>
            <p style={{ fontSize: "12px", color: "#94a3b8", margin: "2px 0 0" }}>
              {windowSubtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            haptic("light");
            void loadReport(true);
          }}
          disabled={refreshing || loading}
          style={{
            padding: "8px 12px",
            borderRadius: "10px",
            background: "rgba(56, 189, 248, 0.14)",
            border: "1px solid rgba(56, 189, 248, 0.3)",
            color: "#38bdf8",
            fontSize: "12.5px",
            fontWeight: 700,
            cursor: "pointer",
            flexShrink: 0,
          }}
        >
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {/* Date Range Pills */}
      <div
        style={{
          display: "flex",
          gap: "6px",
          overflowX: "auto",
          paddingBottom: "6px",
          marginBottom: "10px",
        }}
      >
        {RANGE_OPTIONS.map((opt) => {
          const active = range === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                haptic("selection");
                setRange(opt.id);
              }}
              style={{
                padding: "7px 12px",
                borderRadius: "999px",
                border: active
                  ? "1px solid rgba(16, 185, 129, 0.5)"
                  : "1px solid rgba(255,255,255,0.1)",
                background: active ? "rgba(16, 185, 129, 0.18)" : "rgba(15, 23, 42, 0.7)",
                color: active ? "#34d399" : "#94a3b8",
                fontSize: "12.5px",
                fontWeight: 700,
                whiteSpace: "nowrap",
                cursor: "pointer",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Inputs */}
      {range === "custom" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            style={{
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "10px",
              padding: "8px 10px",
              color: "#fff",
              fontSize: "13px",
            }}
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            style={{
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "10px",
              padding: "8px 10px",
              color: "#fff",
              fontSize: "13px",
            }}
          />
        </div>
      )}

      {/* Branch & Status Filter Row */}
      <div
  style={{
    display: "grid",
    gridTemplateColumns: report && report.branches.length > 1 ? "1fr 1fr" : "1fr",
    gap: "8px",
    marginBottom: "14px",
  }}
>
  {report && report.branches.length > 1 && (
    <select
      value={branchId}
      onChange={(e) => {
        haptic("selection");
        setBranchId(e.target.value);
        setSelectedCashierId("all");
      }}
      style={{
        background: "rgba(10, 18, 36, 0.85)",
        border: "1px solid rgba(255,255,255,0.12)",
        borderRadius: "10px",
        padding: "9px 10px",
        color: "#e2e8f0",
        colorScheme: "dark",
        fontSize: "12.5px",
        fontWeight: 600,
      }}
    >
      <option value="all" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
        All Branches ({report.branches.length})
      </option>
      {report.branches.map((b) => (
        <option
          key={b.id}
          value={b.id}
          style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}
        >
          {b.name}
        </option>
      ))}
    </select>
  )}

  <select
    value={statusFilter}
    onChange={(e) => {
      haptic("selection");
      setStatusFilter(e.target.value);
    }}
    style={{
      background: "rgba(10, 18, 36, 0.85)",
      border: "1px solid rgba(255,255,255,0.12)",
      borderRadius: "10px",
      padding: "9px 10px",
      color: "#e2e8f0",
      colorScheme: "dark",
      fontSize: "12.5px",
      fontWeight: 600,
    }}
  >
    <option value="ALL" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
      All Outcomes
    </option>
    <option value="VERIFIED" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
      Verified Only
    </option>
    <option value="FLAGGED_DUPLICATE" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
      Duplicates
    </option>
    <option value="AMOUNT_MISMATCH" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
      Amount Mismatches
    </option>
    <option value="FAILED" style={{ backgroundColor: "#0a1224", color: "#e2e8f0" }}>
      All Non-Verified
    </option>
  </select>
</div>

      {loading && !report ? (
        <div
          style={{
            padding: "40px 16px",
            textAlign: "center",
            color: "#94a3b8",
            fontSize: "13.5px",
          }}
        >
          Loading owner report…
        </div>
      ) : report ? (
        <>
          {/* Summary KPI Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "10px",
              marginBottom: "14px",
            }}
          >
            <div
              style={{
                background: "rgba(16, 185, 129, 0.1)",
                border: "1px solid rgba(16, 185, 129, 0.25)",
                borderRadius: "16px",
                padding: "13px 14px",
              }}
            >
              <div style={{ fontSize: "11px", color: "#6ee7b7", fontWeight: 700, textTransform: "uppercase" }}>
                Verified Volume
              </div>
              <div style={{ fontSize: "20px", fontWeight: 800, color: "#fff", marginTop: "4px" }}>
                {formatEtb(report.summary.verifiedAmountEtb)} <span style={{ fontSize: "12px", color: "#94a3b8" }}>ETB</span>
              </div>
              <div style={{ fontSize: "11.5px", color: "#94a3b8", marginTop: "3px" }}>
                {report.summary.verifiedCount} verified receipts
              </div>
            </div>

            <div
              style={{
                background: "rgba(56, 189, 248, 0.1)",
                border: "1px solid rgba(56, 189, 248, 0.25)",
                borderRadius: "16px",
                padding: "13px 14px",
              }}
            >
              <div style={{ fontSize: "11px", color: "#7dd3fc", fontWeight: 700, textTransform: "uppercase" }}>
                Checks & Rate
              </div>
              <div style={{ fontSize: "20px", fontWeight: 800, color: "#fff", marginTop: "4px" }}>
                {report.summary.successRatePct}%
              </div>
              <div style={{ fontSize: "11.5px", color: "#94a3b8", marginTop: "3px" }}>
                {report.summary.verifiedCount} / {report.summary.totalRequests} checks
              </div>
            </div>

            <div
              style={{
                background: "rgba(245, 158, 11, 0.08)",
                border: "1px solid rgba(245, 158, 11, 0.22)",
                borderRadius: "16px",
                padding: "12px 14px",
              }}
            >
              <div style={{ fontSize: "11px", color: "#fcd34d", fontWeight: 700, textTransform: "uppercase" }}>
                Flagged / Issues
              </div>
              <div style={{ fontSize: "17px", fontWeight: 800, color: "#fff", marginTop: "4px" }}>
                {report.summary.duplicateCount + report.summary.mismatchCount + report.summary.failedCount + report.summary.unverifiableCount}
              </div>
              <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "3px" }}>
                {report.summary.duplicateCount} dup · {report.summary.mismatchCount} mismatch
              </div>
            </div>

            <div
              style={{
                background: "rgba(168, 85, 247, 0.08)",
                border: "1px solid rgba(168, 85, 247, 0.22)",
                borderRadius: "16px",
                padding: "12px 14px",
              }}
            >
              <div style={{ fontSize: "11px", color: "#d8b4fe", fontWeight: 700, textTransform: "uppercase" }}>
                Active Cashiers
              </div>
              <div style={{ fontSize: "17px", fontWeight: 800, color: "#fff", marginTop: "4px" }}>
                {report.summary.activeCashiersCount} / {report.summary.totalCashiersCount}
              </div>
              <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "3px" }}>
                Active in selected window
              </div>
            </div>
          </div>

          {/* Provider Breakdown Strip */}
          {report.byProvider.length > 0 && (
            <div style={{ marginBottom: "18px" }}>
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#94a3b8",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  marginBottom: "8px",
                }}
              >
                By Bank / Provider (tap to filter)
              </div>
              <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
                {report.byProvider.map((p) => {
                  const active = providerFilter === p.provider;
                  return (
                    <button
                      key={p.provider}
                      type="button"
                      onClick={() => {
                        haptic("selection");
                        setProviderFilter(active ? "ALL" : p.provider);
                      }}
                      style={{
                        flexShrink: 0,
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "12px",
                        background: active
                          ? "rgba(56, 189, 248, 0.16)"
                          : "rgba(10, 18, 36, 0.78)",
                        border: active
                          ? "1px solid rgba(56, 189, 248, 0.5)"
                          : "1px solid rgba(255,255,255,0.08)",
                        color: "#fff",
                        cursor: "pointer",
                        minWidth: "122px",
                      }}
                    >
                      <div style={{ fontSize: "12px", fontWeight: 700, color: active ? "#7dd3fc" : "#e2e8f0" }}>
                        {p.label}
                      </div>
                      <div style={{ fontSize: "14px", fontWeight: 800, marginTop: "3px" }}>
                        {formatEtb(p.verifiedAmountEtb)} <span style={{ fontSize: "10.5px", color: "#94a3b8" }}>ETB</span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                        {p.verifiedCount} ok · {p.totalRequests} total
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Per-Cashier Breakdown */}
          <div style={{ marginBottom: "20px" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "8px",
              }}
            >
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#94a3b8",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                Per-Cashier Breakdown ({report.cashiers.length})
              </span>
              {selectedCashierId !== "all" && (
                <button
                  type="button"
                  onClick={() => {
                    haptic("selection");
                    setSelectedCashierId("all");
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#38bdf8",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Show All Cashiers
                </button>
              )}
            </div>

            {report.cashiers.length === 0 ? (
              <div
                style={{
                  background: "rgba(10, 18, 36, 0.72)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "16px",
                  padding: "20px",
                  textAlign: "center",
                  color: "#94a3b8",
                  fontSize: "13px",
                }}
              >
                No cashier activity found for this period.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {report.cashiers.map((c) => {
                  const isSelected = selectedCashierId === c.cashierId;
                  const issueTotal =
                    c.duplicateCount + c.mismatchCount + c.unverifiableCount + c.failedCount;
                  return (
                    <button
                      key={c.cashierId}
                      type="button"
                      onClick={() => {
                        haptic("selection");
                        setSelectedCashierId(isSelected ? "all" : c.cashierId);
                      }}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        background: isSelected
                          ? "rgba(16, 185, 129, 0.14)"
                          : "rgba(10, 18, 36, 0.78)",
                        border: isSelected
                          ? "1.5px solid rgba(16, 185, 129, 0.55)"
                          : "1px solid rgba(255,255,255,0.08)",
                        borderRadius: "16px",
                        padding: "13px 14px",
                        color: "#fff",
                        cursor: "pointer",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: "10px",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <strong style={{ fontSize: "14.5px", color: "#fff" }}>
                              {c.fullName}
                            </strong>
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 700,
                                padding: "2px 6px",
                                borderRadius: "6px",
                                background:
                                  c.role === "OWNER" || c.role === "MANAGER"
                                    ? "rgba(168, 85, 247, 0.18)"
                                    : "rgba(56, 189, 248, 0.16)",
                                color:
                                  c.role === "OWNER" || c.role === "MANAGER"
                                    ? "#d8b4fe"
                                    : "#7dd3fc",
                              }}
                            >
                              {c.role}
                            </span>
                            {!c.isActive && c.role !== "API" && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  padding: "2px 6px",
                                  borderRadius: "6px",
                                  background: "rgba(239, 68, 68, 0.15)",
                                  color: "#fca5a5",
                                }}
                              >
                                Inactive
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "11.5px", color: "#94a3b8", marginTop: "3px" }}>
                            {c.branchName} · Last active {formatDateTimeEat(c.lastActiveAt)}
                          </div>
                        </div>

                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontSize: "15px", fontWeight: 800, color: "#34d399" }}>
                            {formatEtb(c.verifiedAmountEtb)} <span style={{ fontSize: "11px", color: "#94a3b8" }}>ETB</span>
                          </div>
                          <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
                            {c.verifiedCount} ok / {c.totalRequests} checks ({c.successRatePct}%)
                          </div>
                        </div>
                      </div>

                      {/* Share Progress Bar */}
                      <div
                        style={{
                          marginTop: "9px",
                          height: "5px",
                          borderRadius: "999px",
                          background: "rgba(255,255,255,0.07)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(c.verifiedAmountEtb > 0 ? 4 : 0, c.amountSharePct))}%`,
                            height: "100%",
                            borderRadius: "999px",
                            background: isSelected ? "#34d399" : "linear-gradient(90deg, #10b981, #38bdf8)",
                          }}
                        />
                      </div>

                      {/* Bottom Chips */}
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: "6px",
                          alignItems: "center",
                          marginTop: "8px",
                          fontSize: "11px",
                          color: "#cbd5e1",
                        }}
                      >
                        <span style={{ color: "#94a3b8" }}>{c.amountSharePct}% share</span>
                        {issueTotal > 0 && (
                          <span style={{ color: "#fbbf24" }}>
                            · {c.duplicateCount} dup · {c.mismatchCount} mismatch · {c.failedCount + c.unverifiableCount} fail
                          </span>
                        )}
                        {c.byProvider.slice(0, 3).map((bp) => (
                          <span
                            key={bp.provider}
                            style={{
                              padding: "2px 7px",
                              borderRadius: "999px",
                              background: "rgba(255,255,255,0.06)",
                              color: "#cbd5e1",
                            }}
                          >
                            {bp.label}: {bp.verifiedCount}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transactions Feed */}
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "8px",
              }}
            >
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#94a3b8",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                {selectedCashierObj
                  ? `${selectedCashierObj.fullName}'s Transactions (${report.transactionsTotalMatched})`
                  : `Transactions (${report.transactionsTotalMatched})`}
              </span>
              {(selectedCashierId !== "all" || providerFilter !== "ALL" || statusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    haptic("selection");
                    setSelectedCashierId("all");
                    setProviderFilter("ALL");
                    setStatusFilter("ALL");
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#38bdf8",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Clear Filters
                </button>
              )}
            </div>

            {report.transactions.length === 0 ? (
              <div
                style={{
                  background: "rgba(10, 18, 36, 0.72)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "16px",
                  padding: "22px",
                  textAlign: "center",
                  color: "#94a3b8",
                  fontSize: "13px",
                }}
              >
                No transactions match your current filters.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {report.transactions.map((tx: OwnerTransactionRow) => {
                  const badge = statusBadgeStyle(tx.status);
                  return (
                    <div
                      key={tx.id}
                      style={{
                        background: "rgba(10, 18, 36, 0.76)",
                        border: "1px solid rgba(255,255,255,0.08)",
                        borderRadius: "14px",
                        padding: "12px 13px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0 }}>
                          <span style={{ fontSize: "13.5px", fontWeight: 700, color: "#fff" }}>
                            {tx.providerLabel}
                          </span>
                          <span
                            style={{
                              fontSize: "10.5px",
                              fontWeight: 700,
                              padding: "2px 7px",
                              borderRadius: "999px",
                              background: badge.bg,
                              color: badge.color,
                            }}
                          >
                            {badge.label}
                          </span>
                        </div>

                        <div style={{ fontSize: "14px", fontWeight: 800, color: "#fff", flexShrink: 0 }}>
                          {formatEtb(tx.amount)} ETB
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          marginTop: "5px",
                          fontSize: "12px",
                          color: "#94a3b8",
                        }}
                      >
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          👤 {tx.cashierName} · {tx.branchName}
                        </span>
                        <span style={{ flexShrink: 0 }}>{formatDateTimeEat(tx.createdAt)}</span>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          marginTop: "4px",
                          fontSize: "11.5px",
                          color: "#64748b",
                        }}
                      >
                        <span style={{ fontFamily: "monospace" }}>Ref: {tx.txnReference}</span>
                        {tx.payerName && <span>Payer: {tx.payerName}</span>}
                      </div>

                      {tx.mismatchReason && tx.status !== "VERIFIED" && (
                        <div
                          style={{
                            marginTop: "5px",
                            fontSize: "11.5px",
                            color: "#fbbf24",
                            background: "rgba(245, 158, 11, 0.08)",
                            padding: "5px 8px",
                            borderRadius: "8px",
                          }}
                        >
                          {tx.mismatchReason}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
