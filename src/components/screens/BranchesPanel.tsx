"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  getBranches,
  createBranch,
  updateBranch,
  deleteBranch,
  type BranchItem,
  type BranchListResponse,
  type UserProfile,
} from "@/lib/api";
import { haptic } from "@/lib/telegram";

interface BranchesPanelProps {
  user: UserProfile;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  onBranchCountChange?: (newCount: number) => void;
}

interface DeleteModalState {
  branch: BranchItem;
  linkedData?: {
    staffCount: number;
    verificationCount: number;
    dailyReportCount?: number;
  };
  reassignToBranchId: string;
}

export default function BranchesPanel({
  user,
  showToast,
  onBranchCountChange,
}: BranchesPanelProps) {
  const [data, setData] = useState<BranchListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [formMode, setFormMode] = useState<"closed" | "create" | "edit">("closed");
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"ACTIVE" | "INACTIVE">("ACTIVE");
  const [formError, setFormError] = useState("");

  const [deleteModal, setDeleteModal] = useState<DeleteModalState | null>(null);

  const showToastRef = useRef(showToast);
  const onBranchCountChangeRef = useRef(onBranchCountChange);
  const lastNotifiedCountRef = useRef<number | null>(null);

  useEffect(() => {
    showToastRef.current = showToast;
  }, [showToast]);

  useEffect(() => {
    onBranchCountChangeRef.current = onBranchCountChange;
  }, [onBranchCountChange]);

  const loadBranches = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const res = await getBranches();
      setData(res);
      if (
        onBranchCountChangeRef.current &&
        lastNotifiedCountRef.current !== res.branchCount
      ) {
        lastNotifiedCountRef.current = res.branchCount;
        onBranchCountChangeRef.current(res.branchCount);
      }
    } catch (err: unknown) {
      showToastRef.current((err as Error).message || "Failed to load branches", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBranches(true);
  }, [loadBranches]);

  const branches = data?.branches ?? [];
  const declared = data?.declaredBranchCount ?? user.declaredBranchCount ?? user.branchCount ?? null;
  const maxAllowed = data?.maxBranchesAllowed ?? null;
  const atPlanLimit = maxAllowed !== null && branches.length >= maxAllowed;

  function openCreate() {
    haptic("light");
    if (atPlanLimit) {
      showToast(
        `Your ${data?.planName || "current"} plan allows up to ${maxAllowed} branch(es). Upgrade to add more.`,
        "error"
      );
      return;
    }
    setEditingBranch(null);
    setName("");
    setLocation("");
    setPhone("");
    setEmail("");
    setStatus("ACTIVE");
    setFormError("");
    setFormMode("create");
  }

  function openEdit(branch: BranchItem) {
    haptic("light");
    setEditingBranch(branch);
    setName(branch.name);
    setLocation(branch.location || "");
    setPhone(branch.phone || "");
    setEmail(branch.email || "");
    setStatus(branch.status === "INACTIVE" ? "INACTIVE" : "ACTIVE");
    setFormError("");
    setFormMode("edit");
  }

  function validateForm(): string | null {
    const trimmedName = name.trim();
    if (trimmedName.length < 2) return "Branch name must be at least 2 characters.";
    if (trimmedName.length > 80) return "Branch name cannot exceed 80 characters.";
    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return "Please enter a valid email address.";
    }
    return null;
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const validationErr = validateForm();
    if (validationErr) {
      setFormError(validationErr);
      haptic("error");
      return;
    }

    setFormError("");
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        location: location.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        status,
      };
      if (formMode === "create") {
        await createBranch(payload);
        showToast("Branch created", "success");
      } else if (editingBranch) {
        await updateBranch(editingBranch.id, payload);
        showToast("Branch updated", "success");
      }
      haptic("success");
      setFormMode("closed");
      await loadBranches();
    } catch (err: unknown) {
      haptic("error");
      setFormError((err as Error).message || "Could not save branch");
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete(confirmArchive = false) {
    if (!deleteModal) return;
    setSaving(true);
    try {
      await deleteBranch(deleteModal.branch.id, {
        ...(confirmArchive ? { confirmArchive: true } : {}),
        ...(deleteModal.reassignToBranchId
          ? { reassignToBranchId: deleteModal.reassignToBranchId }
          : {}),
      });
      haptic("success");
      showToast("Branch archived", "success");
      setDeleteModal(null);
      await loadBranches();
    } catch (err: unknown) {
      const errObj = err as Error & {
        statusCode?: number;
        data?: {
          code?: string;
          staffCount?: number;
          verificationCount?: number;
          dailyReportCount?: number;
        };
      };
      if (errObj.statusCode === 409 && errObj.data?.code === "BRANCH_HAS_LINKED_DATA") {
        setDeleteModal({
          ...deleteModal,
          linkedData: {
            staffCount: Number(errObj.data.staffCount ?? 0),
            verificationCount: Number(errObj.data.verificationCount ?? 0),
            dailyReportCount: Number(errObj.data.dailyReportCount ?? 0),
          },
        });
        haptic("warning");
      } else {
        haptic("error");
        showToast(errObj.message || "Could not delete branch", "error");
      }
    } finally {
      setSaving(false);
    }
  }

  const otherBranches = deleteModal
    ? branches.filter((b) => b.id !== deleteModal.branch.id)
    : [];

  return (
    <div>
      {/* Overview Summary Card */}
      <div
        className="card"
        style={{
          marginBottom: "16px",
          padding: "16px",
          borderRadius: "16px",
          border: "1px solid rgba(56, 189, 248, 0.25)",
          background:
            "linear-gradient(145deg, rgba(14, 165, 233, 0.08) 0%, rgba(13, 21, 39, 0.85) 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div style={{ fontSize: "12px", color: "#94a3b8", fontWeight: 600 }}>
              Business Branches
            </div>
            <div style={{ fontSize: "18px", fontWeight: 800, color: "#f8fafc", marginTop: "2px" }}>
              {branches.length} {branches.length === 1 ? "branch" : "branches"} configured
            </div>
            <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "4px" }}>
              {declared !== null ? `Declared at sign-up: ${declared} ${declared === 1 ? "branch" : "branches"}` : "No declared branch target"}
              {maxAllowed !== null ? ` · ${data?.planName} plan max: ${maxAllowed}` : ""}
            </div>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="btn btn-primary"
            style={{
              width: "auto",
              padding: "9px 14px",
              fontSize: "13px",
              opacity: atPlanLimit ? 0.65 : 1,
            }}
          >
            + Add Branch
          </button>
        </div>
      </div>

      {/* Branches List */}
      {loading && !data ? (
        <div style={{ display: "flex", justifyContent: "center", padding: "36px 0" }}>
          <div className="spinner" />
        </div>
      ) : branches.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "32px 18px" }}>
          <div style={{ fontSize: "38px", marginBottom: "10px" }}>🏪</div>
          <p style={{ fontWeight: 700, fontSize: "16px", marginBottom: "6px" }}>
            No branches added yet
          </p>
          <p className="text-muted text-sm" style={{ marginBottom: "16px" }}>
            {declared
              ? `You indicated your business has ${declared} ${declared === 1 ? "branch" : "branches"}. Add your first branch whenever you're ready.`
              : "Add your business branches to organize cashiers, locations, and verifications."}
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="btn btn-primary"
            style={{ width: "auto", padding: "10px 18px", fontSize: "13.5px" }}
          >
            + Add Your First Branch
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {branches.map((branch) => {
            const isActive = branch.status !== "INACTIVE";
            return (
              <div
                key={branch.id}
                className="card"
                style={{
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  opacity: isActive ? 1 : 0.72,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: "16px", fontWeight: 700, color: "#f8fafc" }}>
                      {branch.name}
                    </div>
                    <div style={{ fontSize: "12.5px", color: "#94a3b8", marginTop: "3px" }}>
                      {branch.location || "No location specified"}
                    </div>
                    {(branch.phone || branch.email) && (
                      <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "3px" }}>
                        {[branch.phone, branch.email].filter(Boolean).join(" · ")}
                      </div>
                    )}
                    <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "4px" }}>
                      {branch.staffCount} staff · {branch.verificationCount} verifications
                    </div>
                  </div>

                  <span
                    className="badge"
                    style={{
                      background: isActive ? "rgba(48, 209, 88, 0.15)" : "rgba(255, 159, 10, 0.15)",
                      color: isActive ? "#30d158" : "#f59e0b",
                      fontSize: "11px",
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {isActive ? "Active" : "Inactive"}
                  </span>
                </div>

                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    onClick={() => openEdit(branch)}
                    style={{
                      flex: 1,
                      padding: "8px",
                      borderRadius: "var(--radius-sm)",
                      border: "1px solid var(--glass-border)",
                      background: "transparent",
                      color: "inherit",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteModal({
                        branch,
                        reassignToBranchId: "",
                      })
                    }
                    style={{
                      padding: "8px 14px",
                      borderRadius: "var(--radius-sm)",
                      border: "1px solid rgba(255, 69, 58, 0.3)",
                      background: "rgba(255, 69, 58, 0.1)",
                      color: "var(--tg-theme-destructive-text-color, #ff453a)",
                      fontSize: "12.5px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Branch Modal */}
      {formMode !== "closed" && (
        <div
          className="modal-overlay"
          onClick={() => !saving && setFormMode("closed")}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            zIndex: 90,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: "430px", padding: "20px" }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: 800, marginBottom: "12px" }}>
              {formMode === "create" ? "Add Branch" : "Edit Branch"}
            </h3>

            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {formError && (
                <div
                  style={{
                    background: "rgba(255, 69, 58, 0.12)",
                    border: "1px solid rgba(255, 69, 58, 0.35)",
                    color: "#ff6961",
                    padding: "9px 12px",
                    borderRadius: "10px",
                    fontSize: "12.5px",
                  }}
                >
                  {formError}
                </div>
              )}

              <div>
                <label className="form-label">
                  Branch Name <span style={{ color: "#ff453a" }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Bole Medhanialem Branch"
                  required
                  disabled={saving}
                />
              </div>

              <div>
                <label className="form-label">Address / Location</label>
                <input
                  type="text"
                  className="form-input"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Bole Road, Addis Ababa"
                  disabled={saving}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label className="form-label">Phone</label>
                  <input
                    type="tel"
                    className="form-input"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0911..."
                    disabled={saving}
                  />
                </div>
                <div>
                  <label className="form-label">Status</label>
                  <select
                    className="form-input"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "ACTIVE" | "INACTIVE")}
                    disabled={saving}
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="form-input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="branch@business.com"
                  disabled={saving}
                />
              </div>

              <div style={{ display: "flex", gap: "10px", marginTop: "6px" }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => setFormMode("closed")}
                  style={{ flex: 1 }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving}
                  style={{ flex: 1 }}
                >
                  {saving ? "Saving..." : formMode === "create" ? "Create Branch" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation & Linked Data Warning Modal */}
      {deleteModal && (
        <div
          className="modal-overlay"
          onClick={() => !saving && setDeleteModal(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            zIndex: 95,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            className="card"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "100%", maxWidth: "430px", padding: "20px" }}
          >
            <h3 style={{ fontSize: "18px", fontWeight: 800, marginBottom: "8px" }}>
              {deleteModal.linkedData ? "Branch Has Linked Records" : "Delete Branch?"}
            </h3>

            {deleteModal.linkedData ? (
              <div style={{ fontSize: "13px", color: "#cbd5e1", lineHeight: 1.5, marginBottom: "14px" }}>
                <p style={{ marginBottom: "8px" }}>
                  <strong>{deleteModal.branch.name}</strong> has{" "}
                  <strong>{deleteModal.linkedData.staffCount}</strong> staff member(s) and{" "}
                  <strong>{deleteModal.linkedData.verificationCount}</strong> verification record(s).
                </p>
                {otherBranches.length > 0 && (
                  <div style={{ marginTop: "10px" }}>
                    <label className="form-label">Reassign linked staff &amp; records to:</label>
                    <select
                      className="form-input"
                      value={deleteModal.reassignToBranchId}
                      onChange={(e) =>
                        setDeleteModal({ ...deleteModal, reassignToBranchId: e.target.value })
                      }
                    >
                      <option value="">Archive without reassigning (keep history)</option>
                      {otherBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <p style={{ fontSize: "12px", color: "#94a3b8", marginTop: "8px" }}>
                  Soft-deleting archives this branch so historical verification records remain intact.
                </p>
              </div>
            ) : (
              <p className="text-muted text-sm" style={{ marginBottom: "16px" }}>
                Are you sure you want to delete <strong>{deleteModal.branch.name}</strong>?
              </p>
            )}

            <div style={{ display: "flex", gap: "10px" }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={saving}
                onClick={() => setDeleteModal(null)}
                style={{ flex: 1 }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={saving}
                onClick={() => void handleConfirmDelete(Boolean(deleteModal.linkedData))}
                style={{ flex: 1 }}
              >
                {saving
                  ? "Processing..."
                  : deleteModal.linkedData
                  ? deleteModal.reassignToBranchId
                    ? "Reassign & Archive"
                    : "Archive Branch"
                  : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
