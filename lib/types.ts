/** 駐車場区分 */
export type Parking = "onsite" | "coin" | "front" | "none";

/** カレンダー予定の分類（仕様方針B） */
export type CalendarEventKind = "site" | "busy";

export type LatLng = { lat: number; lng: number };

export type AssignmentMode = "single" | "pair";

/** 問い合わせ経路。カレンダー見出しの【直】【紹介】【既存】に使う */
export type InquiryRoute = "direct" | "referral" | "btob";

export type Worker = {
  id: string;
  name: string;
  /** カレンダー見出し用の頭文字（例: 康、隼） */
  titleInitial?: string;
  /** Google アカウント（Calendar 連携用） */
  googleEmail: string;
  /** OAuth 連携済みか（モックでは手入力で true にできる） */
  oauthLinked: boolean;
  /** 調査メインで動いている人 */
  surveyMain: boolean;
  /** 職人ランク（設定の workerRankOptions から選択） */
  rank: string;
  calendarId: string;
  active: boolean;
  /** 論理削除。一覧と候補から外し、過去予約の氏名解決には残す */
  deleted?: boolean;
  /** 予約成立時に社内通知メールを送るか */
  notifyOnBooking?: boolean;
};

export type CalendarEvent = {
  id: string;
  workerId: string;
  kind: CalendarEventKind;
  title: string;
  start: Date;
  end: Date;
  /** kind=site のとき必須。busy（移動等）は null */
  location: string | null;
  latLng: LatLng | null;
};

export type SlotCandidate = {
  start: Date;
  end: Date;
  workerIds: string[];
  deltaTMinutes: number;
  travelInMinutes: number;
  travelOutMinutes: number;
};

export type PublicSlot = {
  start: string; // ISO
  end: string; // ISO
  /** 内部用。顧客UIには出さない */
  workerIds?: string[];
};

export type SearchSlotsRequest = {
  address: string;
  /** 発行リンクの候補職人。未指定なら全社 */
  workerIds?: string[];
  linkToken?: string;
  /** 社内画面からの必要人数上書き */
  requireTwoWorkers?: boolean;
};

export type SearchSlotsResponse = {
  recommended: PublicSlot[];
  days: { date: string; slots: PublicSlot[] }[];
  meta: {
    mode: "mock" | "live";
    searchedDays: number;
    workersConsidered: number;
    /** 職人ごとに読み込んだカレンダー予定数（切り分け用） */
    eventsCountByWorker?: Record<string, number>;
    /** TimeRex に常に並べる就業時間帯（HH:mm）。空きがなくても行を出す */
    workHours?: string[];
  };
};

export type BookingStatus = "confirmed" | "cancelled";

export type Booking = {
  id: string;
  linkToken: string | null;
  status: BookingStatus;
  address: string;
  parking: Parking;
  phone: string;
  name: string;
  email: string;
  note?: string;
  /** 問い合わせ経路。未設定時は直接問い合わせ */
  inquiryRoute?: InquiryRoute;
  start: string;
  end: string;
  /** 確定時に選出した担当（基本2人） */
  workerIds: string[];
  /** 職人ID → Google Calendar イベントID一覧（現地＋移動。キャンセル時に削除） */
  calendarEventIds?: Record<string, string[]>;
  /** リマインド送信済みキー（例: "7","1"）→ 送信日時 ISO */
  remindersSent?: Record<string, string>;
  createdAt: string;
  cancelledAt: string | null;
};

export type BookingLink = {
  id: string;
  token: string;
  /** 間検索の候補プール（複数・全員可） */
  workerIds: string[];
  /** single=誰か1名 / pair=2名同時 */
  assignmentMode: AssignmentMode;
  note: string;
  inquiryRoute?: InquiryRoute;
  customerPreset?: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  /** 表示開始日 YYYY-MM-DD。未指定なら当日から */
  displayFrom?: string;
  /** 表示終了日 YYYY-MM-DD。未指定なら探索日数まで */
  displayTo?: string;
  /** このURLの対象曜日。未指定なら共通設定の稼働曜日 */
  workdays?: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", boolean>;
  /** 旧仕様。土曜日を候補に出す */
  allowSaturday?: boolean;
  createdAt: string;
  active: boolean;
};

export type BookingRequest = {
  address: string;
  parking: Parking;
  phone: string;
  name: string;
  email?: string;
  note?: string;
  inquiryRoute?: InquiryRoute;
  start: string;
  end: string;
  workerIds?: string[];
  linkToken?: string;
};

export type BookingResponse = {
  id: string;
  status: BookingStatus;
  mode: "mock" | "live";
  linkToken?: string | null;
  /** SMTP 通知結果（切り分け用。顧客UIでは使わない） */
  mail?: {
    smtpConfigured: boolean;
    staff: { workerId: string; to: string; ok: boolean; error?: string }[];
    customer: { to: string; ok: boolean; error?: string } | null;
  };
};
