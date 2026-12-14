import type { Logger } from "chat";

import type { AccessTokenProvider } from "./lib/api-client.js";

// ---------------------------------------------------------------------------
// Thread IDs
// ---------------------------------------------------------------------------

/**
 * Who a thread talks to: an identified user, a GMF group chat, or an
 * anonymous user — one who wrote through the OA's chat widget without
 * signing in, whom Zalo identifies only by an anonymous ID and a
 * conversation ID together.
 */
export type ZaloOaThreadType = "user" | "group" | "anonymous";

export interface ZaloOaThreadId {
  /** The Official Account that owns the conversation. */
  oaId: string;
  type: ZaloOaThreadType;
  /** The user ID, the group ID, or the anonymous ID. */
  id: string;
  /** Required for `anonymous`: Zalo addresses such a user only within a conversation. */
  conversationId?: string;
}

/** A user read messages the OA sent. */
export interface ZaloOaReadReceiptEvent {
  threadId: string;
  userId: string;
  /** The messages the user saw, by ID. */
  messageIds: string[];
  readAt: Date;
  raw: ZaloOaWebhookEvent;
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface ZaloOaTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds. */
  accessTokenExpiresAt: number;
  /** Epoch milliseconds. */
  refreshTokenExpiresAt: number;
}

export interface ZaloOaAdapterConfig {
  /** The Zalo app ID, from the app's page on developers.zalo.me. */
  appId: string;
  /**
   * The app's secret key.
   *
   * Used only to refresh the access token. It is a different value from
   * {@link oaSecretKey}, which signs webhooks.
   */
  appSecret: string;
  /**
   * The OA secret key shown in the app's Webhook settings.
   *
   * Zalo signs every webhook with this key, not with the app secret.
   */
  oaSecretKey: string;
  /** The Official Account this adapter acts for. */
  oaId: string;
  /** Required unless {@link tokenProvider} is given. */
  accessToken?: string;
  /**
   * Single-use: Zalo invalidates it on every refresh and issues a new one, so
   * the host must persist what {@link onTokenRefresh} hands back. Required
   * unless {@link tokenProvider} is given.
   */
  refreshToken?: string;
  /**
   * Supply access tokens yourself instead of letting the adapter refresh.
   *
   * For a host that runs several processes against one OA: the refresh token
   * is single-use, so two processes refreshing on their own would each
   * invalidate the other's. With a provider the adapter never calls Zalo's
   * token endpoint, and `accessToken`, `refreshToken`, the two expiry
   * options and `onTokenRefresh` are ignored.
   */
  tokenProvider?: AccessTokenProvider;
  /** Epoch milliseconds. Unknown is treated as expired, forcing one refresh. */
  accessTokenExpiresAt?: number;
  /** Epoch milliseconds. Defaults to never, since the refresh call will say. */
  refreshTokenExpiresAt?: number;
  /**
   * Called after every successful refresh.
   *
   * Persist the tokens here. The old refresh token stops working the moment
   * this is called, so a host that drops these loses the connection on its
   * next restart.
   *
   * **Throwing blocks the adapter.** Until this returns without throwing,
   * every API call fails with a `NetworkError` and retries the save first,
   * without asking Zalo for another rotation. Carrying on with tokens held
   * only in memory would work until the next restart and then fail for good.
   */
  onTokenRefresh?: (tokens: ZaloOaTokens) => void | Promise<void>;
  /**
   * Called when a user reads messages the OA sent.
   *
   * Chat SDK has no inbound read-receipt event, so it goes here. Zalo emits
   * it only when the user reads on Zalo Mobile, and only to the app that
   * sent the message. A receipt is a high-water mark, so apply it as
   * `max(existing, readAt)`: a redelivery may arrive after a newer one. A
   * handler that throws is logged; Zalo does not redeliver on request.
   */
  onReadReceipt?: (event: ZaloOaReadReceiptEvent) => void | Promise<void>;
  /**
   * Send an `appsecret_proof` header on every API call.
   *
   * Turn this on if the app has "app secret proof" checking enabled on
   * developers.zalo.me; Zalo then refuses calls without it with error -242.
   * Off by default, as in Zalo's own SDK.
   */
  appSecretProof?: boolean;
  /** Display name for the bot. Defaults to `"zalo-oa-bot"`. */
  userName?: string;
  logger?: Logger;
  /**
   * How old a signed webhook may be before it is dropped, in seconds.
   *
   * Defaults to 7200. Zalo redelivers a failed event with its original
   * timestamp for up to about 1 hour 51 minutes, so a tighter window throws
   * away exactly the retries meant to recover an outage.
   */
  signatureToleranceSeconds?: number;
  /**
   * Largest attachment `fetchData()` will buffer, in bytes. Defaults to
   * 50 MiB. Zalo users can send files of up to a gigabyte. Must be a positive
   * whole number; anything else falls back to the default.
   */
  maxDownloadBytes?: number;
  /**
   * Domains `fetchData()` may download from, subdomains included. Defaults
   * to Zalo's media hosts: `zalo.me`, `zaloapp.com`, `zadn.vn` and `zdn.vn`.
   *
   * An attachment URL comes from a webhook or from what the host persisted,
   * so an unrestricted download would fetch whatever it named, internal
   * addresses included. Replace the list if Zalo serves media from a host it
   * does not cover; the replacement is used as given, not added to.
   */
  allowedDownloadHosts?: string[];
  /**
   * Host of the ZBS template management API. Defaults to
   * `https://business.openapi.zalo.me`.
   */
  businessApiBaseUrl?: string;
  /** Defaults to `https://openapi.zalo.me`. */
  apiBaseUrl?: string;
  /** Defaults to `https://oauth.zaloapp.com`. */
  oauthBaseUrl?: string;
  /** How many times to retry a throttled request. Defaults to 2. */
  maxRateLimitRetries?: number;
  /** Delay before the first throttling retry, in milliseconds. Defaults to 1000. */
  rateLimitRetryDelayMs?: number;
  /** Injectable delay, for tests. */
  sleepImpl?: (ms: number) => Promise<void>;
}

// ---------------------------------------------------------------------------
// REST envelopes and error codes
// ---------------------------------------------------------------------------

/** Every Open API response. A failure arrives as HTTP 200 with a non-zero `error`. */
export interface ZaloOaApiEnvelope<TData> {
  error: number;
  message: string;
  data: TData;
  /** Set by the template listing: the count across every page. */
  metadata?: { total?: number };
}

/**
 * Error codes this adapter treats specially.
 *
 * The full table is at docs.zaloplatforms.com/docs/OA/phu-luc/ma-loi.
 */
export const ZALO_OA_ERROR = {
  OK: 0,
  RATE_LIMITED: -32,
  ATTACHMENT_EXPIRED: -100,
  SEND_FAILED: -200,
  INVALID_PARAM: -201,
  OA_DISABLED: -204,
  OA_NOT_FOUND: -205,
  APP_NOT_ACTIVATED: -209,
  PARAM_OUT_OF_RANGE: -210,
  OUT_OF_QUOTA: -211,
  API_NOT_REGISTERED: -212,
  USER_NOT_FOLLOWER: -213,
  INVALID_ACCESS_TOKEN: -216,
  USER_QUOTA_EXCEEDED: -218,
  APP_DISABLED: -219,
  ACCESS_TOKEN_EXPIRED: -220,
  OA_NOT_VERIFIED: -221,
  API_NOT_AUTHORIZED: -223,
  PACKAGE_REQUIRED: -224,
  USER_UNREACHABLE: -227,
  NO_RECENT_INTERACTION: -230,
  INTERACTION_EXPIRED: -232,
  UNSUPPORTED_MESSAGE_TYPE: -233,
  QUIET_HOURS: -234,
  UNSUPPORTED_OA_TYPE: -235,
  INVALID_APPSECRET_PROOF: -242,
  USER_RESTRICTED: -244,
  POLICY_VIOLATION: -248,
  GROUP_DISABLED: -237,
  TEMPLATE_NOT_SENDABLE_BY_UID: -249,
  CLOUD_ACCOUNT_REQUIRED: -320,
  CLOUD_ACCOUNT_UNPAID: -321,
  OA_NOT_IN_GROUP: -403,
} as const;

export type ZaloOaErrorCode = (typeof ZALO_OA_ERROR)[keyof typeof ZALO_OA_ERROR];

/**
 * The OAuth token endpoint's response.
 *
 * Success carries the three token fields. Failure carries `error` and a
 * description instead, with HTTP 200 — so success is recognized by content,
 * never by status.
 */
export interface ZaloOaTokenResponse {
  access_token?: string;
  refresh_token?: string;
  /** Seconds, as a string: `"90000"`. */
  expires_in?: string | number;
  error?: number;
  error_name?: string;
  error_reason?: string;
  error_description?: string;
}

/**
 * `data` of a send: `POST /v3.0/oa/message/cs` and `/message/template` name
 * the user, `POST /v3.0/oa/group/message` names the group.
 */
export interface ZaloOaSendMessageData {
  message_id: string;
  user_id?: string;
  group_id?: string;
  anonymous_id?: string;
  conversation_id?: string;
  /** Epoch milliseconds, as a string. */
  sent_time?: string;
  quota?: {
    quota_type: string;
    remain?: string;
    total?: string;
    expired_date?: string;
    owner_type?: string;
    owner_id?: string;
  };
}

/** One element of a `media` template: an image, GIF or sticker. */
export type ZaloOaMediaElement =
  | { media_type: "image"; attachment_id: string }
  | { media_type: "image"; url: string }
  | { media_type: "gif"; attachment_id: string; width?: number; height?: number }
  | { media_type: "sticker"; attachment_id: string };

/** The `message` of `POST /v3.0/oa/message/cs`. */
export interface ZaloOaOutboundMessage {
  /** Up to 2,000 characters. With a media template, the caption. */
  text?: string;
  quote_message_id?: string;
  attachment?:
    | {
        type: "template";
        payload: { template_type: "media"; elements: [ZaloOaMediaElement] };
      }
    | { type: "file"; payload: { token: string } };
}

/** `data` of `GET /v2.0/oa/getoa`. */
export interface ZaloOaInfo {
  oa_id?: string | number;
  /** The example response spells it this way; the field table says `oa_id`. */
  oaid?: string | number;
  name: string;
  description?: string;
  oa_alias?: string;
  is_verified?: boolean;
  avatar?: string;
  cover?: string;
  num_follower?: number;
  package_name?: string;
}

/** `data` of `GET /v3.0/oa/user/detail`. */
export interface ZaloOaUserDetail {
  user_id: string;
  user_id_by_app?: string;
  display_name?: string;
  user_alias?: string;
  user_is_follower?: boolean;
  avatar?: string;
  avatars?: Record<string, string>;
  /** `dd/MM/yyyy`. */
  user_last_interaction_date?: string;
}

/** One entry of `GET /v2.0/oa/conversation`. */
export interface ZaloOaHistoryMessage {
  message_id: string;
  /** 0: OA to user. 1: user to OA. */
  src: 0 | 1;
  /** Epoch milliseconds. */
  time: number;
  type: "text" | "voice" | "photo" | "GIF" | "link" | "links" | "sticker" | "location" | string;
  message?: string;
  links?: string[];
  thumb?: string;
  url?: string;
  description?: string;
  from_id: string | number;
  /** Absent on entries of a group conversation. */
  to_id?: string | number;
  from_display_name?: string;
  from_avatar?: string;
  to_display_name?: string;
  to_avatar?: string;
  location?: string;
  /** Set on entries of a group conversation. */
  group_id?: string;
}

/** Values for a ZBS template's parameters, as registered with Zalo. */
export type ZaloOaTemplateData = Record<string, string | number>;

/** `data` of `POST business.openapi.zalo.me/message/template`. */
export interface ZaloOaPhoneTemplateData {
  msg_id: string;
  /** Epoch milliseconds, as a string. */
  sent_time?: string;
  /** `"1"` normal, `"3"` over-quota (whitelisted OAs only). */
  sending_mode?: string;
  quota?: { dailyQuota?: string; remainingQuota?: string };
}

/** What `sendTemplateByPhone` returns. A phone send belongs to no thread. */
export interface ZaloOaPhoneTemplateResult {
  messageId: string;
  /** The reconciliation ID sent with the request, generated when none was given. */
  trackingId: string;
  sentAt?: Date;
  /** Daily quota left for sends by phone, when Zalo reports it. */
  remainingDailyQuota?: number;
  raw: ZaloOaPhoneTemplateData;
}

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

/** A GMF package the OA can run a group on. */
export interface ZaloOaGroupAsset {
  product_type: "gmf10" | "gmf50" | "gmf100" | string;
  quota_type: "sub_quota" | "purchase_quota" | "reward_quota" | string;
  asset_id: string;
  /** `dd/MM/yyyy`. */
  valid_through?: string;
  auto_renew?: boolean | string;
  status: "available" | "used" | string;
  /** The group using this package, when `status` is `used`. */
  used_id?: string;
}

export interface ZaloOaGroupSummary {
  group_id: string;
  name: string;
  avatar?: string;
  group_link?: string;
  group_description?: string;
  total_member?: number;
  /** `enabled` means the OA can manage and message the group. */
  status: "enabled" | "disabled" | string;
}

export interface ZaloOaGroupInfo extends ZaloOaGroupSummary {
  max_member?: string | number;
  /** `dd/MM/yyyy`: when an unrenewed group is dissolved. */
  auto_delete_date?: string;
}

export interface ZaloOaGroupSettings {
  lock_send_msg?: boolean;
  join_appr?: boolean;
  enable_msg_history?: boolean;
  enable_link_join?: boolean;
}

/** `data` of the group info, update and renew endpoints. */
export interface ZaloOaGroupDetail {
  group_info: ZaloOaGroupInfo;
  asset_info?: {
    asset_type?: string;
    asset_id?: string;
    valid_through?: string;
    auto_renew?: boolean | string;
  };
  group_setting?: ZaloOaGroupSettings;
}

/** A group member. The OA itself is listed with `oa_id` instead of `user_id`. */
export interface ZaloOaGroupMember {
  user_id?: string;
  oa_id?: string;
  name?: string;
  avatar?: string;
}

/** A page of a group listing. */
export interface ZaloOaGroupPage<TItem> {
  items: TItem[];
  /** The count across every page. */
  total: number;
}

export type ZaloOaTemplateStatus = "ENABLE" | "PENDING_REVIEW" | "REJECT" | "DISABLE";

/** One entry of `GET business.openapi.zalo.me/template/all`. */
export interface ZaloOaTemplateSummary {
  templateId: string | number;
  templateName: string;
  createdTime?: number;
  status: ZaloOaTemplateStatus | string;
  /** `HIGH`, `MEDIUM`, `LOW` or `UNDEFINED`. A `LOW` template may be locked. */
  templateQuality?: string;
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

/** Messages from an anonymous user of the OA's chat widget. */
export type ZaloOaAnonymousMessageEventName =
  | "anonymous_send_text"
  | "anonymous_send_image"
  | "anonymous_send_file"
  | "anonymous_send_sticker";

/** One-to-one message events from the user. */
export type ZaloOaUserMessageEventName =
  | "user_send_text"
  | "user_send_image"
  | "user_send_gif"
  | "user_send_link"
  | "user_send_audio"
  | "user_send_video"
  | "user_send_sticker"
  | "user_send_location"
  | "user_send_business_card"
  | "user_send_file";

export interface ZaloOaWebhookAttachmentPayload {
  url?: string;
  thumbnail?: string;
  description?: string;
  /** Sticker ID. */
  id?: string;
  /** File size in bytes, as a string. */
  size?: string;
  name?: string;
  checksum?: string;
  /** File extension, e.g. `"docx"`. */
  type?: string;
  coordinates?: { latitude: string; longitude: string };
}

export interface ZaloOaWebhookAttachment {
  type: "image" | "gif" | "link" | "audio" | "video" | "sticker" | "location" | "file" | string;
  payload?: ZaloOaWebhookAttachmentPayload;
}

export interface ZaloOaWebhookMessage {
  msg_id?: string;
  /** Group events' field table names it this; their example uses `msg_id`. */
  message_id?: string;
  text?: string;
  /** Set on `user_reacted_message`: the icon code, or `/-remove` for a withdrawal. */
  react_icon?: string;
  /** Present when the user replied to a specific message. */
  quote_msg_id?: string;
  attachments?: ZaloOaWebhookAttachment[];
  /** Set on anonymous events: the conversation the anonymous ID is valid in. */
  conversation_id?: string;
  /** Set on `user_seen_message`: the messages the user read. */
  msg_ids?: string[];
}

/**
 * A webhook delivery.
 *
 * For a user message, `sender.id` is the user and `recipient.id` the OA. For
 * an `oa_send_*` echo the two are swapped.
 */
export interface ZaloOaWebhookEvent {
  app_id: string;
  event_name: string;
  sender: { id: string; admin_id?: string };
  recipient: { id: string };
  message?: ZaloOaWebhookMessage;
  /** Epoch milliseconds, as a string. Also part of the signature. */
  timestamp: string;
  user_id_by_app?: string;
  /** Set on group events, whose recipient is the group rather than the OA. */
  oa_id?: string;
}

/** What `parseMessage` accepts: a live delivery or a history entry. */
export type ZaloOaRawMessage = ZaloOaWebhookEvent | ZaloOaHistoryMessage | ZaloOaSendMessageData;
