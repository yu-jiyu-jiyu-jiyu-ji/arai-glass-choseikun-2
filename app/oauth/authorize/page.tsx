import { Suspense } from "react";
import { resolveClient, redirectAllowed, defaultScope } from "@/lib/mcp/oauth";
import { mcpPasswordConfigured } from "@/lib/mcp/store";
import { AuthorizeForm } from "./authorize-form";

type Search = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

async function AuthorizeContent({ searchParams }: { searchParams: Promise<Search> }) {
  const q = await searchParams;
  const clientId = one(q.client_id);
  const redirectUri = one(q.redirect_uri);
  const state = one(q.state);
  const responseType = one(q.response_type);
  const codeChallenge = one(q.code_challenge);
  const method = one(q.code_challenge_method);
  const scope = defaultScope(one(q.scope) || null);
  const resource = one(q.resource);
  const passwordReady = await mcpPasswordConfigured();

  const client = clientId ? await resolveClient(clientId) : null;
  const redirectOk = Boolean(client && redirectUri && redirectAllowed(client, redirectUri));

  if (!passwordReady) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-bold">連携の準備ができていません</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          先に調整くんの管理画面「AI連携」で連携パスワードを設定してください。
        </p>
      </main>
    );
  }

  if (responseType !== "code" || !client || !redirectOk) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-bold">接続を開始できません</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          クライアント情報または戻り先URLが正しくありません。AI連携画面の値をコピーし直してください。
        </p>
      </main>
    );
  }

  if (method && method !== "S256") {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-2xl font-bold">接続を開始できません</h1>
        <p className="mt-3 text-sm text-slate-600">PKCE は S256 のみ対応しています。</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <p className="text-xs font-bold tracking-widest text-orange-600">CHOSEIKUN</p>
      <h1 className="mt-2 text-2xl font-bold">調整くんへの接続を許可</h1>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        {client.clientName} が、職人一覧の確認と顧客用予約URLの発行を行えるようになります。連携パスワードを入力して許可してください。
      </p>
      <AuthorizeForm
        clientId={client.clientId}
        clientName={client.clientName}
        redirectUri={redirectUri}
        state={state}
        codeChallenge={codeChallenge}
        scope={scope}
        resource={resource}
      />
    </main>
  );
}

export default function AuthorizePage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-lg px-4 py-16 text-slate-600">読み込み中…</main>
      }
    >
      <AuthorizeContent searchParams={searchParams} />
    </Suspense>
  );
}
