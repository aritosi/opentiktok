import * as React from 'react'
import { useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'

import { api, call, qk } from '@/lib/wb'
import { useBootstrap, useDashboard } from '@/app/hooks'
import { useUi } from '@/app/store'
import type { CommentItem, CommentPage, ReplyDraft } from '@shared/types'
import type { CommentPrepareResult } from '@shared/contracts'
import {
  Alert,
  AvatarBubble,
  Badge,
  Button,
  Card,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast
} from '@/components/ui'
import { Icons } from '@/components/icons'
import { ApprovalDialog } from '@/components/approval-dialog'
import { JobProgress } from '@/components/job-progress'
import { formatDate } from '@/lib/utils'

interface Target {
  comment: CommentItem
  rootCommentId?: string
  replyToReplyId?: string
}

export function CommentsPage() {
  const bootstrap = useBootstrap()
  const dashboard = useDashboard()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const setLoginOpen = useUi((state) => state.setLoginDialogOpen)
  const { toast } = useToast()

  const loggedIn = Boolean(dashboard.data?.auth?.loggedIn)
  const accountId = bootstrap.data?.activeAccountId ?? null
  const [videoId, setVideoId] = React.useState(searchParams.get('videoId') ?? '')
  const [manualId, setManualId] = React.useState('')
  const [target, setTarget] = React.useState<Target | null>(null)
  const [replyText, setReplyText] = React.useState('')
  const [draftId, setDraftId] = React.useState<string | undefined>(undefined)
  const [prepared, setPrepared] = React.useState<CommentPrepareResult | null>(null)
  const [approvalOpen, setApprovalOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [jobId, setJobId] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [deleteDraft, setDeleteDraft] = React.useState<string | null>(null)

  const videos = useQuery({
    queryKey: [...qk.videos(accountId), 'comment-picker'],
    queryFn: () => call(api.contents.list({ count: 20 })),
    enabled: loggedIn
  })

  React.useEffect(() => {
    if (!videoId && videos.data?.items[0]) {
      setVideoId(videos.data.items[0].videoId)
    }
  }, [videoId, videos.data])

  React.useEffect(() => {
    if (videoId) setSearchParams({ videoId }, { replace: true })
  }, [videoId, setSearchParams])

  const comments = useInfiniteQuery({
    queryKey: qk.comments(videoId),
    queryFn: ({ pageParam }) =>
      call(api.comments.list({ videoId, ...(pageParam ? { pageToken: pageParam as string } : {}) })),
    initialPageParam: null as string | null,
    getNextPageParam: (last: CommentPage) => (last.hasMore ? last.nextPageToken : undefined),
    enabled: Boolean(videoId) && loggedIn
  })

  const drafts = useQuery({
    queryKey: qk.drafts,
    queryFn: () => call(api.comments.drafts()),
    enabled: loggedIn
  })

  const selectedVideo = videos.data?.items.find((video) => video.videoId === videoId)

  React.useEffect(() => {
    if (!target || !replyText.trim()) return
    const timer = setTimeout(() => {
      void call(
        api.comments.saveDraft({
          ...(draftId ? { id: draftId } : {}),
          videoId,
          commentId: target.comment.commentId,
          ...(target.rootCommentId ? { rootCommentId: target.rootCommentId } : {}),
          ...(target.replyToReplyId ? { replyToReplyId: target.replyToReplyId } : {}),
          text: replyText,
          targetText: target.comment.text,
          targetAuthor: target.comment.user.nickname ?? ''
        })
      )
        .then((draft) => {
          setDraftId(draft.id)
          void queryClient.invalidateQueries({ queryKey: qk.drafts })
        })
        .catch(() => undefined)
    }, 1200)
    return () => clearTimeout(timer)
  }, [replyText, target, draftId, videoId, queryClient])

  const startReply = (comment: CommentItem, root?: CommentItem): void => {
    setTarget({
      comment,
      ...(root ? { rootCommentId: root.commentId } : {}),
      ...(root ? { replyToReplyId: comment.commentId } : {})
    })
    setReplyText('')
    setDraftId(undefined)
    setPrepared(null)
    setJobId(null)
    setError(null)
  }

  const prepare = async (): Promise<void> => {
    if (!target) return
    if (!replyText.trim()) {
      setError('回复不能为空')
      return
    }
    if (replyText.length > 2000) {
      setError('回复超过 2000 字')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await call(
        api.comments.prepareReply({
          videoId,
          commentId: target.comment.commentId,
          ...(target.rootCommentId ? { rootCommentId: target.rootCommentId } : {}),
          ...(target.replyToReplyId ? { replyToReplyId: target.replyToReplyId } : {}),
          text: replyText,
          targetText: target.comment.text,
          targetAuthor: target.comment.user.nickname ?? '未知用户',
          videoTitle: selectedVideo?.title ?? ''
        })
      )
      setPrepared(result)
      setApprovalOpen(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const approve = async (): Promise<void> => {
    if (!prepared || !target) return
    setBusy(true)
    try {
      const result = await call(
        api.comments.approveReply({
          jobId: prepared.jobId,
          approvalId: prepared.approval.id,
          echo: {
            videoId,
            commentId: target.comment.commentId,
            rootCommentId: target.rootCommentId ?? null,
            replyToReplyId: target.replyToReplyId ?? null,
            text: replyText
          }
        })
      )
      setApprovalOpen(false)
      setJobId(result.jobId)
      setTarget(null)
      setDraftId(undefined)
      setReplyText('')
      if (draftId) {
        void call(api.comments.deleteDraft({ id: draftId })).catch(() => undefined)
      }
      void queryClient.invalidateQueries({ queryKey: qk.drafts })
      toast({ title: '回复任务已开始', tone: 'success' })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setApprovalOpen(false)
    } finally {
      setBusy(false)
    }
  }

  const loadDraft = (draft: ReplyDraft): void => {
    setVideoId(draft.videoId)
    setTarget({
      comment: {
        commentId: draft.commentId,
        parentId: null,
        videoId: draft.videoId,
        text: draft.targetText,
        createTime: null,
        user: { nickname: draft.targetAuthor, avatarUrl: null, userId: null },
        replyCount: 0,
        hasReplies: false
      },
      ...(draft.rootCommentId ? { rootCommentId: draft.rootCommentId } : {}),
      ...(draft.replyToReplyId ? { replyToReplyId: draft.replyToReplyId } : {})
    })
    setReplyText(draft.text)
    setDraftId(draft.id)
    setJobId(null)
    setPrepared(null)
  }

  const removeDraft = async (): Promise<void> => {
    if (!deleteDraft) return
    try {
      await call(api.comments.deleteDraft({ id: deleteDraft }))
      setDeleteDraft(null)
      void queryClient.invalidateQueries({ queryKey: qk.drafts })
      toast({ title: '草稿已删除', tone: 'success' })
    } catch (error) {
      toast({ title: '删除失败', description: error instanceof Error ? error.message : String(error), tone: 'error' })
    }
  }

  if (!loggedIn) {
    return (
      <div>
        <PageHeader title='评论运营' description='两级评论树、逐条确认、结果未知时只读对账。' />
        <Card>
          <EmptyState
            icon={Icons.lock}
            title='需要登录后查看评论'
            action={
              <Button variant='primary' onClick={() => setLoginOpen(true)}>
                扫码登录
              </Button>
            }
          />
        </Card>
      </div>
    )
  }

  return (
    <div className='space-y-5'>
      <PageHeader
        title='评论运营'
        description='无法仅凭昵称猜 comment-id；二级回复同时绑定一级评论与目标回复。提交前必须展示目标原文。'
      />

      <Card>
        <CardHeader
          title='选择作品'
          description='从最近作品选择，或粘贴作品 ID。评论与作品 ID 不是同一个概念。'
          action={
            <Badge tone='outline'>评论正文上限 2000 字</Badge>
          }
        />
        <div className='grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto]'>
          <Field label='最近作品'>
            <Select value={videoId} onChange={(event) => setVideoId(event.target.value)}>
              <option value=''>选择作品</option>
              {videos.data?.items.map((video) => (
                <option key={video.videoId} value={video.videoId}>
                  {video.title || video.videoId}
                </option>
              ))}
            </Select>
          </Field>
          <Field label='作品 ID'>
            <div className='flex gap-2'>
              <Input
                value={manualId}
                onChange={(event) => setManualId(event.target.value.replace(/\D/g, ''))}
                placeholder='粘贴数字作品 ID'
              />
              <Button
                variant='secondary'
                disabled={!manualId}
                onClick={() => {
                  setVideoId(manualId)
                  setTarget(null)
                }}
              >
                加载
              </Button>
            </div>
          </Field>
          <div className='flex items-end pb-1'>
            {selectedVideo ? (
              <div className='text-right text-[11px] text-faint'>
                <p className='max-w-[220px] truncate'>{selectedVideo.title}</p>
                <p className='font-mono'>…{selectedVideo.videoId.slice(-8)}</p>
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      {jobId ? (
        <Card>
          <CardHeader title='回复任务' description='结果未知时请只读对账，不要重复提交。' />
          <div className='p-5'>
            <JobProgress jobId={jobId} />
          </div>
        </Card>
      ) : null}

      <div className='grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px]'>
        <Card>
          <CardHeader
            title='评论列表'
            description={comments.data?.pages[0]?.hasMore ? '每页 20 条，可继续加载' : '按服务端返回顺序展示'}
            action={
              <Button size='sm' variant='ghost' onClick={() => void comments.refetch()} isLoading={comments.isFetching}>
                <Icons.refresh className='size-3.5' /> 刷新
              </Button>
            }
          />
          {!videoId ? (
            <EmptyState title='先选择作品' description='评论读取需要明确的视频 ID。' />
          ) : comments.isLoading ? (
            <div className='space-y-3 p-5'>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className='flex gap-3'>
                  <Skeleton className='size-8 rounded-full' />
                  <div className='flex-1 space-y-2'>
                    <Skeleton className='h-3 w-1/3' />
                    <Skeleton className='h-3 w-2/3' />
                  </div>
                </div>
              ))}
            </div>
          ) : comments.isError ? (
            <div className='p-5'>
              <Alert tone='danger' title='评论读取失败'>
                {comments.error instanceof Error ? comments.error.message : String(comments.error)}
                <Button size='sm' variant='secondary' className='mt-2' onClick={() => void comments.refetch()}>
                  重试
                </Button>
              </Alert>
            </div>
          ) : comments.data?.pages[0]?.items.length === 0 ? (
            <EmptyState title='还没有评论' description='空列表是有效结果，不代表未登录。' />
          ) : (
            <div className='divide-y divide-line'>
              {comments.data?.pages.flatMap((page) => page.items).map((comment) => (
                <CommentRow
                  key={comment.commentId}
                  comment={comment}
                  videoId={videoId}
                  activeTargetId={target?.comment.commentId ?? null}
                  onReply={(item, root) => startReply(item, root)}
                  composer={
                    target && target.comment.commentId === comment.commentId ? (
                      <Composer
                        target={target}
                        value={replyText}
                        onChange={setReplyText}
                        error={error}
                        busy={busy}
                        draftSaved={Boolean(draftId)}
                        onCancel={() => {
                          setTarget(null)
                          setError(null)
                          setReplyText('')
                          setDraftId(undefined)
                        }}
                        onSubmit={() => void prepare()}
                      />
                    ) : null
                  }
                />
              ))}
            </div>
          )}
          {comments.hasNextPage ? (
            <div className='border-t border-line p-3 text-center'>
              <Button variant='ghost' onClick={() => void comments.fetchNextPage()} isLoading={comments.isFetchingNextPage}>
                加载更多评论
              </Button>
            </div>
          ) : null}
        </Card>

        <div className='space-y-4'>
          <Card>
            <CardHeader title='草稿' description='按作品聚合，自动保存。' />
            {drafts.data && drafts.data.length > 0 ? (
              <div className='divide-y divide-line'>
                {drafts.data.map((draft) => (
                  <div key={draft.id} className='px-4 py-3'>
                    <p className='line-clamp-2 text-[12px] leading-5 text-text'>{draft.text}</p>
                    <p className='mt-1 text-[10.5px] text-faint'>
                      回复 {draft.targetAuthor || '评论'} · {formatDate(draft.updatedAt)}
                    </p>
                    <div className='mt-2 flex items-center gap-1'>
                      <Button size='sm' variant='ghost' onClick={() => loadDraft(draft)}>
                        继续编辑
                      </Button>
                      <Button size='sm' variant='ghost' onClick={() => setDeleteDraft(draft.id)}>
                        删除
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon={Icons.file} title='暂无草稿' description='开始回复后会自动保存。' className='py-8' />
            )}
          </Card>

          <Card>
            <CardHeader title='回复规则' />
            <div className='space-y-2 p-4 text-[11.5px] leading-5 text-muted'>
              <p>· 一级评论使用 comment reply，ReplyId 等于该评论 ID。</p>
              <p>· 回复的回复会同时携带 ReplyId 与 ReplyToReplyId。</p>
              <p>· 提交成功不等于审核通过；结果未知时保持待确认。</p>
              <p>· v1 不提供「一键回复全部」。</p>
            </div>
          </Card>
        </div>
      </div>

      {target && !comments.data?.pages.some((page) => page.items.some((item) => item.commentId === target.comment.commentId)) ? (
        <Card>
          <CardHeader title='正在回复' description='来自草稿或历史评论的目标。' />
          <div className='p-5'>
            <Composer
              target={target}
              value={replyText}
              onChange={setReplyText}
              error={error}
              busy={busy}
              draftSaved={Boolean(draftId)}
              onCancel={() => {
                setTarget(null)
                setError(null)
                setReplyText('')
                setDraftId(undefined)
              }}
              onSubmit={() => void prepare()}
            />
          </div>
        </Card>
      ) : null}

      <ApprovalDialog
        open={approvalOpen}
        onOpenChange={setApprovalOpen}
        approval={prepared?.approval ?? null}
        busy={busy}
        confirmLabel='确认提交回复'
        onConfirm={() => void approve()}
      />

      <ConfirmDialog
        open={Boolean(deleteDraft)}
        onOpenChange={(next) => {
          if (!next) setDeleteDraft(null)
        }}
        title='删除草稿'
        description='草稿删除后不可恢复。'
        tone='danger'
        confirmLabel='删除'
        onConfirm={() => void removeDraft()}
      />
    </div>
  )
}

function CommentRow({
  comment,
  videoId,
  onReply,
  composer,
  activeTargetId
}: {
  comment: CommentItem
  videoId: string
  onReply: (comment: CommentItem, root?: CommentItem) => void
  composer?: React.ReactNode
  activeTargetId: string | null
}) {
  const [expanded, setExpanded] = React.useState(false)
  return (
    <div className='px-5 py-4'>
      <div className='flex gap-3'>
        <AvatarBubble name={comment.user.nickname} size={30} />
        <div className='min-w-0 flex-1'>
          <div className='flex items-center gap-2'>
            <p className='truncate text-[12px] font-medium text-text'>{comment.user.nickname ?? '未知用户'}</p>
            <span className='text-[10.5px] text-faint'>{formatDate(comment.createTime)}</span>
            {activeTargetId === comment.commentId ? <Badge tone='accent'>回复目标</Badge> : null}
          </div>
          <p className='mt-1 whitespace-pre-wrap text-[12.5px] leading-6 text-text'>{comment.text}</p>
          <div className='mt-1.5 flex items-center gap-2 text-[11px]'>
            <Button size='sm' variant='ghost' onClick={() => onReply(comment)}>
              <Icons.message className='size-3' /> 回复
            </Button>
            {comment.replyCount > 0 ? (
              <Button size='sm' variant='ghost' onClick={() => setExpanded((value) => !value)}>
                <Icons.chevronDown className={`size-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                {expanded ? '收起' : `查看 ${comment.replyCount} 条回复`}
              </Button>
            ) : null}
            <span className='font-mono text-[10px] text-faint'>…{comment.commentId.slice(-6)}</span>
          </div>
          {composer}
          {expanded ? <ReplyList videoId={videoId} root={comment} onReply={onReply} /> : null}
        </div>
      </div>
    </div>
  )
}

function ReplyList({
  videoId,
  root,
  onReply
}: {
  videoId: string
  root: CommentItem
  onReply: (comment: CommentItem, root?: CommentItem) => void
}) {
  const replies = useInfiniteQuery({
    queryKey: qk.replies(videoId, root.commentId),
    queryFn: ({ pageParam }) =>
      call(api.comments.replies({ videoId, commentId: root.commentId, ...(pageParam ? { pageToken: pageParam as string } : {}) })),
    initialPageParam: null as string | null,
    getNextPageParam: (last: CommentPage) => (last.hasMore ? last.nextPageToken : undefined)
  })

  if (replies.isLoading) {
    return <Skeleton className='mt-3 h-10 w-full' />
  }
  if (replies.isError) {
    return <p className='mt-2 text-[11px] text-danger'>回复读取失败：{replies.error instanceof Error ? replies.error.message : ''}</p>
  }
  return (
    <div className='mt-3 space-y-2 border-l border-line pl-3'>
      {replies.data?.pages
        .flatMap((page) => page.items)
        .map((reply) => (
          <div key={reply.commentId} className='flex gap-2'>
            <AvatarBubble name={reply.user.nickname} size={22} />
            <div className='min-w-0 flex-1'>
              <p className='text-[11px] font-medium text-muted'>{reply.user.nickname ?? '未知用户'}</p>
              <p className='whitespace-pre-wrap text-[12px] leading-5 text-text'>{reply.text}</p>
              <button
                type='button'
                onClick={() => onReply(reply, root)}
                className='mt-0.5 text-[10.5px] text-accent-text hover:underline'
              >
                回复 {reply.user.nickname ?? ''}
              </button>
            </div>
          </div>
        ))}
      {replies.hasNextPage ? (
        <Button size='sm' variant='ghost' onClick={() => void replies.fetchNextPage()} isLoading={replies.isFetchingNextPage}>
          加载更多回复
        </Button>
      ) : null}
    </div>
  )
}

function Composer({
  target,
  value,
  onChange,
  onCancel,
  onSubmit,
  error,
  busy,
  draftSaved
}: {
  target: Target
  value: string
  onChange: (value: string) => void
  onCancel: () => void
  onSubmit: () => void
  error: string | null
  busy: boolean
  draftSaved: boolean
}) {
  return (
    <div className='mt-3 rounded-[10px] border border-accent/30 bg-accent-soft/40 p-3'>
      <div className='mb-2 rounded-[6px] bg-surface px-2.5 py-2 text-[11.5px] leading-5 text-muted'>
        <span className='text-faint'>回复对象：</span>
        {target.comment.user.nickname ?? '未知用户'}
        {target.replyToReplyId ? <Badge tone='outline' className='ml-2'>二级回复</Badge> : null}
        <p className='mt-0.5 line-clamp-2 text-text'>{target.comment.text}</p>
      </div>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder='写下回复…'
        className='min-h-[76px] w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[12.5px] leading-5 outline-none focus:border-accent/60'
      />
      {error ? <p className='mt-1 text-[11px] text-danger'>{error}</p> : null}
      <div className='mt-2 flex items-center gap-2'>
        <span className='text-[10.5px] text-faint'>{value.length} / 2000 · {draftSaved ? '草稿已保存' : '自动保存中'}</span>
        <div className='ml-auto flex gap-2'>
          <Button size='sm' variant='ghost' onClick={onCancel}>
            取消
          </Button>
          <Button size='sm' variant='primary' onClick={onSubmit} isLoading={busy} disabled={!value.trim()}>
            生成确认单
          </Button>
        </div>
      </div>
    </div>
  )
}
