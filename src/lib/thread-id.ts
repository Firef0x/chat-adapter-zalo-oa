import { ValidationError } from "@chat-adapter/shared";

import type { ZaloOaThreadId, ZaloOaThreadType } from "../types.js";

export const ADAPTER_NAME = "zalo-oa";

/**
 * What an ID segment may contain.
 *
 * Zalo's IDs are decimal (OA and user IDs) or hex (message and group IDs), so
 * they never need escaping. Rejecting anything else, rather than encoding it,
 * keeps thread IDs readable in logs — and a `:` inside a segment would make
 * the ID decode to the wrong conversation.
 */
const SEGMENT = /^[A-Za-z0-9_-]+$/;

const THREAD_TYPES: ReadonlySet<string> = new Set<ZaloOaThreadType>(["user", "group", "anonymous"]);

function assertSegment(value: string, field: string): void {
  if (!value) {
    throw new ValidationError(ADAPTER_NAME, `${field} is required`);
  }
  if (!SEGMENT.test(value)) {
    throw new ValidationError(ADAPTER_NAME, `${field} contains unexpected characters: ${value}`);
  }
}

/**
 * Encode an OA conversation as a Chat SDK thread ID.
 *
 * `zalo-oa:<oaId>:user:<userId>`, `zalo-oa:<oaId>:group:<groupId>`, or
 * `zalo-oa:<oaId>:anonymous:<anonymousId>:<conversationId>` — the last
 * carries both IDs because Zalo addresses an anonymous user only with the
 * pair, and a thread ID has to be enough to send a reply.
 */
export function encodeThreadId(data: ZaloOaThreadId): string {
  assertSegment(data.oaId, "oaId");
  if (!THREAD_TYPES.has(data.type)) {
    throw new ValidationError(ADAPTER_NAME, `Unknown Zalo OA thread type: ${data.type}`);
  }
  assertSegment(data.id, "id");
  if (data.type === "anonymous") {
    assertSegment(data.conversationId ?? "", "conversationId");
    return `${ADAPTER_NAME}:${data.oaId}:anonymous:${data.id}:${data.conversationId}`;
  }
  return `${ADAPTER_NAME}:${data.oaId}:${data.type}:${data.id}`;
}

/** Decode a thread ID produced by {@link encodeThreadId}. */
export function decodeThreadId(threadId: string): ZaloOaThreadId {
  const parts = threadId.split(":");
  const [prefix, oaId, type, id, conversationId] = parts;
  const expectedParts = type === "anonymous" ? 5 : 4;

  if (
    parts.length !== expectedParts ||
    prefix !== ADAPTER_NAME ||
    !oaId ||
    !id ||
    !type ||
    !THREAD_TYPES.has(type) ||
    !SEGMENT.test(oaId) ||
    !SEGMENT.test(id) ||
    (type === "anonymous" && (!conversationId || !SEGMENT.test(conversationId)))
  ) {
    throw new ValidationError(ADAPTER_NAME, `Invalid Zalo OA thread ID: ${threadId}`);
  }

  return type === "anonymous"
    ? { oaId, type, id, conversationId: conversationId as string }
    : { oaId, type: type as ZaloOaThreadType, id };
}

/**
 * Derive the channel ID from a thread ID.
 *
 * A Zalo conversation has no threads inside it, so each one-to-one chat,
 * group or anonymous conversation is its own Chat SDK channel, named by its
 * thread ID. Naming the OA instead would put every conversation it holds in
 * one channel, and anything the SDK keeps per channel — subscriptions,
 * state, posts — would be shared between unrelated users. The official
 * WhatsApp and Telegram adapters draw the line in the same place.
 *
 * The thread ID is decoded and re-encoded, so a malformed one is refused
 * rather than passed through as a channel.
 */
export function channelIdFromThreadId(threadId: string): string {
  return encodeThreadId(decodeThreadId(threadId));
}

/**
 * Encode an Official Account as an account-level ID: `zalo-oa:<oaId>`.
 *
 * Not what {@link channelIdFromThreadId} returns. It names the OA itself, for
 * `fetchChannelInfo`, which reports the OA's profile.
 */
export function encodeChannelId(oaId: string): string {
  assertSegment(oaId, "oaId");
  return `${ADAPTER_NAME}:${oaId}`;
}

/**
 * The Official Account a channel ID belongs to.
 *
 * Accepts both forms: a conversation's channel ID, which is its thread ID,
 * and the account-level `zalo-oa:<oaId>`.
 */
export function decodeChannelId(channelId: string): string {
  const parts = channelId.split(":");
  const oaId = parts[1];
  if (parts.length > 2 && parts[0] === ADAPTER_NAME) {
    try {
      return decodeThreadId(channelId).oaId;
    } catch {
      throw new ValidationError(ADAPTER_NAME, `Invalid Zalo OA channel ID: ${channelId}`);
    }
  }
  if (parts.length !== 2 || parts[0] !== ADAPTER_NAME || !oaId || !SEGMENT.test(oaId)) {
    throw new ValidationError(ADAPTER_NAME, `Invalid Zalo OA channel ID: ${channelId}`);
  }
  return oaId;
}
