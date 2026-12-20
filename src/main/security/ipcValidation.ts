import type { VoiceId } from '../../shared/voice'
import { isVoiceId } from '../../shared/voice'

export const MAX_IPC_REQUEST_ID_LENGTH = 128
export const MAX_IPC_STATUS_LENGTH = 1024
export const MAX_IPC_MODEL_ID_LENGTH = 128
export const MAX_IPC_ACTION_LENGTH = 128
export const MAX_IPC_CHAT_TEXT_LENGTH = 32_000
export const MAX_IPC_PLAYBACK_ID_LENGTH = 128
export const MAX_IPC_MESSAGE_LENGTH = 1024
export const MAX_IPC_STT_AUDIO_BYTES = 32 * 1024 * 1024
const MAX_IPC_RECT_COORDINATE = 1_000_000

export interface IpcRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ChatSendPayload {
  requestId: string
  text: string
}

export interface TranscriptionPayload {
  requestId: string
  audio: Uint8Array
}

export interface VoiceTogglePayload {
  requestId: string
  enabled: boolean
}

export interface VoiceSelectionPayload {
  requestId: string
  voiceId: VoiceId
}

export interface PlaybackEndedPayload {
  requestId: string
  playbackId: string
}

export interface PlaybackErrorPayload extends PlaybackEndedPayload {
  message: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ownField(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isBoundedNonEmptyString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= maxLength
    && value.trim().length > 0
}

export function isBoundedIpcString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength
}

export function parseIpcRequestId(value: unknown): string | null {
  return isBoundedNonEmptyString(value, MAX_IPC_REQUEST_ID_LENGTH) ? value : null
}

export function parseIpcModelId(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_IPC_MODEL_ID_LENGTH) {
    return null
  }
  const trimmed = value.trim()
  return trimmed || null
}

export function parseIpcAction(value: unknown): string | null {
  return isBoundedNonEmptyString(value, MAX_IPC_ACTION_LENGTH) ? value : null
}

export function parseIpcRect(value: unknown): IpcRect | null {
  if (!isRecord(value)) return null
  const x = ownField(value, 'x')
  const y = ownField(value, 'y')
  const width = ownField(value, 'width')
  const height = ownField(value, 'height')
  if (
    !isFiniteNumber(x)
    || !isFiniteNumber(y)
    || !isFiniteNumber(width)
    || !isFiniteNumber(height)
  ) {
    return null
  }
  if (
    Math.abs(x) > MAX_IPC_RECT_COORDINATE
    || Math.abs(y) > MAX_IPC_RECT_COORDINATE
    || width < 0
    || height < 0
    || width > MAX_IPC_RECT_COORDINATE
    || height > MAX_IPC_RECT_COORDINATE
  ) {
    return null
  }
  return { x, y, width, height }
}

export function parseChatSendPayload(value: unknown): ChatSendPayload | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  const text = ownField(value, 'text')
  if (
    !requestId
    || !isBoundedNonEmptyString(text, MAX_IPC_CHAT_TEXT_LENGTH)
  ) {
    return null
  }
  return { requestId, text }
}

export function parseRequestIdPayload(value: unknown): { requestId: string } | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  return requestId ? { requestId } : null
}

export function parseTranscriptionPayload(value: unknown): TranscriptionPayload | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  const audio = ownField(value, 'audio')
  if (
    !requestId
    || !(audio instanceof Uint8Array)
    || audio.byteLength === 0
    || audio.byteLength > MAX_IPC_STT_AUDIO_BYTES
  ) {
    return null
  }
  return { requestId, audio }
}

export function parseVoiceTogglePayload(value: unknown): VoiceTogglePayload | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  const enabled = ownField(value, 'enabled')
  if (!requestId || typeof enabled !== 'boolean') return null
  return { requestId, enabled }
}

export function parseVoiceSelectionPayload(value: unknown): VoiceSelectionPayload | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  const voiceId = ownField(value, 'voiceId')
  if (!requestId || !isVoiceId(voiceId)) return null
  return { requestId, voiceId }
}

export function parsePlaybackEndedPayload(value: unknown): PlaybackEndedPayload | null {
  if (!isRecord(value)) return null
  const requestId = parseIpcRequestId(ownField(value, 'requestId'))
  const playbackId = ownField(value, 'playbackId')
  if (
    !requestId
    || !isBoundedNonEmptyString(playbackId, MAX_IPC_PLAYBACK_ID_LENGTH)
  ) {
    return null
  }
  return { requestId, playbackId }
}

export function parsePlaybackErrorPayload(value: unknown): PlaybackErrorPayload | null {
  const playback = parsePlaybackEndedPayload(value)
  if (!playback || !isRecord(value)) return null
  const message = ownField(value, 'message')
  if (!isBoundedIpcString(message, MAX_IPC_MESSAGE_LENGTH)) return null
  return { ...playback, message }
}
