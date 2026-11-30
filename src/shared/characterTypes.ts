import type { VoiceId } from './voice'

export type CharacterId =
  | 'mutsumi'
  | 'anon'
  | 'sakiko-white'
  | 'sakiko-black'
  | 'mortis'

export type RelationshipStage = 'initial' | 'familiar' | 'close'

export interface CharacterProfile {
  id: CharacterId
  name: string
  defaultVoice: VoiceId
  systemPrompt: string
  background: string
  personality: string[]
  speechStyle: string[]
  emotionalTraits: string[]
  relationshipStyle: Record<RelationshipStage, string>
  interactionStyle: string[]
  likes: string[]
  dislikes: string[]
  behavioralRules: string[]
}
