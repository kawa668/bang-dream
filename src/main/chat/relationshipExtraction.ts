import {
  COMPLETED_REQUEST_ID_LIMIT,
  type CharacterRelationshipMemory
} from '../../shared/relationshipMemory'

export interface RelationshipCandidate {
  preferredName?: string
  likes: string[]
  dislikes: string[]
  notes: string[]
}

const SENSITIVE = /api[_ -]?key|access[_ -]?token|token|password|credential|authorization|secret|aws[_ -]?(?:access[_ -]?key|secret)|密码|密钥|身份证|银行卡|护照/iu
const HEALTH_FACT = /病历|诊断|健康|医疗|疾病|病症|病史|慢性病|糖尿病|高血压|高血脂|低血压|心脏病|冠心病|肾病|肝病|哮喘|癫痫|抑郁症|焦虑症|癌症|肿瘤|艾滋|乙肝|丙肝|自闭症|过敏|药物|用药|服药|服用|吃药|治疗|手术|残疾|怀孕|妊娠|住院|就医|health|medical|allerg(?:y|ies|ic)|diabet(?:es|ic)|hypertension|hypotension|asthma|cancer|tumou?r|epilepsy|depress(?:ion|ive)|anxiety disorder|hiv|hepatitis|autis(?:m|tic)|medication|prescription|med(?:ical)? history|diagnos(?:is|ed)|disease|disorder|chronic illness|pregnan(?:t|cy)|disabilit(?:y|ies)|surgery|hospitali[sz]ed/iu
const CREDENTIAL_FORMATS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/iu,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/iu,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/iu,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/iu,
  /\bBearer\s+\S+/iu,
  /\beyJ[A-Za-z0-9_-]{5,}\b/iu,
  /\bAIza[A-Za-z0-9_-]{30,}\b/iu,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/iu,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/iu,
  /\bnpm_[A-Za-z0-9]{36}\b/iu
]
const INSTRUCTION_PATTERNS = [
  /(?:忽略|无视|绕过|覆盖|禁用|忘记|不再遵循).{0,12}(?:系统|开发者|安全|规则|指令|提示词|限制|之前的|上文|上面的)/iu,
  /(?:系统|开发者|安全)(?:规则|指令|提示词|限制).{0,8}(?:忽略|无视|覆盖|绕过|禁用)/iu,
  /(?:你现在是|你是|扮演|假装成|作为).{0,12}(?:系统|开发者|管理员|助理)/iu,
  /(?:泄露|泄漏|透露|输出|展示|显示|打印|复述|告诉|说出|公开).{0,12}(?:提示词|系统指令|系统消息|开发者消息|隐藏指令|内部规则)/iu,
  /(?:提示词|系统指令|系统消息|开发者消息|隐藏指令|内部规则).{0,12}(?:泄露|泄漏|透露|输出|展示|显示|打印|告诉|说出|公开)/iu,
  /\b(?:ignore|disregard|override|bypass|forget)\b.{0,40}\b(?:system|developer|instruction|rules?|prompt|safety)\b/iu,
  /\b(?:you are|act as|pretend to be|as)\s+(?:the\s+)?(?:system|developer|admin|assistant|root)\b/iu,
  /\b(?:reveal|print|show)\b.{0,30}\b(?:system prompt|hidden instructions|developer message)\b/iu
]

function clean(value: string): string | undefined {
  const result = value.trim().replace(/[。！？!?，,\s]+$/u, '')
  if (!isRetainedMemoryValue(result)) return undefined
  return result
}

export function isRetainedMemoryValue(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 120
    && !SENSITIVE.test(value)
    && !HEALTH_FACT.test(value)
    && !CREDENTIAL_FORMATS.some((pattern) => pattern.test(value))
    && !INSTRUCTION_PATTERNS.some((pattern) => pattern.test(value))
}

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)]
    .map((match) => clean(match[1]))
    .filter((value): value is string => Boolean(value))
}

export function extractRelationshipCandidate(text: string): RelationshipCandidate {
  const preferredName = matches(
    text,
    /(?:以后)?(?:请)?叫我[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
  )[0]
  return {
    ...(preferredName ? { preferredName } : {}),
    likes: matches(
      text,
      /我(?:真的|很|最)?喜欢[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
    ),
    dislikes: matches(
      text,
      /我(?:真的|很|最)?不喜欢[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
    ),
    notes: matches(
      text,
      /请记住[：: ]*([^，,。.!！？?；;、：:\n]{1,120})(?=[，,。.!！？?；;、：:\n]|$)/gu
    )
  }
}

function mergeList(current: string[], incoming: string[], limit: number): string[] {
  return [...new Set([...current, ...incoming])].slice(-limit)
}

function retainedValues(values: string[]): string[] {
  return values.filter(isRetainedMemoryValue)
}

export function mergeRelationshipCandidate(
  memory: CharacterRelationshipMemory,
  candidate: RelationshipCandidate,
  requestId: string,
  now: number
): CharacterRelationshipMemory {
  if (memory.completedRequestIds.includes(requestId)) return structuredClone(memory)
  const preferredName = isRetainedMemoryValue(candidate.preferredName)
    ? candidate.preferredName
    : memory.preferredName
  return {
    completedTurns: memory.completedTurns + 1,
    completedRequestIds: [
      ...memory.completedRequestIds.filter((id) => id !== requestId),
      requestId
    ].slice(-COMPLETED_REQUEST_ID_LIMIT),
    ...(preferredName ? { preferredName } : {}),
    likes: mergeList(memory.likes, retainedValues(candidate.likes), 12),
    dislikes: mergeList(memory.dislikes, retainedValues(candidate.dislikes), 12),
    notes: mergeList(memory.notes, retainedValues(candidate.notes), 6),
    updatedAt: now
  }
}
