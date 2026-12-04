import { buildAvatarBizList, buildAvatarProfileGet, buildAvatarVoiceQuery } from '../../shared/commands'
import { AppError } from '../../shared/errors'
import type { AvatarState, HighCodeState, PlatformScene } from '../../shared/types'
import type { Repos } from '../db/repositories'
import type { CliGateway } from '../cli/gateway'
import type { CliService } from '../cli/service'
import { asBool, asNumber, asRecord, asText, listFrom, pickDeep } from '../cli/mappers'
import type { AuthService } from './auth'

const SCENE_BY_BIZ: Record<string, PlatformScene> = {
  biz_comment: 'comment',
  biz_format: 'format',
  biz_chat: 'im_doppe_single_chat'
}

const SCENE_LABEL: Record<PlatformScene, string> = {
  comment: '评论',
  format: 'AI 聊天',
  im_doppe_single_chat: '私聊'
}

export class AvatarService {
  constructor(
    private readonly deps: {
      repos: Repos
      gateway: CliGateway
      cli: CliService
      auth: AuthService
    }
  ) {}

  async state(): Promise<AvatarState> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const options = { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    const errors: AvatarState['errors'] = []

    const [bizResult, profileResult, voiceResult, highCodeResult] = await Promise.allSettled([
      this.deps.gateway.run(buildAvatarBizList(), options),
      this.deps.gateway.run(buildAvatarProfileGet(), options),
      this.deps.gateway.run(buildAvatarVoiceQuery(), options),
      this.deps.gateway.run(
        { args: ['high-code-avatar', 'get'], redactedArgs: ['high-code-avatar', 'get'], category: 'read', label: 'high-code-avatar get' },
        options
      )
    ])

    let bizList: AvatarState['bizList'] = null
    let externalBizIds: string[] = []
    if (bizResult.status === 'fulfilled') {
      const data = bizResult.value.envelope.data
      const ids = listFrom(data, ['BizIdList', 'biz_id_list']).map(String)
      externalBizIds = listFrom(data, ['ExternalBizIdList', 'external_biz_id_list']).map(String)
      bizList = [...ids, ...externalBizIds].map((id) => ({
        id,
        name: SCENE_BY_BIZ[id] ? SCENE_LABEL[SCENE_BY_BIZ[id]!] : id,
        scene: SCENE_BY_BIZ[id] ?? null,
        external: externalBizIds.includes(id)
      }))
    } else {
      this.recordError(errors, '场景', bizResult.reason)
    }

    let profile: string | null = null
    let hasProfile = false
    if (profileResult.status === 'fulfilled') {
      const data = profileResult.value.envelope.data
      profile = asText(pickDeep(data, ['OnlineProfile', 'online_profile'])) || null
      hasProfile = Boolean(asText(pickDeep(data, ['OnlineConfigKey', 'online_config_key'])))
    } else {
      this.recordError(errors, '人设', profileResult.reason)
    }

    let voice: AvatarState['voice'] = null
    if (voiceResult.status === 'fulfilled') {
      const data = voiceResult.value.envelope.data
      const generateStatus = asNumber(pickDeep(data, ['generate_status', 'generateStatus']))
      const hasAvatarVoice = asBool(pickDeep(data, ['has_avatar_voice', 'hasAvatarVoice']))
      voice = {
        generateStatus,
        hasAvatarVoice,
        resourcePath: asText(pickDeep(data, ['resource_path', 'resourcePath'])),
        generating: generateStatus === 1
      }
    } else {
      this.recordError(errors, '音色', voiceResult.reason)
    }

    let highCode: HighCodeState | null = null
    if (highCodeResult.status === 'fulfilled') {
      highCode = mapHighCode(highCodeResult.value.envelope.data)
    } else {
      this.recordError(errors, '自建 Agent', highCodeResult.reason)
    }

    if (errors.length === 4 && bizResult.status === 'rejected' && isAuthError(bizResult.reason)) {
      throw bizResult.reason
    }

    const state: AvatarState = {
      hasAvatar: bizList === null && profile === null ? null : (bizList?.length ?? 0) > 0 || hasProfile || Boolean(profile),
      bizList,
      externalBizIds,
      profile,
      voice,
      highCode,
      errors,
      fetchedAt: Date.now()
    }
    this.deps.repos.avatar.save(account.id, state)
    return state
  }

  async voiceConfig(): Promise<{ recordText: string; previewText: string | null }> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(
      { args: ['avatar', 'voice', 'config'], redactedArgs: ['avatar', 'voice', 'config'], category: 'read', label: 'avatar voice config' },
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    return {
      recordText: asText(pickDeep(data, ['record_text', 'recordText'])) ?? '请朗读一段自然、清晰的文字。',
      previewText: asText(pickDeep(data, ['preview_text', 'previewText']))
    }
  }

  async queryVoice(tosObjectKey?: string): Promise<{ state: AvatarState['voice']; matched: boolean }> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(
      { args: ['avatar', 'voice', 'query'], redactedArgs: ['avatar', 'voice', 'query'], category: 'read', label: 'avatar voice query' },
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    const generateStatus = asNumber(pickDeep(data, ['generate_status', 'generateStatus']))
    const hasAvatarVoice = asBool(pickDeep(data, ['has_avatar_voice', 'hasAvatarVoice']))
    const resourcePath = asText(pickDeep(data, ['resource_path', 'resourcePath']))
    const state = {
      generateStatus,
      hasAvatarVoice,
      resourcePath,
      generating: generateStatus === 1
    }
    const matched = Boolean(
      tosObjectKey && generateStatus === 2 && hasAvatarVoice && resourcePath === tosObjectKey
    )
    return { state, matched }
  }

  async previewVoice(input: string): Promise<{ audioUrl: string | null; message: string | null }> {
    await this.deps.cli.ensureReady()
    const account = this.deps.auth.ensureAccount()
    const run = await this.deps.gateway.run(
      { args: ['avatar', 'voice', 'preview', '--input', input], redactedArgs: ['avatar', 'voice', 'preview', '--input', '<text>'], category: 'read', label: 'avatar voice preview' },
      { bin: this.deps.cli.bin(), accountId: account.id, authDir: account.authDir }
    )
    const data = run.envelope.data
    return {
      audioUrl: asText(pickDeep(data, ['audio_url', 'audioUrl'])),
      message: asText(pickDeep(data, ['message', 'preview_text']))
    }
  }

  sceneLabel(scene: PlatformScene): string {
    return SCENE_LABEL[scene]
  }

  private recordError(errors: AvatarState['errors'], area: string, reason: unknown): void {
    const message =
      reason instanceof AppError ? reason.message : reason instanceof Error ? reason.message : String(reason)
    errors.push({ area, message })
  }
}

export function mapHighCode(data: unknown): HighCodeState {
  const record = asRecord(data)
  return {
    exists: Boolean(
      pickDeep(record, ['CodeArtifactURL', 'code_artifact_url']) ||
        pickDeep(record, ['Version', 'version']) ||
        pickDeep(record, ['ReleaseID', 'release_id'])
    ),
    templateUrl: asText(pickDeep(record, ['TemplateCodeURL', 'template_code_url'])),
    templateUrlExpiresAt: null,
    artifactUrl: asText(pickDeep(record, ['CodeArtifactURL', 'code_artifact_url'])),
    artifactSha256: asText(pickDeep(record, ['CodeArtifactSHA256', 'code_artifact_sha256'])),
    version: asText(pickDeep(record, ['Version', 'version'])),
    releaseId: asText(pickDeep(record, ['ReleaseID', 'release_id'])),
    deployStatus: asText(pickDeep(record, ['Status', 'status'])),
    deployMessage: asText(pickDeep(record, ['Message', 'message']))
  }
}

function isAuthError(reason: unknown): boolean {
  return reason instanceof AppError && reason.code === 'AUTH_REQUIRED'
}

export type { PlatformScene }
