import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { SkillInfo } from '../../shared/types'

export interface SkillDefinition extends SkillInfo {
  instructions: string
}

const SKILLS: SkillDefinition[] = [
  {
    id: 'account-diagnosis',
    name: '账号诊断',
    description: '结合最近作品、互动数据和发布节奏，找出账号当前最值得改进的一件事。',
    category: '分析',
    builtin: true,
    instructions: [
      '1. 先调用 analyze_performance 获取真实指标，不要凭印象判断。',
      '2. 找到播放/互动最高与最低的作品，对比标题、主题和发布时间。',
      '3. 给出 3 条按影响排序的诊断结论，每条附上数据依据。',
      '4. 最后给一个本周可以立即执行的改进动作，不要泛泛而谈。'
    ].join('\n')
  },
  {
    id: 'content-planning',
    name: '选题策划',
    description: '从历史高表现作品和账号记忆中提炼可复用的内容方向。',
    category: '创作',
    builtin: true,
    instructions: [
      '1. 调用 list_videos（按 engagement 排序）与 list_memories，提取用户的内容领域、表达习惯和受众。',
      '2. 归纳 2-3 个被数据验证过的内容母题，说明依据。',
      '3. 输出 5 个新选题，每个包含：标题、核心观点、适合的形式（口播/剧情/图文）、开头 3 秒钩子。',
      '4. 选题必须与历史作品有连续性，但不要重复已发内容。',
      '5. 询问用户是否保存到创作中心，得到同意后调用 save_content_item 保存。'
    ].join('\n')
  },
  {
    id: 'title-optimizer',
    name: '标题优化',
    description: '为同一内容生成不同信息结构的标题，避免标题党。',
    category: '创作',
    builtin: true,
    instructions: [
      '1. 先确认内容的核心信息、目标受众和平台形式。',
      '2. 输出 8 个标题，覆盖：结果前置、反常识、具体数字、身份代入、问题式。',
      '3. 每个标题标注它利用了哪种注意力机制，并说明可能的风险。',
      '4. 推荐 2 个最稳妥的版本，不要使用夸张承诺或无法兑现的说法。'
    ].join('\n')
  },
  {
    id: 'comment-triage',
    name: '评论处理',
    description: '汇总评论、识别问题与商机，并准备可审核的回复。',
    category: '运营',
    builtin: true,
    instructions: [
      '1. 调用 list_comments 获取最新评论；没有指定作品时先取最近作品。',
      '2. 按「问题咨询 / 正反馈 / 负反馈 / 潜在合作」分类，引用原评论。',
      '3. 为需要回复的评论起草回复，语气与账号人设一致，不承诺无法兑现的事。',
      '4. 公开回复必须先调用 prepare_comment_reply 生成确认单，并明确告诉用户需要手动确认，绝不能声称已经回复。'
    ].join('\n')
  },
  {
    id: 'weekly-plan',
    name: '一周发布计划',
    description: '根据账号节奏生成可执行的 7 天内容计划。',
    category: '创作',
    builtin: true,
    instructions: [
      '1. 调用 analyze_performance 与 list_videos 了解近期节奏与高表现主题。',
      '2. 生成 7 天计划：日期、选题、形式、标题、发布时段、制作工作量。',
      '3. 保证类型有变化，避免连续同质内容；标注哪一天可以休息或复用素材。',
      '4. 用户确认后，用 save_content_item（kind=plan）保存整份计划。'
    ].join('\n')
  },
  {
    id: 'evidence-check',
    name: '结论审校',
    description: '检查结论是否把真实数据、推断和建议混在一起，避免无依据的账号判断。',
    category: '分析',
    builtin: true,
    instructions: [
      '1. 把当前结论拆成四层：真实数据、合理推断、运营建议、账号结论。',
      '2. 每一条「真实数据」必须能回到工具返回的作品或账号字段；找不到就标为推断。',
      '3. 没有样本量、时间窗口和统计口径时，禁止给出账号级结论。',
      '4. 对无法验证的说法直接删除或改写为可测试的假设。'
    ].join('\n')
  },
  {
    id: 'repurpose',
    name: '内容复用',
    description: '把一条高表现作品拆成多条新内容。',
    category: '创作',
    builtin: true,
    instructions: [
      '1. 调用 list_videos 找到互动最高的一条，再用 get_video_detail 读取完整文案。',
      '2. 提取其中的核心观点、故事片段和可独立成篇的细节。',
      '3. 产出 3 条新内容：一条延续原主题，一条换视角，一条做成短图文。',
      '4. 每条给出标题、口播稿和发布文案，避免直接复制原文。'
    ].join('\n')
  }
]

const external: SkillDefinition[] = []

/** 读取 userData/skills/*.json；格式错误或重复 ID 会被忽略。 */
export function loadExternalSkills(dir: string): number {
  let loaded = 0
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue
      try {
        const raw = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>
        const id = typeof raw.id === 'string' ? raw.id.trim() : ''
        const title = typeof raw.name === 'string' ? raw.name.trim() : ''
        const instructions = typeof raw.instructions === 'string' ? raw.instructions.trim() : ''
        if (!id || !title || !instructions) continue
        if (SKILLS.some((skill) => skill.id === id) || external.some((skill) => skill.id === id)) continue
        external.push({
          id,
          name: title,
          description: typeof raw.description === 'string' ? raw.description : '',
          category: typeof raw.category === 'string' ? raw.category : '自定义',
          builtin: false,
          instructions
        })
        loaded += 1
      } catch {
        // 跳过损坏的技能文件
      }
    }
  } catch {
    // 目录不存在时只使用内置技能
  }
  return loaded
}

export function listSkills(): SkillInfo[] {
  return [...SKILLS, ...external].map(({ instructions: _instructions, ...info }) => info)
}

export function findSkill(id: string): SkillDefinition | null {
  return SKILLS.find((skill) => skill.id === id) ?? external.find((skill) => skill.id === id) ?? null
}
