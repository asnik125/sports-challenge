"use client";

import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { ensureProfile } from "@/lib/data";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();
  const { user, loading } = useAuth();

  async function destinationForUser(uid: string) {
    const snap = await getDoc(doc(db, "profiles", uid));
    if (!snap.exists()) return null;
    // Only profiles explicitly created with rulesShown:false are in onboarding.
    // Existing profiles without the field continue to Picks normally.
    return snap.data().rulesShown === false ? "/rules" : "/picks";
  }

  useEffect(() => {
    if (loading || !user || submitting) return;
    ensureProfile(
      user.uid,
      user.email || "",
      user.displayName || user.email?.split("@")[0] || "Player"
    )
      .then(() => destinationForUser(user.uid))
      .then(destination => router.replace(destination || "/picks"))
      .catch((error) => {
        console.error("Profile recovery failed:", error);
        setMessage("Your account is signed in, but player profile setup could not be completed. Please try again.");
      });
  }, [user, loading, submitting, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setSubmitting(true);

    let newAccountCreated = false;

    try {
      if (mode === "register") {
        const nextName = name.trim();
        if (!nextName) {
          setMessage("Enter a display name.");
          return;
        }
        if (password !== confirmPassword) {
          setMessage("Passwords do not match.");
          return;
        }
        const nameResponse = await fetch("/api/auth/display-name-exists", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: nextName }),
        });
        const nameResult = await nameResponse.json();
        if (!nameResponse.ok) throw new Error(nameResult?.error || "Could not check this display name.");
        if (nameResult.exists) {
          setMessage("That display name is already used by another player. Please choose a different name.");
          return;
        }
        const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
        newAccountCreated = true;
        await updateProfile(credential.user, { displayName: nextName });
        await ensureProfile(
          credential.user.uid,
          email,
          nextName
        );
        // Registration signs the user in automatically. New profiles start with
        // rulesShown:false, so their first authenticated screen is Rules.
        router.push("/rules");
      } else {
        const credential = await signInWithEmailAndPassword(auth, email, password);
        await ensureProfile(
          credential.user.uid,
          credential.user.email || email,
          credential.user.displayName || email.split("@")[0]
        );
        router.push((await destinationForUser(credential.user.uid)) || "/picks");
      }
    } catch (err: any) {
      if (mode === "register" && newAccountCreated) {
        // Firebase Auth account creation signs the user in immediately. If the
        // Firestore player profile could not be created, do not leave a
        // half-created account silently inside the app. A normal Login will
        // retry ensureProfile() and repair the account.
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error("Could not sign out after incomplete registration:", signOutError);
        }
        setMode("login");
        setMessage("Your account was created, but player setup was interrupted. Please log in with the same email to finish setup.");
      } else {
        setMessage(err.message ?? "Authentication failed.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function forgotPassword() {
    setMessage("");
    const targetEmail = email.trim();
    if (!targetEmail) {
      setMessage("Enter your email address first.");
      return;
    }

    try {
      const response = await fetch("/api/auth/email-exists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail }),
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result?.error || "Could not check this email address.");
      }
      if (!result.exists) {
        setMessage("No Sports Challenge account was found for this email address.");
        return;
      }

      await sendPasswordResetEmail(auth, targetEmail);
      setMessage("Password reset email sent. Check your inbox and spam folder.");
    } catch (err: any) {
      setMessage(err.message ?? "Could not send password reset email.");
    }
  }

  if (loading || (user && !submitting)) {
    return <div className="card">Loading…</div>;
  }

  return (
    <div className="card" style={{ maxWidth: 520, margin: "30px auto" }}>
      <h1>{mode === "login" ? "Login" : "Register"}</h1>

      <div className="game-intro">
        <strong>Pick the winners. Earn points. Climb the standings.</strong>
        <div>Sports Challenge is a friendly season-long prediction game. Join at any time and make your picks before each game starts.</div>
      </div>

      <form className="stack" onSubmit={submit}>
        {mode === "register" && (
          <div>
            <label className="label">Display name</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
        )}

        <div>
          <label className="label">Email</label>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div>
          <label className="label">Password</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
        </div>

        {mode === "register" && (
          <div>
            <label className="label">Confirm password</label>
            <input
              className="input"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={6}
            />
          </div>
        )}

        {mode === "login" && (
          <button
            type="button"
            className="link-button"
            onClick={forgotPassword}
          >
            Forgot password?
          </button>
        )}

        {message && <div className="muted">{message}</div>}

        <button className="btn" type="submit" disabled={submitting}>
          {submitting ? "Please wait…" : mode === "login" ? "Login" : "Create account"}
        </button>
      </form>

      <hr style={{ margin: "18px 0", border: 0, borderTop: "1px solid #e1e6eb" }} />

      <button
        className="btn secondary"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setMessage("");
          setConfirmPassword("");
        }}
      >
        {mode === "login"
          ? "Need an account? Register"
          : "Already registered? Login"}
      </button>
    </div>
  );
}
