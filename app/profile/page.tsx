"use client";

import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail,
  signOut,
} from "firebase/auth";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { auth, db } from "@/lib/firebase";
import { browserTimeZone } from "@/lib/time";
import { useRouter } from "next/navigation";

export default function ProfilePage() {
  return <RequireAuth><ProfileInner /></RequireAuth>;
}

function ProfileInner() {
  const { user, role } = useAuth();
  const router = useRouter();
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accountMessage, setAccountMessage] = useState("");
  const [accountMessageIsError, setAccountMessageIsError] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");

  useEffect(() => {
    (async () => {
      if (!user) return;
      setDisplayName(user.displayName || "");
      setEmail(user.email || "");
      const snap = await getDoc(doc(db, "profiles", user.uid));
      if (snap.exists()) {
        setEmailEnabled(snap.data().reminderEmailEnabled !== false);
        setDisplayName(snap.data().displayName || user.displayName || "");
      }
      setLoading(false);
    })();
  }, [user]);

  async function savePreferences() {
    if (!user) return;
    await setDoc(doc(db, "profiles", user.uid), {
      reminderEmailEnabled: emailEnabled,
      timeZone: browserTimeZone(),
    }, { merge: true });
    setSaved("Preference saved.");
  }

  async function checkDisplayNameAvailable(nextName: string) {
    const response = await fetch("/api/auth/display-name-exists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: nextName, excludeUid: user?.uid || "" }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || "Could not check this display name.");
    return !result.exists;
  }

  async function checkEmailAvailable(nextEmail: string) {
    const response = await fetch("/api/auth/email-exists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: nextEmail }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result?.error || "Could not check this email address.");
    return !result.exists;
  }

  async function saveAccount() {
    if (!user) return;
    setAccountMessage("");
    setAccountMessageIsError(false);

    const nextName = displayName.trim();
    const nextEmail = email.trim();
    const currentName = String(user.displayName || "").trim();
    const nameChanged = nextName !== currentName;
    const emailChanged = nextEmail.toLowerCase() !== String(user.email || "").toLowerCase();
    const passwordChanged = newPassword.length > 0;

    if (!nextName) {
      setAccountMessageIsError(true);
      setAccountMessage("Display name cannot be empty.");
      return;
    }
    if (passwordChanged && newPassword !== confirmPassword) {
      setAccountMessageIsError(true);
      setAccountMessage("New passwords do not match.");
      return;
    }
    if (passwordChanged && newPassword.length < 6) {
      setAccountMessageIsError(true);
      setAccountMessage("New password must be at least 6 characters.");
      return;
    }
    if ((emailChanged || passwordChanged) && !currentPassword) {
      setAccountMessageIsError(true);
      setAccountMessage("Enter your current password to change email or password.");
      return;
    }

    setAccountBusy(true);
    try {
      if (nameChanged && !(await checkDisplayNameAvailable(nextName))) {
        setAccountMessageIsError(true);
      setAccountMessage("That display name is already used by another player. Please choose a different name.");
        return;
      }
      if (emailChanged && !(await checkEmailAvailable(nextEmail))) {
        setAccountMessageIsError(true);
      setAccountMessage("That email address is already used by another account.");
        return;
      }

      if (emailChanged || passwordChanged) {
        if (!user.email) throw new Error("Current account email is unavailable.");
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
      }

      if (nameChanged) {
        await updateProfile(user, { displayName: nextName });
        await setDoc(doc(db, "profiles", user.uid), { displayName: nextName }, { merge: true });
      }

      if (emailChanged) {
        await verifyBeforeUpdateEmail(user, nextEmail);
      }

      if (passwordChanged) {
        await updatePassword(user, newPassword);
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");

      setAccountMessageIsError(false);
      if (emailChanged) {
        const savedParts = [nameChanged ? "display name" : "", passwordChanged ? "password" : ""].filter(Boolean);
        const prefix = savedParts.length ? `${savedParts.join(" and ")} saved. ` : "";
        setAccountMessage(
          `${prefix}Email change requested for ${nextEmail}. Check that inbox and confirm the verification link; until then your sign-in email remains ${user.email || "your current email"}.`
        );
      } else if (nameChanged || passwordChanged) {
        setAccountMessage("Account changes saved.");
      } else {
        setAccountMessage("No account changes to save.");
      }
    } catch (error: any) {
      console.error(error);
      setAccountMessageIsError(true);
      const code = String(error?.code || "");
      if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") {
        setAccountMessage("Current password is incorrect.");
      } else if (code === "auth/email-already-in-use") {
        setAccountMessageIsError(true);
      setAccountMessage("That email address is already used by another account.");
      } else if (code === "auth/too-many-requests") {
        setAccountMessage("Too many attempts. Please wait and try again.");
      } else {
        setAccountMessage(error?.message || "Could not save account changes.");
      }
    } finally {
      setAccountBusy(false);
    }
  }


  async function deleteMyAccount() {
    if (!user || role === "admin") return;

    const confirmation = window.prompt(
      "Delete your Sports Challenge account? You will no longer be able to sign in. Your historical picks and statistics will remain, but your name and email will be replaced with Deleted player.\n\nType DELETE to confirm."
    );
    if (confirmation !== "DELETE") return;

    setDeleteBusy(true);
    setDeleteMessage("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "delete" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || "Could not delete account.");

      await signOut(auth);
      router.replace("/");
    } catch (error: any) {
      console.error(error);
      setDeleteMessage(error?.message || "Could not delete account.");
      setDeleteBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="card stack">
        <div>
          <h1>Profile</h1>
          <p className="muted">Update your Sports Challenge account information.</p>
        </div>

        <div>
          <label className="label">Display name</label>
          <input className="input" value={displayName} onChange={e => setDisplayName(e.target.value)} />
        </div>

        <div>
          <label className="label">Email</label>
          <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} />
          <div className="muted" style={{ marginTop: 5 }}>
            Changing email sends a verification link to the new address. The change becomes active after verification.
          </div>
        </div>

        <div>
          <label className="label">Current password</label>
          <input
            className="input"
            type="password"
            value={currentPassword}
            onChange={e => setCurrentPassword(e.target.value)}
            placeholder="Required only for email/password changes"
          />
        </div>

        <div className="grid grid-2">
          <div>
            <label className="label">New password</label>
            <input
              className="input"
              type="password"
              minLength={6}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="Leave blank to keep current password"
            />
          </div>
          <div>
            <label className="label">Confirm new password</label>
            <input
              className="input"
              type="password"
              minLength={6}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="Repeat new password"
            />
          </div>
        </div>

        <div className="row">
          <button className="btn" onClick={saveAccount} disabled={accountBusy}>
            {accountBusy ? "Saving…" : "Save account changes"}
          </button>
          {accountMessage && <span className={accountMessageIsError ? "account-message error" : "account-message success"}>{accountMessage}</span>}
        </div>

        <p className="muted" style={{ margin: 0 }}>
          <b>Role:</b> {role} · <b>Local timezone:</b> {browserTimeZone()}
        </p>
      </div>

      <div className="card stack">
        <div>
          <h2 style={{marginBottom:4}}>Email notifications</h2>
          <p className="muted" style={{margin:0}}>
            The administrator controls the global reminder schedule. You can opt out of email reminders here.
          </p>
        </div>

        {loading ? <div className="muted">Loading preference…</div> : <>
          <label className="setting-row">
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={e => setEmailEnabled(e.target.checked)}
            />
            <span>
              <strong>Email reminders</strong>
              <span className="muted">Receive Sports Challenge result and pick-reminder emails when email delivery is enabled.</span>
            </span>
          </label>

          <div className="row">
            <button className="btn" onClick={savePreferences}>Save</button>
            {saved && <span className="muted">{saved}</span>}
          </div>

          <div className="notice">
            <strong>Email delivery status: OFF for now.</strong>
            <span> The schedule can already be configured by Admin, but actual email sending will be connected later.</span>
          </div>
        </>}
      </div>

      {role !== "admin" && <div className="card stack">
        <div>
          <h2 style={{marginBottom:4}}>Leave Sports Challenge</h2>
          <p className="muted" style={{margin:0}}>
            Delete your account at any time. You will lose access immediately, but your historical picks and statistics stay in the tournament under the name <strong>Deleted player</strong>.
          </p>
        </div>
        <div className="row">
          <button className="btn danger" onClick={deleteMyAccount} disabled={deleteBusy}>
            {deleteBusy ? "Deleting…" : "Delete my account"}
          </button>
          {deleteMessage && <span className="account-message error">{deleteMessage}</span>}
        </div>
      </div>}
    </div>
  );
}
