import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'

import { Shell } from './shell'
import { PageSkeleton, Spinner } from '@/components/ui'

const SetupPage = lazy(() => import('@/pages/setup').then((module) => ({ default: module.SetupPage })))
const OverviewPage = lazy(() => import('@/pages/overview').then((module) => ({ default: module.OverviewPage })))
const PublishPage = lazy(() => import('@/pages/publish').then((module) => ({ default: module.PublishPage })))
const ContentsPage = lazy(() => import('@/pages/contents').then((module) => ({ default: module.ContentsPage })))
const CommentsPage = lazy(() => import('@/pages/comments').then((module) => ({ default: module.CommentsPage })))
const DiscoverPage = lazy(() => import('@/pages/discover').then((module) => ({ default: module.DiscoverPage })))
const HistoryPage = lazy(() => import('@/pages/history').then((module) => ({ default: module.HistoryPage })))
const AvatarPage = lazy(() => import('@/pages/avatar').then((module) => ({ default: module.AvatarPage })))
const HighCodePage = lazy(() => import('@/pages/high-code').then((module) => ({ default: module.HighCodePage })))
const AgentPage = lazy(() => import('@/pages/agent').then((module) => ({ default: module.AgentPage })))
const CreatePage = lazy(() => import('@/pages/create').then((module) => ({ default: module.CreatePage })))
const JobsPage = lazy(() => import('@/pages/jobs').then((module) => ({ default: module.JobsPage })))
const SettingsPage = lazy(() => import('@/pages/settings').then((module) => ({ default: module.SettingsPage })))

export function App() {
  return (
    <Routes>
      <Route
        path='/setup'
        element={
          <Suspense
            fallback={
              <div className='flex h-full items-center justify-center bg-bg'>
                <Spinner />
              </div>
            }
          >
            <SetupPage />
          </Suspense>
        }
      />
      <Route element={<Shell />}>
        <Route path='/' element={<OverviewPage />} />
        <Route path='/publish' element={<PublishPage />} />
        <Route path='/contents' element={<ContentsPage />} />
        <Route path='/comments' element={<CommentsPage />} />
        <Route path='/discover' element={<DiscoverPage />} />
        <Route path='/history' element={<HistoryPage />} />
        <Route path='/avatar' element={<AvatarPage />} />
        <Route path='/avatar/code' element={<HighCodePage />} />
        <Route path='/agent' element={<AgentPage />} />
        <Route path='/create' element={<CreatePage />} />
        <Route path='/jobs' element={<JobsPage />} />
        <Route path='/settings' element={<SettingsPage />} />
        <Route path='*' element={<PageSkeleton />} />
      </Route>
    </Routes>
  )
}
