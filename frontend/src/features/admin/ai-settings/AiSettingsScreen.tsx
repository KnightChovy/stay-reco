"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Bot,
  FlaskConical,
  Gauge,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  AI_SAFETY_LEVELS,
  type AiSafetyLevel,
  type AiSettings,
  type KnowledgeArticle,
  type KnowledgeHit,
  type SandboxResult,
  type UpdateAiSettingsInput,
} from "@stayreco/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ErrorState, LoadingState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api-error";
import * as aiAdmin from "@/services/ai-admin.service";
import { adminKeys, useAdminMutation } from "../api/admin-queries";
import { PageTitle, Panel } from "../admin-primitives";

const aiKeys = {
  settings: () => [...adminKeys.all, "ai-settings"] as const,
  articles: () => [...adminKeys.all, "knowledge-articles"] as const,
  categories: () => [...adminKeys.all, "knowledge-categories"] as const,
};

const SAFETY_LABELS: Record<AiSafetyLevel, { label: string; hint: string }> = {
  STRICT: { label: "Nghiêm ngặt", hint: "Chặn cả nội dung có khả năng thấp là độc hại." },
  BALANCED: { label: "Cân bằng", hint: "Chặn từ mức trung bình (mặc định)." },
  RELAXED: { label: "Nới lỏng", hint: "Chỉ chặn nội dung chắc chắn độc hại." },
};

const usd = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }) : "—";

/** A settings form's draft: the stored settings with the admin's unsaved changes laid over them. */
type Draft = Pick<AiSettings, "assistantEnabled" | "marketingEnabled" | "handoffEnabled" | "groundedAnswers" | "models" | "limits" | "safety">;

const draftOf = (s: AiSettings): Draft => ({
  assistantEnabled: s.assistantEnabled,
  marketingEnabled: s.marketingEnabled,
  handoffEnabled: s.handoffEnabled,
  groundedAnswers: s.groundedAnswers,
  models: { ...s.models },
  limits: { ...s.limits },
  safety: { level: s.safety.level, blockedTerms: [...s.safety.blockedTerms] },
});

/**
 * System AI Settings (UC81, SRS 3.16.8): the model of each AI function, the Gemini key (masked), usage limits, safety
 * filters, the knowledge base the assistant answers from (3.4.5) and a sandbox to try a prompt.
 */
export function AiSettingsScreen() {
  const settings = useQuery({ queryKey: aiKeys.settings(), queryFn: aiAdmin.getAiSettings });

  return (
    <div className="space-y-6">
      <PageTitle
        eyebrow="Quản trị hệ thống"
        title="Cấu hình AI toàn hệ thống"
        description="Chọn mô hình cho từng chức năng AI, quản lý khóa API, đặt hạn mức và bộ lọc an toàn, quản lý kho tri thức mà trợ lý dùng để trả lời, và chạy thử một câu hỏi."
      />
      {settings.isLoading ? (
        <LoadingState label="Đang tải cấu hình AI…" />
      ) : !settings.data ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <>
          <UsageTiles settings={settings.data} />
          <SettingsForm key={settings.data.updatedAt ?? "default"} settings={settings.data} />
          <ApiKeyPanel settings={settings.data} />
          <KnowledgePanel settings={settings.data} />
          <SandboxPanel />
        </>
      )}
    </div>
  );
}

function UsageTiles({ settings }: { settings: AiSettings }) {
  const u = settings.usage;
  const tiles = [
    {
      label: "Chi phí tháng này",
      value: usd(u.monthCostUsd),
      hint: `${u.monthCalls.toLocaleString("vi-VN")} lần gọi · ${(u.monthInputTokens + u.monthOutputTokens).toLocaleString("vi-VN")} tokens`,
    },
    {
      label: "Câu trả lời được khách thích",
      value: u.assistantAnswersRated ? `${Math.round((u.assistantAnswersLiked / u.assistantAnswersRated) * 100)}%` : "—",
      hint: u.assistantAnswersRated ? `${u.assistantAnswersLiked}/${u.assistantAnswersRated} lượt 👍 trong tháng` : "Chưa có lượt đánh giá 👍/👎",
    },
    {
      label: "Độ trễ trung bình",
      value: u.avgLatencyMs === null ? "—" : `${(u.avgLatencyMs / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} giây`,
      hint: "Mỗi lần gọi mô hình trong tháng",
    },
    {
      label: "Tin nhắn trợ lý hôm nay",
      value: u.assistantMessagesToday.toLocaleString("vi-VN"),
      hint: settings.limits.assistantMessagesPerDay
        ? `Mỗi khách tối đa ${settings.limits.assistantMessagesPerDay} tin/ngày`
        : "Không giới hạn số tin mỗi ngày",
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {tiles.map((t) => (
        <Panel key={t.label} className="gap-1 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.label}</p>
          <p className="text-2xl font-bold text-primary">{t.value}</p>
          <p className="text-xs text-muted-foreground">{t.hint}</p>
        </Panel>
      ))}
    </div>
  );
}

function SectionTitle({ icon: Icon, children }: { icon: typeof Bot; children: string }) {
  return (
    <h2 className="flex items-center gap-3 text-lg font-bold">
      <Icon className="size-5 shrink-0 text-primary" aria-hidden />
      {children}
    </h2>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl bg-muted/60 p-4">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={(v) => onChange(v)} aria-label={label} />
    </label>
  );
}

/** Optional number: empty is "no limit" (null). */
function LimitInput({
  label,
  hint,
  value,
  onChange,
  step = 1,
  allowEmpty = true,
}: {
  label: string;
  hint: string;
  value: number | null;
  onChange: (v: number | null) => void;
  step?: number;
  allowEmpty?: boolean;
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-semibold">{label}</span>
      <Input
        type="number"
        min={step}
        step={step}
        value={value ?? ""}
        placeholder={allowEmpty ? "Không giới hạn" : undefined}
        onChange={(e) => onChange(e.target.value === "" ? (allowEmpty ? null : value) : Number(e.target.value))}
        className="h-10 max-w-xs"
      />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}

function SettingsForm({ settings }: { settings: AiSettings }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  const [term, setTerm] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const save = useAdminMutation((input: UpdateAiSettingsInput) => aiAdmin.updateAiSettings(input));
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(settings));
  const set = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }));
  const modelSelect = (key: keyof Draft["models"], options: string[]) => (
    <NativeSelect
      value={draft.models[key]}
      onChange={(e) => set({ models: { ...draft.models, [key]: e.target.value } })}
      className="w-full sm:w-64"
    >
      {[...new Set([draft.models[key], ...options])].map((m) => (
        <NativeSelectOption key={m} value={m}>
          {m}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
  const addTerm = () => {
    const t = term.trim().toLowerCase();
    if (t.length >= 2 && !draft.safety.blockedTerms.includes(t)) {
      set({ safety: { ...draft.safety, blockedTerms: [...draft.safety.blockedTerms, t] } });
    }
    setTerm("");
  };

  return (
    <>
      <Panel className="gap-4 p-6">
        <SectionTitle icon={Bot}>1. Mô hình cho từng chức năng</SectionTitle>
        {(
          [
            ["assistant", "Trợ lý chat & tư vấn đặt phòng", "Khách hỏi, tìm phòng, đặt và huỷ trong khung chat.", settings.modelOptions.text],
            ["marketing", "Viết nội dung marketing", "Bài đăng, giọng thương hiệu, ý tưởng cho khách sạn.", settings.modelOptions.text],
            ["image", "Vẽ ảnh marketing", "Ảnh minh hoạ cho bài đăng.", settings.modelOptions.image],
          ] as const
        ).map(([key, name, hint, options]) => (
          <div key={key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/60 p-4">
            <div>
              <h3 className="text-sm font-semibold">{name}</h3>
              <p className="text-xs text-muted-foreground">{hint}</p>
            </div>
            {modelSelect(key, [...options])}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Thuật toán gợi ý khách sạn chạy riêng bằng Python (xem trang Đánh giá gợi ý), không dùng mô hình ngôn ngữ.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <Toggle
            label="Bật trợ lý AI cho khách"
            hint="Tắt: khung chat báo trợ lý tạm nghỉ, khách vẫn đặt phòng bình thường."
            checked={draft.assistantEnabled}
            onChange={(v) => set({ assistantEnabled: v })}
          />
          <Toggle
            label="Bật AI viết nội dung marketing"
            hint="Tắt: nhân viên không tạo được bài hay ảnh bằng AI."
            checked={draft.marketingEnabled}
            onChange={(v) => set({ marketingEnabled: v })}
          />
        </div>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel className="gap-4 p-6">
          <SectionTitle icon={Gauge}>3. Hạn mức sử dụng</SectionTitle>
          <LimitInput
            label="Tin nhắn trợ lý mỗi khách mỗi ngày"
            hint="Quá hạn mức, khách thấy thông báo hết lượt tới 0 giờ hôm sau."
            value={draft.limits.assistantMessagesPerDay}
            onChange={(v) => set({ limits: { ...draft.limits, assistantMessagesPerDay: v } })}
          />
          <LimitInput
            label="Chi phí trợ lý mỗi khách mỗi tháng (USD)"
            hint="Để trống: không giới hạn, chi phí vẫn được ghi lại."
            step={0.01}
            value={draft.limits.assistantMonthlyUsd}
            onChange={(v) => set({ limits: { ...draft.limits, assistantMonthlyUsd: v } })}
          />
          <LimitInput
            label="Chi phí AI marketing mỗi khách sạn mỗi tháng (USD)"
            hint="Hết ngân sách, khách sạn chờ tới đầu tháng sau."
            step={0.01}
            allowEmpty={false}
            value={draft.limits.marketingMonthlyUsd}
            onChange={(v) => set({ limits: { ...draft.limits, marketingMonthlyUsd: v ?? draft.limits.marketingMonthlyUsd } })}
          />
        </Panel>

        <Panel className="gap-4 p-6">
          <SectionTitle icon={ShieldCheck}>4. Bộ lọc an toàn & chống bịa</SectionTitle>
          <div className="grid gap-2" role="radiogroup" aria-label="Mức lọc nội dung">
            {AI_SAFETY_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={draft.safety.level === level}
                onClick={() => set({ safety: { ...draft.safety, level } })}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left",
                  draft.safety.level === level ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted/50",
                )}
              >
                <span className="block text-sm font-semibold">{SAFETY_LABELS[level].label}</span>
                <span className="block text-xs text-muted-foreground">{SAFETY_LABELS[level].hint}</span>
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Từ bị chặn</p>
            <p className="text-xs text-muted-foreground">
              Tin nhắn của khách có từ này (không phân biệt hoa thường, dấu) bị từ chối trước khi tới mô hình.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {draft.safety.blockedTerms.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800">
                  {t}
                  <button
                    type="button"
                    aria-label={`Bỏ chặn ${t}`}
                    onClick={() =>
                      set({ safety: { ...draft.safety, blockedTerms: draft.safety.blockedTerms.filter((x) => x !== t) } })
                    }
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTerm();
                  }
                }}
                placeholder="Thêm từ, Enter để thêm"
                className="h-10"
                maxLength={50}
              />
              <Button variant="outline" className="h-10" onClick={addTerm}>
                Thêm
              </Button>
            </div>
          </div>
          <Toggle
            label="Chỉ trả lời chính sách theo kho tri thức"
            hint="Trợ lý bắt buộc tra kho tri thức và không trả lời chính sách theo trí nhớ."
            checked={draft.groundedAnswers}
            onChange={(v) => set({ groundedAnswers: v })}
          />
          <Toggle
            label="Cho phép chuyển khách sang nhân viên"
            hint="Khách bấm “Gặp nhân viên” hoặc trợ lý tự chuyển; nhân viên trả lời trong Hộp thư khách."
            checked={draft.handoffEnabled}
            onChange={(v) => set({ handoffEnabled: v })}
          />
        </Panel>
      </div>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-2xl bg-card/95 p-3 shadow-md ring-1 ring-border backdrop-blur">
        {notice && (
          <p role="status" className={cn("mr-auto text-sm", notice.ok ? "text-emerald-700" : "text-danger")}>
            {notice.text}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {settings.updatedAt ? `Lưu lần cuối ${dateTime(settings.updatedAt)}` : "Đang dùng cấu hình mặc định của máy chủ"}
        </p>
        <Button variant="ghost" className="h-10" disabled={!dirty || save.isPending} onClick={() => setDraft(draftOf(settings))}>
          Huỷ thay đổi
        </Button>
        <Button
          className="h-10 gap-1.5"
          disabled={!dirty || save.isPending}
          onClick={() =>
            save.mutate(draft, {
              onSuccess: () => setNotice({ ok: true, text: "Đã lưu. Áp dụng trong vòng 15 giây." }),
              onError: (e) => setNotice({ ok: false, text: getApiErrorMessage(e, "Không lưu được cấu hình.") }),
            })
          }
        >
          {save.isPending && <Loader2 className="size-4 animate-spin" />} Lưu cấu hình
        </Button>
      </div>
    </>
  );
}

function ApiKeyPanel({ settings }: { settings: AiSettings }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const setApiKey = useAdminMutation((value: string) => aiAdmin.setAiApiKey(value));
  const clear = useAdminMutation(() => aiAdmin.clearAiApiKey());
  const k = settings.apiKey;
  return (
    <Panel className="gap-4 p-6">
      <SectionTitle icon={KeyRound}>2. Khóa API Gemini</SectionTitle>
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted/60 p-4 text-sm">
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-bold",
            k.configured ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800",
          )}
        >
          {k.configured ? "Đã cấu hình" : "Chưa có khóa: mọi chức năng AI đang tắt"}
        </span>
        {k.masked && <span className="font-mono">{k.masked}</span>}
        {k.source && (
          <span className="text-muted-foreground">
            {k.source === "ADMIN" ? `Đặt tại đây, ${dateTime(k.updatedAt)}` : "Lấy từ biến môi trường GEMINI_API_KEY của máy chủ"}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="Dán khóa mới (AIza…)"
          className="h-10 max-w-md"
          aria-label="Khóa API mới"
        />
        <Button
          className="h-10"
          disabled={key.trim().length < 20 || setApiKey.isPending}
          onClick={() => {
            setError(null);
            setApiKey.mutate(key.trim(), {
              onSuccess: () => setKey(""),
              onError: (e) => setError(getApiErrorMessage(e, "Không lưu được khóa.")),
            });
          }}
        >
          Lưu khóa
        </Button>
        {k.source === "ADMIN" && (
          <Button variant="outline" className="h-10" disabled={clear.isPending} onClick={() => clear.mutate()}>
            Dùng lại khóa của máy chủ
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <p className="text-xs text-muted-foreground">
        Khóa được mã hoá (AES-256-GCM) khi lưu và không bao giờ hiển thị lại; nhật ký chỉ ghi 4 ký tự cuối.
      </p>
    </Panel>
  );
}

function KnowledgePanel({ settings }: { settings: AiSettings }) {
  const articles = useQuery({ queryKey: aiKeys.articles(), queryFn: aiAdmin.getKnowledgeArticles });
  const categories = useQuery({ queryKey: aiKeys.categories(), queryFn: aiAdmin.getKnowledgeCategories });
  const reindex = useAdminMutation(() => aiAdmin.reindexKnowledge());
  const remove = useAdminMutation((id: string) => aiAdmin.deleteKnowledgeArticle(id));
  const [editing, setEditing] = useState<KnowledgeArticle | "new" | null>(null);
  const k = settings.knowledge;

  return (
    <Panel className="gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle icon={BookOpen}>5. Kho tri thức của trợ lý</SectionTitle>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="h-10 gap-1.5"
            disabled={reindex.isPending}
            onClick={() => reindex.mutate()}
          >
            {reindex.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Lập chỉ mục
          </Button>
          <Button className="h-10 gap-1.5" onClick={() => setEditing("new")}>
            <Plus className="size-4" /> Thêm bài
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        Bài viết, mô tả khách sạn và loại phòng được chia đoạn và chuyển thành vector (pgvector, 768 chiều). Trợ lý tìm đoạn
        gần nghĩa nhất với câu hỏi rồi chỉ trả lời theo đó. Khách sạn và phòng thay đổi được lập chỉ mục lại mỗi phút.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-muted/60 p-3 text-sm">
          <p className="text-xs text-muted-foreground">Bài viết</p>
          <p className="text-lg font-bold">
            {k.published}/{k.articles} <span className="text-xs font-normal text-muted-foreground">đang xuất bản</span>
          </p>
        </div>
        <div className="rounded-xl bg-muted/60 p-3 text-sm">
          <p className="text-xs text-muted-foreground">Đoạn đã có vector</p>
          <p className="text-lg font-bold">
            {k.embedded.toLocaleString("vi-VN")}/{k.chunks.toLocaleString("vi-VN")}
          </p>
        </div>
        <div className="rounded-xl bg-muted/60 p-3 text-sm">
          <p className="text-xs text-muted-foreground">Lập chỉ mục gần nhất</p>
          <p className="text-lg font-bold">{dateTime(k.lastIndexedAt)}</p>
        </div>
      </div>
      {reindex.data && (
        <p role="status" className="text-sm text-emerald-700">
          Đã lập chỉ mục {reindex.data.sources} nguồn: {reindex.data.chunks} đoạn, {reindex.data.embedded} có vector.
        </p>
      )}
      {k.chunks > 0 && k.embedded < k.chunks && (
        <p className="text-sm text-amber-800">
          {k.chunks - k.embedded} đoạn chưa có vector (chưa có khóa API hoặc mô hình lỗi): trợ lý vẫn tìm được theo từ khoá.
        </p>
      )}

      {editing && (
        <ArticleEditor
          article={editing === "new" ? null : editing}
          categories={categories.data ?? []}
          onDone={() => setEditing(null)}
        />
      )}

      {articles.isLoading ? (
        <LoadingState />
      ) : (
        <ul className="divide-y divide-border rounded-xl ring-1 ring-border">
          {(articles.data ?? []).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {a.title}{" "}
                  {!a.isPublished && <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-medium">Nháp</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {a.categoryName} · {a.chunks} đoạn{a.chunks ? `, ${a.embeddedChunks} có vector` : ""} · sửa {dateTime(a.updatedAt)}
                </p>
              </div>
              <Button variant="ghost" size="icon" className="size-10" aria-label={`Sửa ${a.title}`} onClick={() => setEditing(a)}>
                <Pencil className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-10 text-danger"
                aria-label={`Xoá ${a.title}`}
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Xoá bài "${a.title}"? Trợ lý sẽ không còn dùng nội dung này.`)) remove.mutate(a.id);
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <KnowledgeSearch />
    </Panel>
  );
}

function ArticleEditor({
  article,
  categories,
  onDone,
}: {
  article: KnowledgeArticle | null;
  categories: { id: string; name: string }[];
  onDone: () => void;
}) {
  const [title, setTitle] = useState(article?.title ?? "");
  const [content, setContent] = useState(article?.content ?? "");
  const [categoryId, setCategoryId] = useState(article?.categoryId ?? categories[0]?.id ?? "");
  const [isPublished, setPublished] = useState(article?.isPublished ?? true);
  const [error, setError] = useState<string | null>(null);
  const save = useAdminMutation(() =>
    article
      ? aiAdmin.updateKnowledgeArticle(article.id, { title, content, categoryId, isPublished })
      : aiAdmin.createKnowledgeArticle({ title, content, categoryId, isPublished }),
  );
  return (
    <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <p className="text-sm font-bold">{article ? "Sửa bài" : "Bài mới"}</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tiêu đề" className="h-10" maxLength={255} />
        <NativeSelect value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-full">
          {categories.map((c) => (
            <NativeSelectOption key={c.id} value={c.id}>
              {c.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      <Textarea
        rows={8}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="Nội dung. Mỗi đoạn cách nhau một dòng trống; trợ lý trích từng đoạn."
        maxLength={20000}
      />
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={isPublished} onCheckedChange={(v) => setPublished(v)} aria-label="Xuất bản" /> Xuất bản (trợ lý dùng
        được)
      </label>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" className="h-10" onClick={onDone}>
          Huỷ
        </Button>
        <Button
          className="h-10 gap-1.5"
          disabled={!title.trim() || !content.trim() || !categoryId || save.isPending}
          onClick={() =>
            save.mutate(undefined, {
              onSuccess: onDone,
              onError: (e) => setError(getApiErrorMessage(e, "Không lưu được bài.")),
            })
          }
        >
          {save.isPending && <Loader2 className="size-4 animate-spin" />} Lưu và lập chỉ mục
        </Button>
      </div>
    </div>
  );
}

function HitList({ hits }: { hits: KnowledgeHit[] }) {
  if (!hits.length) return <p className="text-sm text-muted-foreground">Không tìm thấy đoạn nào.</p>;
  return (
    <ol className="space-y-2">
      {hits.map((h, i) => (
        <li key={`${h.sourceId}-${i}`} className="rounded-lg bg-muted/60 p-3 text-sm">
          <p className="mb-1 flex flex-wrap items-center gap-2 text-xs">
            <strong>{h.title}</strong>
            <span className="rounded bg-card px-1.5 py-0.5">{h.method === "VECTOR" ? "theo nghĩa" : "theo từ khoá"}</span>
            <span className="text-muted-foreground">độ khớp {h.score.toLocaleString("vi-VN")}</span>
          </p>
          <p className="line-clamp-4 whitespace-pre-line text-muted-foreground">{h.text}</p>
        </li>
      ))}
    </ol>
  );
}

function KnowledgeSearch() {
  const [q, setQ] = useState("");
  const search = useMutation({ mutationFn: (query: string) => aiAdmin.searchKnowledge(query) });
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <p className="text-sm font-semibold">Thử tìm như trợ lý</p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) search.mutate(q.trim());
        }}
      >
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="VD: huỷ phòng có mất phí không?" className="h-10" />
        <Button type="submit" variant="outline" className="h-10 gap-1.5" disabled={search.isPending}>
          <Search className="size-4" /> Tìm
        </Button>
      </form>
      {search.data && <HitList hits={search.data} />}
    </div>
  );
}

function SandboxPanel() {
  const [prompt, setPrompt] = useState("");
  const [useKnowledge, setUseKnowledge] = useState(true);
  const [result, setResult] = useState<SandboxResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({ mutationFn: () => aiAdmin.runAiSandbox({ prompt, useKnowledge }) });
  const blocked = useMemo(() => result?.blockedTerm, [result]);
  return (
    <Panel className="gap-4 p-6">
      <SectionTitle icon={FlaskConical}>Chạy thử câu hỏi</SectionTitle>
      <p className="text-sm text-muted-foreground">
        Chạy một câu hỏi với mô hình, mức lọc và từ bị chặn đang lưu, như trợ lý trả lời khách (không có công cụ tra phòng).
        Chi phí tính cho nền tảng.
      </p>
      <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="VD: Tôi huỷ phòng sát ngày có được hoàn tiền không?" maxLength={2000} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={useKnowledge} onCheckedChange={(v) => setUseKnowledge(v)} aria-label="Dùng kho tri thức" /> Tra kho tri thức
          trước
        </label>
        <Button
          className="h-10 gap-1.5"
          disabled={!prompt.trim() || run.isPending}
          onClick={() => {
            setError(null);
            run.mutate(undefined, {
              onSuccess: setResult,
              onError: (e) => setError(getApiErrorMessage(e, "Không chạy được. Kiểm tra khóa API.")),
            });
          }}
        >
          {run.isPending && <Loader2 className="size-4 animate-spin" />} Chạy kiểm tra
        </Button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      {result && (
        <div className="space-y-3 rounded-xl bg-muted/60 p-4">
          {blocked ? (
            <p className="text-sm font-semibold text-red-700">Bị chặn vì có từ &quot;{blocked}&quot;: không gửi tới mô hình.</p>
          ) : (
            <>
              <p className="whitespace-pre-line text-sm">{result.text}</p>
              <p className="text-xs text-muted-foreground">
                {result.model} · {(result.latencyMs / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} giây ·{" "}
                {usd(result.costUsd)}
              </p>
            </>
          )}
          {result.knowledge.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Đoạn tri thức đã đưa cho mô hình</p>
              <HitList hits={result.knowledge} />
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
