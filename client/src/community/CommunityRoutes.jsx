import { Navigate, Outlet, Route, Routes, useLocation, useOutletContext } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import CommunityLayout from './CommunityLayout.jsx';
import { Feed, MyPosts, Saved, PostPage } from './Posts.jsx';
import { Members, MemberProfile, Connections } from './People.jsx';
import { Notifications, Settings } from './Account.jsx';

/** Pages that need a verified account: a visitor is sent to sign in. */
function MembersOnly() {
  const context = useOutletContext();
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (context.me) return <Outlet context={context} />;
  return <Navigate to={user ? '/community' : `/login?next=${encodeURIComponent(pathname)}`} replace />;
}

export default function CommunityRoutes() {
  return (
    <Routes>
      <Route element={<CommunityLayout />}>
        <Route index element={<Feed />} />
        <Route path="post/:id" element={<PostPage />} />
        <Route path="article/:slug" element={<PostPage />} />
        <Route element={<MembersOnly />}>
          <Route path="members" element={<Members />} />
          <Route path="members/:id" element={<MemberProfile />} />
          <Route path="connections" element={<Connections />} />
          <Route path="my-posts" element={<MyPosts />} />
          <Route path="saved" element={<Saved />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/community" replace />} />
      </Route>
    </Routes>
  );
}
