import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { CHARACTER_PERSONAS } from '../src/shared/characterPersonas'
import type { CharacterProfile } from '../src/shared/characterTypes'

const MIN_PRIVATE_TEXT_LENGTH = 8

export interface PersonaTextMarker {
  profileId: string
  field: string
  text: string
}

export interface RendererBundleLeak {
  file: string
  profileId: string
  field: string
  length: number
}

export interface RendererBundlePrivacyReport {
  fileCount: number
  markerCount: number
  leaks: RendererBundleLeak[]
}

export function collectPrivatePersonaTexts(
  profiles: Record<string, CharacterProfile> = CHARACTER_PERSONAS
): PersonaTextMarker[] {
  const markers: PersonaTextMarker[] = []
  const add = (profileId: string, field: string, value: string): void => {
    const text = value.trim()
    if (text.length >= MIN_PRIVATE_TEXT_LENGTH) {
      markers.push({ profileId, field, text })
    }
  }
  const addList = (
    profileId: string,
    field: string,
    values: readonly string[]
  ): void => {
    values.forEach((value, index) => add(profileId, `${field}[${index}]`, value))
  }

  for (const [profileId, profile] of Object.entries(profiles)) {
    add(profileId, 'background', profile.background)
    addList(profileId, 'personality', profile.personality)
    addList(profileId, 'speechStyle', profile.speechStyle)
    addList(profileId, 'emotionalTraits', profile.emotionalTraits)
    add(profileId, 'relationshipStyle.initial', profile.relationshipStyle.initial)
    add(profileId, 'relationshipStyle.familiar', profile.relationshipStyle.familiar)
    add(profileId, 'relationshipStyle.close', profile.relationshipStyle.close)
    addList(profileId, 'interactionStyle', profile.interactionStyle)
    addList(profileId, 'likes', profile.likes)
    addList(profileId, 'dislikes', profile.dislikes)
    addList(profileId, 'behavioralRules', profile.behavioralRules)
  }
  return markers
}

export function findPersonaTextMarkers(
  source: string,
  markers: readonly PersonaTextMarker[]
): PersonaTextMarker[] {
  return markers.filter((marker) => source.includes(marker.text))
}

async function collectAssetFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...await collectAssetFiles(path))
    } else if (entry.isFile() && /\.(?:js|css)$/.test(entry.name)) {
      files.push(path)
    }
  }
  return files
}

export async function checkRendererBundlePrivacy(
  rendererRoot: string,
  markers: readonly PersonaTextMarker[] = collectPrivatePersonaTexts()
): Promise<RendererBundlePrivacyReport> {
  const files = [
    join(rendererRoot, 'index.html'),
    ...await collectAssetFiles(join(rendererRoot, 'assets'))
  ]
  const leaks: RendererBundleLeak[] = []
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    for (const marker of findPersonaTextMarkers(source, markers)) {
      leaks.push({
        file,
        profileId: marker.profileId,
        field: marker.field,
        length: marker.text.length
      })
    }
  }
  return {
    fileCount: files.length,
    markerCount: markers.length,
    leaks
  }
}
