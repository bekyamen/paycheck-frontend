"use client";
import { useState, useEffect, useCallback } from "react";
import { getTelegramUser, haptic } from "@/lib/telegram";
import { getBillingBalance, type QuotaBalanceSummary, type UserProfile } from "@/lib/api";
import type { NavTab } from "@/components/ui/BottomNav";
import PlansScreen from "@/components/screens/PlansScreen";
import BranchesPanel from "@/components/screens/BranchesPanel";

interface ProfileScreenProps {
  user: UserProfile;
  onLogout: () => void;
  onNavigate?: (tab: NavTab) => void;
  showToast?: (msg: string, type?: "success" | "error" | "info") => void;
  initialSection?: "account" | "branches" | "pricing";
  onBranchCountChange?: (newCount: number) => void;
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "14px 0",
        borderBottom: "1px solid var(--glass-border)",
      }}
    >
      <span style={{ fontSize: "14px", color: "var(--tg-theme-hint-color, #8e8e93)", fontWeight: 500 }}>
        {label}
      </span>
      <span style={{ fontSize: "14px", fontWeight: 600, textAlign: "right", maxWidth: "65%" }}>
        {value}
      </span>
    </div>
  );
}

export default function ProfileScreen({
  user,
  onLogout,
  onNavigate,
  showToast,
  initialSection = "account",
  onBranchCountChange,
}: ProfileScreenProps) {
  const tgUser = getTelegramUser();
  const avatarLetter = user.fullName?.[0]?.toUpperCase() ?? "?";
  const isAdmin = user.isAdmin ?? (user.role === "OWNER" || user.role === "MANAGER" || user.role === "ADMIN");

  const [profileSection, setProfileSection] = useState<"account" | "branches" | "pricing">(initialSection);
  const [pricingStartView, setPricingStartView] = useState<"overview" | "plans" | "topup">("overview");
  const [balance, setBalance] = useState<QuotaBalanceSummary | null>(null);

  useEffect(() => {
    setProfileSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    getBillingBalance()
      .then((res) => {
        if (active) setBalance(res.balance);
      })
      .catch(() => {
        // Non-fatal in profile overview
      });
    return () => {
      active = false;
    };
  }, [isAdmin, profileSection]);

  const fallbackToast = useCallback(
    (msg: string, type?: "success" | "error" | "info") => {
      if (showToast) showToast(msg, type);
    },
    [showToast]
  );

  function openPricingView(view: "overview" | "plans" | "topup") {
    haptic("selection");
    setPricingStartView(view);
    setProfileSection("pricing");
  }

  return (
    <div className="screen">
      <div
        className="screen-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <h1 className="screen-title">
          {profileSection === "pricing"
            ? "Plans & Pricing"
            : profileSection === "branches"
            ? "Branches"
            : "Profile"}
        </h1>

        {isAdmin && (
          <div
            style={{
              display: "inline-flex",
              padding: "3px",
              borderRadius: "10px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.1)",
              gap: "3px",
            }}
          >
            {(["account", "branches", "pricing"] as const).map((tabKey) => {
              const active = profileSection === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    haptic("selection");
                    if (tabKey === "pricing") setPricingStartView("overview");
                    setProfileSection(tabKey);
                  }}
                  style={{
                    padding: "6px 11px",
                    borderRadius: "8px",
                    border: "none",
                    background: active ? "rgba(16, 185, 129, 0.2)" : "transparent",
                    color: active ? "#34d399" : "#94a3b8",
                    fontSize: "12.5px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {tabKey === "account" ? "Account" : tabKey === "branches" ? "Branches" : "Pricing"}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="screen-content">
        {profileSection === "pricing" && isAdmin ? (
          <PlansScreen
            key={pricingStartView}
            user={user}
            initialView={pricingStartView}
            embedded
            onBack={() => setProfileSection("account")}
            showToast={fallbackToast}
          />
        ) : profileSection === "branches" && isAdmin ? (
          <BranchesPanel
            user={user}
            showToast={fallbackToast}
            onBranchCountChange={onBranchCountChange}
          />
        ) : (
          <>
        {/* Avatar + name */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "24px 0 20px",
            gap: "12px",
          }}
        >
          {tgUser?.photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={tgUser.photo_url}
              alt="Profile"
              style={{
                width: "80px",
                height: "80px",
                borderRadius: "50%",
                border: "3px solid var(--tg-theme-button-color, #0a84ff)",
                objectFit: "cover",
              }}
            />
          ) : (
            <div
              style={{
                width: "80px",
                height: "80px",
                borderRadius: "50%",
                background: isAdmin
                  ? "linear-gradient(135deg, #0a84ff 0%, #5e5ce6 100%)"
                  : "linear-gradient(135deg, #30d158 0%, #0a84ff 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "32px",
                fontWeight: 800,
                color: "#fff",
                boxShadow: "0 6px 24px rgba(10,132,255,0.35)",
              }}
            >
              {avatarLetter}
            </div>
          )}

          <div style={{ textAlign: "center" }}>
            <p style={{ fontWeight: 800, fontSize: "20px" }}>{user.fullName}</p>
            <span
              className="badge"
              style={{
                marginTop: "6px",
                background: isAdmin ? "rgba(10,132,255,0.15)" : "rgba(48,209,88,0.15)",
                color: isAdmin ? "var(--tg-theme-link-color, #0a84ff)" : "#30d158",
                display: "inline-block",
                padding: "4px 12px",
                borderRadius: "12px",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              {isAdmin ? "Business Admin" : "Cashier"}
            </span>
          </div>
        </div>

        {/* Business details for Admin or Branch for Cashier */}
        <div className="card" style={{ marginBottom: "16px" }}>
          {user.organizationName && (
            <InfoRow label="Business" value={user.organizationName} />
          )}
          {(user.branchName || user.branch?.name) && (
            <InfoRow label="Branch" value={user.branchName || user.branch?.name} />
          )}
          {isAdmin && (
            <div
              onClick={() => {
                haptic("selection");
                setProfileSection("branches");
              }}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "14px 0",
                borderBottom: "1px solid var(--glass-border)",
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: "14px", color: "var(--tg-theme-hint-color, #8e8e93)", fontWeight: 500 }}>
                Branches
              </span>
              <span style={{ fontSize: "14px", fontWeight: 700, color: "#38bdf8" }}>
                {`${user.branchCount ?? 0} ${(user.branchCount ?? 0) === 1 ? "branch" : "branches"}`}{" "}
                · Manage ›
              </span>
            </div>
          )}
          {user.phone && (
            <InfoRow label="Phone" value={user.phone} />
          )}
          {user.accountType && (
            <InfoRow label="Account Type" value={user.accountType} />
          )}
          {isAdmin && user.accountsCount !== undefined && (
            <InfoRow label="Receiving Accounts" value={`${user.accountsCount} configured`} />
          )}
          {isAdmin && user.cashiersCount !== undefined && (
            <InfoRow label="Cashiers" value={`${user.cashiersCount} active`} />
          )}
          <InfoRow
            label="Telegram"
            value={
              user.telegramLinked ? (
                <span className="text-success">
                  ✓ Linked{tgUser?.username ? ` @${tgUser.username}` : ""}
                </span>
              ) : (
                <span className="text-muted">Not linked</span>
              )
            }
          />
        </div>

        {/* Telegram User Details (if opened inside Telegram) */}
        {tgUser && (
          <div className="card" style={{ marginBottom: "16px" }}>
            <p className="section-label" style={{ marginBottom: "8px" }}>Telegram Account</p>
            <InfoRow label="Telegram Name" value={`${tgUser.first_name} ${tgUser.last_name || ""}`.trim()} />
            {tgUser.username && <InfoRow label="Username" value={`@${tgUser.username}`} />}
            <InfoRow label="Telegram ID" value={String(tgUser.id)} />
          </div>
        )}

        {/* Interactive Subscription & Pricing Card (Admin Only) */}
        {isAdmin && (
          <div
            className="card"
            style={{
              marginBottom: "16px",
              padding: "16px",
              borderRadius: "16px",
              border: "1px solid rgba(16, 185, 129, 0.28)",
              background: "linear-gradient(145deg, rgba(16, 185, 129, 0.08) 0%, rgba(13, 21, 39, 0.85) 100%)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <div>
                <div style={{ fontSize: "12px", color: "#94a3b8", fontWeight: 600 }}>Subscription Plan</div>
                <div style={{ fontSize: "17px", fontWeight: 800, color: "#f8fafc" }}>
                  {balance ? `${balance.planName} Plan` : "Loading plan..."}
                </div>
              </div>
              {balance && (
                <button
                  type="button"
                  onClick={() => openPricingView("overview")}
                  style={{
                    padding: "5px 11px",
                    borderRadius: "999px",
                    background: "rgba(16, 185, 129, 0.16)",
                    border: "1px solid rgba(16, 185, 129, 0.35)",
                    color: "#34d399",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {balance.totalRemaining} left · View →
                </button>
              )}
            </div>

            {balance && (
              <>
                <div
                  style={{
                    height: "6px",
                    borderRadius: "999px",
                    background: "rgba(255,255,255,0.1)",
                    overflow: "hidden",
                    marginBottom: "8px",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, Math.round((balance.planRemaining / Math.max(1, balance.monthlyAllowance)) * 100))
                      )}%`,
                      height: "100%",
                      borderRadius: "999px",
                      background:
                        balance.planRemaining === 0
                          ? "#ef4444"
                          : balance.planRemaining <= Math.max(3, Math.round(balance.monthlyAllowance * 0.25))
                          ? "#f59e0b"
                          : "#10b981",
                    }}
                  />
                </div>
                <div style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "12px" }}>
                  {balance.planRemaining} of {balance.monthlyAllowance} monthly verifications left
                  {balance.topupRemaining > 0 ? ` · +${balance.topupRemaining} top-up` : ""}
                </div>
              </>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              <button
                type="button"
                onClick={() => openPricingView("plans")}
                style={{
                  padding: "10px 12px",
                  borderRadius: "11px",
                  background: "linear-gradient(135deg, #0b7a56 0%, #059669 100%)",
                  color: "#fff",
                  fontSize: "13.5px",
                  fontWeight: 700,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                Top up
              </button>
              <button
                type="button"
                onClick={() => openPricingView("plans")}
                style={{
                  padding: "10px 12px",
                  borderRadius: "11px",
                  background: "rgba(255,255,255,0.06)",
                  color: "#f8fafc",
                  fontSize: "13.5px",
                  fontWeight: 700,
                  border: "1px solid rgba(255,255,255,0.14)",
                  cursor: "pointer",
                }}
              >
                Choose a plan
              </button>
            </div>
          </div>
        )}

        {/* Help & Support Button */}
        {onNavigate && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              haptic("selection");
              onNavigate("support");
            }}
            style={{
              marginTop: "8px",
              width: "100%",
              padding: "13px",
              fontSize: "14.5px",
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              background: "rgba(56, 189, 248, 0.12)",
              color: "#38bdf8",
              border: "1px solid rgba(56, 189, 248, 0.3)",
              borderRadius: "14px",
              cursor: "pointer",
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            <span>Customer Support & FAQs</span>
          </button>
        )}

        {/* Sign Out Button */}
        <button
          id="logout-btn"
          type="button"
          className="btn btn-danger"
          onClick={onLogout}
          style={{
            marginTop: "12px",
            width: "100%",
            padding: "14px",
            fontSize: "15px",
            fontWeight: 700,
          }}
        >
          Sign Out
        </button>
          </>
        )}
      </div>
    </div>
  );
}
