import { useState } from 'react';
import api, { apiBase, errFields, errMsg } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { Field, Modal, Notice } from '../components/ui.jsx';
import { Upload, X } from '../components/Icons.jsx';
import { TYPE_LABEL, categoriesFor, parseTags } from '../utils/community.js';
import { Video } from './PostCard.jsx';

/** Write a new post, or edit `post`. */
export default function Composer({ post, isAdmin, onClose, onSaved }) {
  const toast = useToast();
  const categories = categoriesFor(isAdmin);
  const [form, setForm] = useState({
    type: post?.type || 'post',
    title: post?.title || '',
    video_link: post?.video?.kind === 'embed' ? post.video.url : '',
    category: post?.category || categories[0][0],
    content: post?.content || '',
    tags: post?.tags?.join(', ') || '',
    link: post?.link || '',
  });
  const [images, setImages] = useState(post?.images || []);
  const [video, setVideo] = useState(post?.video?.kind === 'file' ? post.video : null);
  const { type } = form;
  const [busy, setBusy] = useState('');
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // a saved draft stays a draft; anything already sent goes back to review
  const canDraft = !post || post.status === 'draft';

  async function upload(e) {
    const files = Array.from(e.target.files).slice(0, 6 - images.length);
    e.target.value = '';
    if (!files.length) return;
    const data = new FormData();
    files.forEach((f) => data.append('images', f));
    setBusy('upload');
    try {
      const r = await api.post('/community/media', data, { headers: { 'Content-Type': 'multipart/form-data' } });
      setImages((list) => [...list, ...r.data.data].slice(0, 6));
    } catch (err) {
      toast.error(errMsg(err, 'Upload failed. Images must be JPG, PNG, WEBP or GIF, up to 5 MB.'));
    } finally { setBusy(''); }
  }

  async function uploadVideo(e) {
    const [file] = e.target.files;
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { toast.error('The video must be 50 MB or smaller'); return; }
    const data = new FormData();
    data.append('video', file);
    setBusy('video');
    try {
      const r = await api.post('/community/media/video', data, { headers: { 'Content-Type': 'multipart/form-data' } });
      setVideo({ kind: 'file', ...r.data.data });
    } catch (err) {
      toast.error(errMsg(err, 'Upload failed. Videos must be MP4 or WEBM, up to 50 MB.'));
    } finally { setBusy(''); }
  }

  async function save(submit) {
    setErrors({});
    setBusy(submit ? 'submit' : 'draft');
    const body = {
      type, title: form.title.trim() || undefined, category: form.category, content: form.content.trim(), tags: parseTags(form.tags),
      link: form.link.trim(), images: type === 'video' ? [] : images.map((i) => i.id), submit,
      video: type === 'video' ? video?.id : undefined,
      video_link: type === 'video' && !video ? form.video_link.trim() || undefined : undefined,
    };
    try {
      const r = post ? await api.put(`/community/posts/${post.id}`, body) : await api.post('/community/posts', body);
      const { status } = r.data.data;
      toast.success(status === 'approved' ? 'Published' : status === 'draft' ? 'Draft saved' : 'Sent for approval. You can follow it in My Posts.');
      onSaved(r.data.data);
    } catch (err) {
      const fields = errFields(err);
      setErrors(fields);
      toast.error(errMsg(err));
      setBusy('');
    }
  }

  return (
    <Modal
      title={post ? 'Edit post' : 'Create a post'}
      onClose={onClose}
      footer={(
        <>
          {canDraft && <button type="button" className="btn btn-outline" disabled={!!busy} onClick={() => save(false)}>Save draft</button>}
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => save(true)}>
            {busy === 'submit' ? 'Sending…' : isAdmin ? 'Publish' : 'Submit for approval'}
          </button>
        </>
      )}
    >
      <div className="stack">
        {post?.status === 'approved' && !isAdmin && <Notice>Saving takes this post out of the feed until an administrator approves it again.</Notice>}
        {post?.review_note && <Notice type="err">Reviewer: {post.review_note}</Notice>}
        <div className="cm-filters" role="group" aria-label="What are you sharing?">
          {Object.entries(TYPE_LABEL).map(([key, label]) => (
            <button type="button" key={key} className={`chipopt ${type === key ? 'on' : ''}`} aria-pressed={type === key}
              onClick={() => { setForm((f) => ({ ...f, type: key })); setErrors({}); }}>{label}</button>
          ))}
        </div>
        {type !== 'post' && (
          <Field label="Title" required error={errors.title}>
            <input className="input" maxLength={150} value={form.title} onChange={set('title')} />
          </Field>
        )}
        <Field label="Category" required error={errors.category}>
          <select className="select" value={form.category} onChange={set('category')}>
            {categories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </Field>
        {type === 'video' && (
          <>
            {video ? (
              <div>
                <Video video={video} />
                <button type="button" className="cm-link" onClick={() => setVideo(null)}>Remove video</button>
              </div>
            ) : (
              <>
                <label className="btn btn-outline">
                  <Upload /> {busy === 'video' ? 'Uploading…' : 'Upload a video (MP4 or WEBM, up to 50 MB)'}
                  <input type="file" accept="video/mp4,video/webm" hidden onChange={uploadVideo} disabled={!!busy} />
                </label>
                <Field label="Or paste a YouTube or Vimeo link" error={errors.video_link || errors.video}>
                  <input className="input" type="url" placeholder="https://" value={form.video_link} onChange={set('video_link')} />
                </Field>
              </>
            )}
          </>
        )}
        <Field label={{ post: 'Your post', article: 'Article', video: 'Description', poster: 'Caption' }[type]} required={type === 'post' || type === 'article'} error={errors.content}
          hint={type === 'article' ? 'A clear title and opening lines help people find it. Start a line with ## for a subheading.' : undefined}>
          <textarea className="textarea" rows={type === 'article' ? 12 : 4} maxLength={type === 'article' ? 20000 : 5000} value={form.content} onChange={set('content')} />
        </Field>
        <Field label="Tags" error={errors.tags} hint="Up to 8, separated by commas or spaces">
          <input className="input" value={form.tags} onChange={set('tags')} />
        </Field>
        <Field label="Link (optional)" error={errors.link}>
          <input className="input" type="url" placeholder="https://" value={form.link} onChange={set('link')} />
        </Field>

        {errors.images && <Notice type="err">{errors.images}</Notice>}
        <div className="cm-thumbs" hidden={type === 'video'}>
          {images.map((img) => (
            <div className="cm-thumb" key={img.id}>
              <img src={apiBase + img.url} alt="" />
              <button type="button" aria-label="Remove image" onClick={() => setImages((list) => list.filter((i) => i.id !== img.id))}><X /></button>
            </div>
          ))}
          {images.length < 6 && (
            <label className="cm-thumb cm-add">
              <Upload />
              <span className="tiny">{busy === 'upload' ? 'Uploading…' : type === 'poster' ? 'Add poster' : 'Add images'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={upload} disabled={!!busy} />
            </label>
          )}
        </div>
      </div>
    </Modal>
  );
}
