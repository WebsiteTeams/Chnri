// The feed, My Posts, Saved Posts and a single post.
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import api, { apiBase, errMsg } from '../api/client.js';
import { useSeo } from '../service-site/useSeo.js';
import { article } from '../seo/seo.js';
import { Avatar, Empty, LoadError, Notice } from '../components/ui.jsx';
import { Plus, Star, Document } from '../components/Icons.jsx';
import { FILTERS, STATUS, TYPE_FILTERS, articlePath, postPath } from '../utils/community.js';
import Composer from './Composer.jsx';
import PostCard from './PostCard.jsx';
import usePaged from './usePaged.js';

function PostList({ list, me, empty, ...cardProps }) {
  if (list.error && !list.rows) return <LoadError message={list.error} onRetry={list.reload} />;
  if (!list.rows) return <div className="stack" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="skel skel-card" />)}</div>;
  if (!list.rows.length) return empty;
  return (
    <div className="stack">
      {list.rows.map((p) => <PostCard key={p.id} post={p} me={me} {...cardProps} />)}
      {list.error && <Notice type="err">{list.error}</Notice>}
      {list.hasMore && <button type="button" className="btn btn-outline" disabled={list.loading} onClick={list.more}>{list.loading ? 'Loading…' : 'Load more'}</button>}
    </div>
  );
}

function Teasers({ title, rows, empty }) {
  return (
    <section className="card card-p">
      <h2 className="cm-h">{title}</h2>
      {rows.length ? (
        <ul className="cm-teasers">
          {rows.slice(0, 3).map((r) => (
            <li key={r.id}>
              <Link to={postPath(r)}>{r.title}</Link>
              <span className="tiny muted">{r.author} · {r.comments} comments</span>
            </li>
          ))}
        </ul>
      ) : <p className="tiny muted">{empty}</p>}
    </section>
  );
}

export function Feed() {
  const { me, highlights } = useOutletContext();
  const [query, setQuery] = useSearchParams();
  const category = query.get('category') || '';
  const tag = query.get('tag') || '';
  const type = query.get('type') || '';
  // the two filter bars work together
  const choose = (next) => setQuery(Object.fromEntries(Object.entries({ category, type, ...next }).filter(([, v]) => v)));
  const list = usePaged(me ? '/community/posts' : '/community/public/posts', { category: category || undefined, tag: tag || undefined, type: type || undefined });
  const [composing, setComposing] = useState(null); // {} new, { post } edit

  const saved = (r) => { setComposing(null); if (r.status === 'approved') list.reload(); };

  return (
    <>
      {me && !me.suspended && (
        <button type="button" className="card cm-create" onClick={() => setComposing({})}>
          <Avatar src={me.profile.avatar_url} name={me.profile.name} />
          <span>{me.is_admin ? 'Post an announcement…' : 'Share something with the community…'}</span>
          <span className="btn btn-sm btn-primary"><Plus /> Create Post</span>
        </button>
      )}

      {highlights && !category && !tag && !type && (
        <div className="cm-panels">
          <Teasers title="Trending Discussions" rows={highlights.trending} empty="No discussions yet." />
          <Teasers title="Latest Announcements" rows={highlights.announcements} empty="No announcements yet." />
          <Teasers title="Professional Opportunities" rows={highlights.opportunities} empty="No opportunities yet." />
        </div>
      )}

      <div className="cm-filters" role="group" aria-label="Filter posts">
        {FILTERS.map(([key, label]) => (
          <button type="button" key={key} className={`pill ${category === key && !tag ? 'on' : ''}`} onClick={() => choose({ category: key })}>{label}</button>
        ))}
        {tag && <button type="button" className="pill on" onClick={() => setQuery({})}>#{tag} ✕</button>}
      </div>

      <div className="cm-filters" role="group" aria-label="Filter by type">
        {TYPE_FILTERS.map(([key, label]) => (
          <button type="button" key={key} className={`chipopt ${type === key ? 'on' : ''}`} onClick={() => choose({ type: key })}>{label}</button>
        ))}
      </div>

      <PostList
        list={list} me={me} onEdit={(post) => setComposing({ post })} onDeleted={(p) => list.drop(p.id)}
        empty={<Empty icon={Document} title="No posts here yet">Approved posts from members appear here.</Empty>}
      />
      {composing && <Composer post={composing.post} isAdmin={!!me?.is_admin} onClose={() => setComposing(null)} onSaved={saved} />}
    </>
  );
}

export function MyPosts() {
  const { me } = useOutletContext();
  const [status, setStatus] = useState('');
  const list = usePaged('/community/my-posts', { status: status || undefined });
  const [composing, setComposing] = useState(null);

  return (
    <>
      <div className="row-between">
        <h1 className="cm-title">My Posts</h1>
        {!me.suspended && <button type="button" className="btn btn-sm btn-primary" onClick={() => setComposing({})}><Plus /> Create Post</button>}
      </div>
      <div className="cm-filters" role="group" aria-label="Filter by status">
        {[['', { label: 'All' }], ...Object.entries(STATUS)].map(([key, s]) => (
          <button type="button" key={key} className={`pill ${status === key ? 'on' : ''}`} onClick={() => setStatus(key)}>{s.label}</button>
        ))}
      </div>
      <PostList
        list={list} me={me} showStatus onEdit={(post) => setComposing({ post })} onDeleted={(p) => list.drop(p.id)}
        empty={<Empty icon={Document} title="Nothing here yet">Posts you write are listed here with their approval status.</Empty>}
      />
      {composing && <Composer post={composing.post} isAdmin={me.is_admin} onClose={() => setComposing(null)} onSaved={() => { setComposing(null); list.reload(); }} />}
    </>
  );
}

export function Saved() {
  const { me } = useOutletContext();
  const list = usePaged('/community/saved');
  return (
    <>
      <h1 className="cm-title">Saved Posts</h1>
      <PostList list={list} me={me} onUnsaved={(p) => list.drop(p.id)} empty={<Empty icon={Star} title="No saved posts">Use Save on a post to keep it here.</Empty>} />
    </>
  );
}

export function PostPage() {
  const { me } = useOutletContext();
  // /community/post/:id, or /community/article/words-of-the-title-:id
  const params = useParams();
  const id = params.id || params.slug.slice(-24);
  const { pathname } = useLocation();
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const load = () => {
    setError('');
    api.get(me ? `/community/posts/${id}` : `/community/public/posts/${id}`).then((r) => setPost(r.data.data)).catch((e) => { setPost(null); setError(errMsg(e)); });
  };
  useEffect(load, [id]);

  const shown = post?.id === id ? post : null;
  const isArticle = shown?.type === 'article' && shown.status === 'approved';
  const atHome = isArticle && decodeURIComponent(pathname) === decodeURIComponent(articlePath(shown));
  // only a published article is offered to search engines. Its tags go in once it
  // is at its own address: the redirect there resets the site-wide ones.
  useSeo(atHome
    ? article(shown, { path: articlePath(shown), cover: shown.images.length ? `${apiBase}/community/public/posts/${shown.id}/cover` : '' })
    : null, { noindex: !!shown && !isArticle });

  if (error) return <LoadError title="This post is not available" message={error} onRetry={load} />;
  if (!post || post.id !== id) return <div className="skel skel-card" />;
  // one address for each article, whatever link brought the reader
  if (isArticle && !atHome) return <Navigate to={articlePath(post)} replace />;
  return (
    <>
      <Link to="/community" className="small">← Back to the feed</Link>
      <PostCard post={post} me={me} open page showStatus={post.mine} onEdit={() => setEditing(true)} onDeleted={() => setError('You deleted this post.')} />
      {editing && <Composer post={post} isAdmin={!!me?.is_admin} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load(); }} />}
    </>
  );
}
