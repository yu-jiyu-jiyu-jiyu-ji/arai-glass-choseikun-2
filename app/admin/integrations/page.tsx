"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";

type WorkerRow = { id: string; name: string; surveyMain: boolean; calendarLinked: boolean };
type RecentIssue = { at: string; url: string; assignmentMode: string; workerNames: string[]; source: string };

type IntegrationState = {
  configured: boolean;
  loggedIn: boolean;
  origin?: string;
  mcpUrl?: string;
  authorizationUrl?: string;
  tokenUrl?: string;
  scopes?: string;
  gemini?: {
    redirectUri: string;
    clientId: string;
    clientSecret: string;
    pkce: boolean;
    httpBasic: boolean;
  };
  recentIssues?: RecentIssue[];
};

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <label className="block text-sm font-bold">
      {label}
      <div className="mt-1 flex gap-2">
        <input readOnly className="w-full rounded-xl border-2 border-slate-300 bg-slate-50 px-3 py-3 font-mono text-xs" value={value} />
        <button
          type="button"
          className="inline-flex min-w-20 items-center justify-center gap-1 rounded-xl border border-slate-300 px-3 text-sm font-bold"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
          {copied ? "済" : "コピー"}
        </button>
      </div>
    </label>
  );
}

export default function IntegrationsPage() {
  const [state, setState] = useState<IntegrationState | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [assignmentMode, setAssignmentMode] = useState<"single" | "pair">("pair");
  const [customerName, setCustomerName] = useState("");
  const [issuedUrl, setIssuedUrl] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [nextPassword, setNextPassword] = useState("");

  const load = async () => {
    const res = await fetch("/api/integrations");
    const data = (await res.json()) as IntegrationState;
    setState(data);
    if (data.loggedIn) {
      const wRes = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "listWorkers" }),
      });
      const wData = await wRes.json();
      if (wRes.ok) setWorkers(wData.workers ?? []);
    }
  };

  useEffect(() => {
    void load().catch(() => setError("読み込みに失敗しました"));
  }, []);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "処理に失敗しました");
      return data;
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-600">
        <Loader2 className="mr-2 h-6 w-6 animate-spin" />
        読み込み中…
      </div>
    );
  }

  if (!state.configured || !state.loggedIn) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-4 py-10">
        <h1 className="text-2xl font-bold">AI連携</h1>
        <p className="text-sm leading-relaxed text-slate-600">
          {state.configured
            ? "連携パスワードを入力してください。"
            : "最初に連携パスワードを決めてください。Gemini や ChatGPT をつなぐときにも使います。"}
        </p>
        <input
          type="password"
          className="w-full rounded-xl border-2 border-slate-300 px-3 py-3"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={state.configured ? "連携パスワード" : "8文字以上"}
        />
        {error && <p className="text-sm font-bold text-red-600">{error}</p>}
        <button
          type="button"
          disabled={busy || password.length < (state.configured ? 1 : 8)}
          className="w-full rounded-xl bg-orange-500 py-3 font-bold text-white disabled:opacity-60"
          onClick={async () => {
            try {
              await post({ action: state.configured ? "login" : "setup", password });
              setPassword("");
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : "失敗しました");
            }
          }}
        >
          {state.configured ? "ログイン" : "パスワードを設定してはじめる"}
        </button>
      </main>
    );
  }

  const gemini = state.gemini!;

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">AI連携</h1>
          <p className="mt-1 text-sm text-slate-600">
            Gemini と ChatGPT の dots から、職人確認と予約URL発行ができます。下の値を各画面へコピーしてください。
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold"
          onClick={async () => {
            await post({ action: "logout" });
            await load();
          }}
        >
          ログアウト
        </button>
      </div>

      {message && <p className="text-sm font-bold text-green-700">{message}</p>}
      {error && <p className="text-sm font-bold text-red-600">{error}</p>}

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold">1. 共通の接続先</h2>
        <CopyField label="MCPサーバーURL" value={state.mcpUrl ?? ""} />
        <CopyField label="認可URL" value={state.authorizationUrl ?? ""} />
        <CopyField label="トークンURL" value={state.tokenUrl ?? ""} />
        <CopyField label="スコープ" value={state.scopes ?? ""} />
        <p className="text-xs leading-relaxed text-slate-600">
          接続には公開された HTTPS のURLが必要です。いま Gemini で試すときは、この画面に出ている
          テスト環境のURLを使ってください。本番にはまだ MCP がありません。
        </p>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold">2. Gemini 法人プランへの貼り付け</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
          <li>Gemini の管理画面で「カスタム MCP サーバー」を追加する</li>
          <li>認証は OAuth 2.0 を選ぶ</li>
          <li>次の値を貼る。PKCE は有効、HTTP Basic 認証も有効のまま</li>
          <li>「認証を確認」を押し、調整くんの連携パスワードで許可する</li>
        </ol>
        <CopyField label="MCPサーバーURL" value={state.mcpUrl ?? ""} />
        <CopyField label="認可URL" value={state.authorizationUrl ?? ""} />
        <CopyField label="トークンURL" value={state.tokenUrl ?? ""} />
        <CopyField label="クライアントID" value={gemini.clientId} />
        <CopyField label="クライアントシークレット" value={gemini.clientSecret} />
        <CopyField label="スコープ" value={state.scopes ?? ""} />
        <CopyField label="Gemini側のリダイレクトURL（確認用）" value={gemini.redirectUri} />
        <button
          type="button"
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold"
          onClick={async () => {
            if (!window.confirm("シークレットを再発行すると、今の Gemini 接続はやり直しになります。続けますか？")) return;
            try {
              await post({ action: "rotateSecret" });
              setMessage("クライアントシークレットを再発行しました");
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : "再発行に失敗しました");
            }
          }}
        >
          シークレットを再発行
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold">3. ChatGPT dots への接続</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
          <li>ChatGPT の Web で Plugins を開く</li>
          <li>カスタム MCP サーバーを追加する</li>
          <li>MCPサーバーURLを貼り、認証は OAuth を選ぶ</li>
          <li>表示された許可画面で、調整くんの連携パスワードを入れて許可する</li>
        </ol>
        <CopyField label="MCPサーバーURL" value={state.mcpUrl ?? ""} />
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold">4. 画面から試し発行</h2>
        <p className="text-sm text-slate-600">AIをつなぐ前に、同じ処理で予約URLが作れるか確認できます。</p>
        <div className="flex flex-wrap gap-2">
          {workers.map((w) => (
            <label key={w.id} className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold">
              <input
                type="checkbox"
                checked={selectedNames.includes(w.name)}
                onChange={() =>
                  setSelectedNames((prev) => (prev.includes(w.name) ? prev.filter((n) => n !== w.name) : [...prev, w.name]))
                }
              />
              {w.name}
            </label>
          ))}
        </div>
        <div className="flex gap-3">
          {(
            [
              ["pair", "ペア(2名同時)"],
              ["single", "誰か1名"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm font-bold">
              <input type="radio" checked={assignmentMode === value} onChange={() => setAssignmentMode(value)} />
              {label}
            </label>
          ))}
        </div>
        <input
          className="w-full rounded-xl border-2 border-slate-300 px-3 py-3 text-sm"
          placeholder="お客様氏名（任意）"
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          className="w-full rounded-xl bg-orange-500 py-3 font-bold text-white disabled:opacity-60"
          onClick={async () => {
            try {
              const data = await post({
                action: "testIssue",
                workerNames: selectedNames,
                assignmentMode,
                customerName,
              });
              setIssuedUrl(data.url);
              setMessage("予約URLを発行しました");
              await load();
            } catch (e) {
              setError(e instanceof Error ? e.message : "発行に失敗しました");
            }
          }}
        >
          予約URLを発行
        </button>
        {issuedUrl && <p className="break-all rounded-xl bg-green-50 p-3 font-mono text-sm text-green-900">{issuedUrl}</p>}
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-bold">連携パスワードの変更</h2>
        <input
          type="password"
          className="w-full rounded-xl border-2 border-slate-300 px-3 py-3 text-sm"
          placeholder="現在の連携パスワード"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
        <input
          type="password"
          className="w-full rounded-xl border-2 border-slate-300 px-3 py-3 text-sm"
          placeholder="新しい連携パスワード（8文字以上）"
          value={nextPassword}
          onChange={(e) => setNextPassword(e.target.value)}
        />
        <button
          type="button"
          disabled={busy || nextPassword.length < 8}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold disabled:opacity-60"
          onClick={async () => {
            try {
              await post({ action: "changePassword", currentPassword, password: nextPassword });
              setCurrentPassword("");
              setNextPassword("");
              setMessage("連携パスワードを変更しました");
            } catch (e) {
              setError(e instanceof Error ? e.message : "変更に失敗しました");
            }
          }}
        >
          パスワードを変更
        </button>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">最近の発行</h2>
        {(state.recentIssues ?? []).length === 0 ? (
          <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-600">まだありません。</p>
        ) : (
          (state.recentIssues ?? []).map((item) => (
            <article key={`${item.at}-${item.url}`} className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="break-all font-mono text-sm text-blue-900">{item.url}</p>
              <p className="mt-1 text-xs text-slate-600">
                {item.assignmentMode === "single" ? "誰か1名" : "ペア"} / {item.workerNames.join("・")} / {item.source}
              </p>
            </article>
          ))
        )}
      </section>
    </main>
  );
}
