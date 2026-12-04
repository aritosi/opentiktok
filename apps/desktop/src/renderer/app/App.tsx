import { Navigate, Route, Routes } from 'react-router-dom'

import { Shell } from './shell'
import { SetupPage } from '@/pages/setup'
import { OverviewPage } from '@/pages/overview'
import { PublishPage } from '@/pages/publish'
import { ContentsPage } from '@/pages/contents'
import { CommentsPage } from '@/pages/comments'
import { DiscoverPage } from '@/pages/discover'
import { HistoryPage } from '@/pages/history'
import { AvatarPage } from '@/pages/avatar'
import { AgentPage } from '@/pages/agent'
import { JobsPage } from '@/pages/jobs'
import { SettingsPage } from '@/pages/settings'

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path='/' element={<OverviewPage />} />
        <Route path='/setup' element={<SetupPage />} />
        <Route path='/publish' element={<PublishPage />} />
        <Route path='/contents' element={<ContentsPage />} />
        <Route path='/comments' element={<CommentsPage />} />
        <Route path='/discover' element={<DiscoverPage />} />
        <Route path='/history' element={<HistoryPage />} />
        <Route path='/avatar' element={<AvatarPage />} />
        <Route path='/avatar/code' element={<AgentPage />} />
        <Route path='/jobs' element={<JobsPage />} />
        <Route path='/settings' element={<SettingsPage />} />
        <Route path='*' element={<Navigate to='/' replace />} />
      </Route>
    </Routes>
  )
}
