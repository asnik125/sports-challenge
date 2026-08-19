"use client";

import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
} from "firebase/auth";
import { auth } from "@/lib/firebase";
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
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && user) router.replace("/picks");
  }, [user, loading, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");

    try {
      if (mode === "register") {
        if (password !== confirmPassword) {
          setMessage("Passwords do not match.");
          return;
        }
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(credential.user, { displayName: name });
        await ensureProfile(
          credential.user.uid,
          email,
          name || email.split("@")[0]
        );
      } else {
        const credential = await signInWithEmailAndPassword(auth, email, password);
        await ensureProfile(
          credential.user.uid,
          credential.user.email || email,
          credential.user.displayName || email.split("@")[0]
        );
      }

      router.push("/picks");
    } catch (err: any) {
      setMessage(err.message ?? "Authentication failed.");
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
      await sendPasswordResetEmail(auth, targetEmail);
      setMessage("Password reset email sent. Check your inbox and spam folder.");
    } catch (err: any) {
      setMessage(err.message ?? "Could not send password reset email.");
    }
  }

  if (loading || user) {
    return <div className="card">Loading…</div>;
  }

  return (
    <div className="card" style={{ maxWidth: 520, margin: "30px auto" }}>
      <h1>{mode === "login" ? "Login" : "Register"}</h1>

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

        <button className="btn" type="submit">
          {mode === "login" ? "Login" : "Create account"}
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
