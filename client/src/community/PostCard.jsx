import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import api, { apiBase, errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Avatar, Field, Modal } from '../components/ui.jsx';
import FairaBadge from '../components/faira/FairaBadge.jsx';
import { Heart, Send, Star, Alert, Edit, Trash, Inbox, Users } from '../components/Icons.jsx';
import { ROLE_LABEL, timeAgo } from '../utils/format.js';
import { CATEGORY_LABEL, REPORT_LABEL, STATUS, TYPE_LABEL, articleBlocks, canEdit, postPath } from '../utils/community.js';

/** Photo, name, what they do and the FAIRA mark, linking to their profile. */
export function Person({ person, meta }) {
  if (!person) return <span className="muted small">Member no longer available</span>;
  return (
    <div className="cm-person">
      <Avatar src={person.avatar_url} name={person.name} />
      <div className="cm-person-text">
        <div className="cm-person-name">
          <Link to={`/community/members/${person.id}`}>{person.name}</Link>
          <FairaBadge member={person.faira} compact />
        </div>
        <div className="tiny muted">
          {[person.designation || ROLE_LABEL[person.role], person.company].filter(Boolean).join(' · ')}
          {meta && <> · {meta}</>}
        </div>
      </div>
    </div>
  );
}

/** An uploaded video plays here; a YouTube or Vimeo one in their own player. */
export function Video({ video }) {
  if (!video) return null;
  return video.kind === 'embed' ? (
    <iframe className="cm-video" src={video.url} title="Video" loading="lazy" allowFullScreen
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" referrerPolicy="strict-origin-when-cross-origin" />
  ) : (
    <video className="cm-video" src={apiBase + video.url} controls preload="metadata" />
  );
}

/** An article on its own page: headings and paragraphs a search engine can read. */
const ArticleText = ({ text }) => (
  <div className="cm-article">
    {articleBlocks(text).map((b, i) => (b.heading ? <h2 key={i}>{b.text}</h2> : <p key={i} className="cm-content">{b.text}</p>))}
  </div>
);

export function ReportModal({ target, onClose }) {
  const toast = useToast();
  const [category, setCategory] = useState('spam');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      await api.post('/community/reports', { target_type: target.type, target_id: target.id, category, detail: detail.trim() || undefined });
      toast.success('Thank you. The RNI team will look at it.');
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
      setBusy(false);
    }
  }

  return (
    <Modal title={`Report this ${target.type}`} onClose={onClose}
      footer={<button type="button" className="btn btn-danger" disabled={busy} onClick={send}>Send report</button>}>
      <div className="stack">
        <Field label="Reason">
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(REPORT_LABEL).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
        <Field label="Details (optional)">
          <textarea className="textarea" rows={3} maxLength={500} value={detail} onChange={(e) => setDetail(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function Comments({ postId, me, onCount }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => api.get(`/community/posts/${postId}/comments`)
    .then((r) => { setRows(r.data.data); setFailed(false); onCount(r.data.data.filter((c) => !c.removed).length); })
    .catch(() => setFailed(true));
  useEffect(() => { load(); }, [postId]);

  async function run(request) {
    setBusy(true);
    try { await request(); await load(); return true; }
    catch (e) { toast.error(errMsg(e)); return false; }
    finally { setBusy(false); }
  }

  async function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    if (await run(() => api.post(`/community/posts/${postId}/comments`, { text: text.trim(), parent_id: replyTo?.id }))) {
      setText(''); setReplyTo(null);
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    if (await run(() => api.put(`/community/comments/${editing.id}`, { text: editing.text.trim() }))) setEditing(null);
  }

  const remove = (c) => window.confirm('Delete this comment?') && run(() => api.delete(`/community/comments/${c.id}`));

  if (failed) return <p className="small muted">Comments could not be loaded. <button type="button" className="cm-link" onClick={load}>Retry</button></p>;
  if (!rows) return <div className="skel" style={{ height: 44 }} />;

  const one = (c) => (
    <div className="cm-comment" key={c.id}>
      {c.removed ? <p className="small muted">{c.removed_by_admin ? 'Removed by an administrator' : 'Comment deleted'}</p> : (
        <>
          <Person person={c.author} meta={`${timeAgo(c.created_at)}${c.edited ? ' · edited' : ''}`} />
          {editing?.id === c.id ? (
            <form className="cm-inline" onSubmit={saveEdit}>
              <input className="input" aria-label="Edit comment" maxLength={1500} value={editing.text} onChange={(e) => setEditing({ id: c.id, text: e.target.value })} />
              <button className="btn btn-sm btn-primary" disabled={busy || !editing.text.trim()}>Save</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            </form>
          ) : <p className="cm-comment-text">{c.text}</p>}
          <div className="cm-comment-actions">
            {!me.suspended && <button type="button" className="cm-link" onClick={() => setReplyTo({ id: c.id, name: c.author?.name })}>Reply</button>}
            {c.mine && !me.suspended && <button type="button" className="cm-link" onClick={() => setEditing({ id: c.id, text: c.text })}>Edit</button>}
            {c.mine && <button type="button" className="cm-link" onClick={() => remove(c)}>Delete</button>}
            {!c.mine && <button type="button" className="cm-link" onClick={() => setReport({ type: 'comment', id: c.id })}>Report</button>}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="cm-comments">
      {rows.filter((c) => !c.parent_id).map((c) => (
        <div key={c.id}>
          {one(c)}
          <div className="cm-replies">{rows.filter((r) => r.parent_id === c.id).map(one)}</div>
        </div>
      ))}
      {!me.suspended && (
        <form onSubmit={add}>
          {replyTo && <div className="tiny muted">Replying to {replyTo.name} <button type="button" className="cm-link" onClick={() => setReplyTo(null)}>Cancel</button></div>}
          <div className="cm-inline">
            <input className="input" aria-label="Write a comment" placeholder="Write a comment…" maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn btn-sm btn-primary" disabled={busy || !text.trim()}>{replyTo ? 'Reply' : 'Comment'}</button>
          </div>
        </form>
      )}
      {report && <ReportModal target={report} onClose={() => setReport(null)} />}
    </div>
  );
}

/**
 * One post. `onEdit` / `onDeleted` are offered on the author's own posts;
 * `open` shows the comments straight away.
 */
export default function PostCard({ post: initial, me, onEdit, onDeleted, onUnsaved, showStatus, open = false, page = false }) {
  // on its own page the title is the page's main heading
  const Title = page ? 'h1' : 'h2';
  const toast = useToast();
  const [post, setPost] = useState(initial);
  const [comments, setComments] = useState(open);
  const [report, setReport] = useState(false);
  useEffect(() => setPost(initial), [initial]);
  const live = post.status === 'approved';
  const { user } = useAuth();
  // a long article is cut short in lists and read on its own page
  const short = !open && post.type === 'article' && post.content.length > 400;
  const signIn = (to) => `/login?next=${encodeURIComponent(to)}`;
  const patch = (p) => setPost((old) => ({ ...old, ...p }));

  async function like() {
    const liked = !post.liked;
    try {
      const r = await api.put(`/community/posts/${post.id}/like`, { liked });
      patch({ liked, like_count: r.data.data.like_count });
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function save() {
    const saved = !post.saved;
    try {
      await api.put(`/community/posts/${post.id}/save`, { saved });
      patch({ saved });
      toast.success(saved ? 'Saved' : 'Removed from saved posts');
      if (!saved) onUnsaved?.(post);
    } catch (e) { toast.error(errMsg(e)); }
  }

  async function share() {
    const url = `${window.location.origin}${postPath(post)}`;
    try {
      if (navigator.share) { await navigator.share({ url }); return; }
      await navigator.clipboard.writeText(url);
      toast.success('Link copied');
    } catch (e) {
      if (e.name !== 'AbortError') toast.error(`Copy this link: ${url}`);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this post?')) return;
    try {
      await api.delete(`/community/posts/${post.id}`);
      toast.success('Post deleted');
      onDeleted?.(post);
    } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <article className="card cm-post">
      <header className="cm-post-head">
        <Person person={post.author} meta={timeAgo(post.published_at || post.created_at)} />
        <div className="cm-badges">
          {post.type !== 'post' && <span className="badge badge-navy">{TYPE_LABEL[post.type]}</span>}
          <span className="badge badge-brand">{CATEGORY_LABEL[post.category]}</span>
          {showStatus && <span className={`badge ${STATUS[post.status]?.cls}`}>{STATUS[post.status]?.label}</span>}
        </div>
      </header>

      {post.review_note && showStatus && <p className="cm-note"><Alert /> {post.review_note}</p>}
      {post.title && <Title className="cm-post-title">{live && !page ? <Link to={postPath(post)}>{post.title}</Link> : post.title}</Title>}
      {page && post.type === 'article'
        ? <ArticleText text={post.content} />
        : post.content && <p className={`cm-content ${short ? 'cm-clamp' : ''}`}>{post.content}</p>}
      {short && <Link className="cm-link" to={postPath(post)}>Read the full article</Link>}
      <Video video={post.video} />
      {post.link && <a className="cm-url" href={post.link} target="_blank" rel="noopener noreferrer nofollow">{post.link}</a>}
      {post.images.length > 0 && (
        <div className={`cm-images n${Math.min(post.images.length, 3)} ${post.type === 'poster' ? 'cm-poster' : ''}`}>
          {post.images.map((img) => (
            <a key={img.id} href={apiBase + img.url} target="_blank" rel="noopener noreferrer">
              <img src={apiBase + img.url} alt={post.title || 'Attached to the post'} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {post.tags.length > 0 && (
        <div className="cm-tags">{post.tags.map((t) => <Link key={t} to={`/community?tag=${t}`}>#{t}</Link>)}</div>
      )}

      <footer className="cm-actions">
        {live && !me && (
          <>
            {!user && (
              <>
                <Link to={signIn(`/community/post/${post.id}`)}><Heart /> Like ({post.like_count})</Link>
                <Link to={signIn(`/community/post/${post.id}`)}><Inbox /> Comments ({post.comment_count})</Link>
                {post.author && <Link to={signIn(`/community/members/${post.author.id}`)}><Users /> Connect</Link>}
              </>
            )}
            <button type="button" onClick={share}><Send /> Share</button>
          </>
        )}
        {live && me && (
          <>
            <button type="button" className={post.liked ? 'on' : ''} aria-pressed={post.liked} onClick={like}><Heart /> {post.liked ? 'Liked' : 'Like'} ({post.like_count})</button>
            <button type="button" aria-expanded={comments} onClick={() => setComments((v) => !v)}><Inbox /> Comments ({post.comment_count})</button>
            <button type="button" onClick={share}><Send /> Share</button>
            <button type="button" className={post.saved ? 'on' : ''} aria-pressed={post.saved} onClick={save}><Star /> {post.saved ? 'Saved' : 'Save'}</button>
            {!post.mine && <button type="button" onClick={() => setReport(true)}><Alert /> Report</button>}
          </>
        )}
        {me && onEdit && canEdit(post) && !me.suspended && <button type="button" onClick={() => onEdit(post)}><Edit /> Edit</button>}
        {me && onDeleted && post.mine && <button type="button" onClick={remove}><Trash /> Delete</button>}
      </footer>

      {me && live && comments && <Comments postId={post.id} me={me} onCount={(n) => patch({ comment_count: n })} />}
      {report && <ReportModal target={{ type: 'post', id: post.id }} onClose={() => setReport(false)} />}
    </article>
  );
}
