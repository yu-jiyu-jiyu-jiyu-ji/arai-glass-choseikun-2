"use client";

import { useState } from "react";

export function AuthorizeForm(props: {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope: string;
  resource: string;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (decision: "allow" | "deny") => {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/oauth/authorize/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...props, password, decision }),
      });
      const data = (await res.json()) as { redirect?: string; error?: string };
      if (!res.ok || !data.redirect) throw new Error(data.error || "許可に失敗しました");
      window.location.href = data.redirect;
    } catch (e) {
      setError(e instanceof Error ? e.message : "許可に失敗しました");
      setSending(false);
    }
  };

  return (
    <form
      className="mt-8 space-y-4 rounded-2xl border border-slate-200 bg-white p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit("allow");
      }}
    >
      <label className="block text-sm font-bold">
        連携パスワード
        <input
          type="password"
          className="mt-1 w-full rounded-xl border-2 border-slate-300 px-3 py-3"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </label>
      {error && (
        <p className="text-sm font-bold text-red-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <button
          type="submit"
          disabled={sending || !password}
          className="flex-1 rounded-xl bg-orange-500 py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          許可する
        </button>
        <button
          type="button"
          disabled={sending}
          onClick={() => void submit("deny")}
          className="flex-1 rounded-xl border border-slate-300 py-3 text-sm font-bold"
        >
          拒否する
        </button>
      </div>
    </form>
  );
}
