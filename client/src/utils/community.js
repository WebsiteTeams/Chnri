// Labels and small rules shared by the Community pages. No React here, so the
// unit tests can import it.

export const CATEGORY_LABEL = {
  discussion: 'Discussions',
  news: 'Real Estate News',
  opportunity: 'Business Opportunities',
  'property-update': 'Property Updates',
  knowledge: 'Industry Knowledge',
  announcement: 'Announcements',
};

export const TYPE_LABEL = { post: 'Post', article: 'Article', video: 'Video', poster: 'Poster' };

/** The feed's second filter bar: what kind of thing. */
export const TYPE_FILTERS = [['', 'Everything'], ['post', 'Posts'], ['article', 'Articles'], ['video', 'Videos'], ['poster', 'Posters']];

/** The feed's filter bar, "All" first. */
export const FILTERS = [['', 'All'], ...Object.entries(CATEGORY_LABEL)];

/** Announcements are the administrators', and the only thing they post. */
export const categoriesFor = (isAdmin) => Object.entries(CATEGORY_LABEL)
  .filter(([key]) => (key === 'announcement') === isAdmin);

export const STATUS = {
  draft: { label: 'Draft', cls: 'badge-outline' },
  pending_approval: { label: 'Pending Approval', cls: 'badge-amber' },
  changes_requested: { label: 'Changes Requested', cls: 'badge-blue' },
  approved: { label: 'Approved', cls: 'badge-green' },
  rejected: { label: 'Rejected', cls: 'badge-red' },
  archived: { label: 'Archived', cls: 'badge-outline' },
  removed: { label: 'Removed', cls: 'badge-red' },
};

export const canEdit = (post) => post.mine && ['draft', 'pending_approval', 'changes_requested', 'approved'].includes(post.status);

export const REPORT_LABEL = {
  spam: 'Spam',
  misleading: 'Misleading Information',
  inappropriate: 'Inappropriate Content',
  harassment: 'Harassment',
  other: 'Other',
};

export const MEMBER_ROLES = ['buyer', 'owner', 'agent', 'builder', 'service'];

/** "#Chennai, plots  resale" → ['chennai', 'plots', 'resale'] */
export const parseTags = (text) => [...new Set(
  String(text).split(/[\s,]+/).map((t) => t.replace(/^#+/, '').toLowerCase()).filter(Boolean)
)];

/** The readable part of an article's address. The server builds the same one for
 *  the sitemap (server/src/services/community.js). */
export const slugify = (title) => String(title || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').slice(0, 70).replace(/^-+|-+$/g, '') || 'article';

export const articlePath = (post) => `/community/article/${encodeURIComponent(slugify(post.title))}-${post.id}`;

/** Where a post lives: articles have a readable address of their own. */
export const postPath = (post) => (post.type === 'article' ? articlePath(post) : `/community/post/${post.id}`);

/** An article's text as headings and paragraphs: a line starting "## " is a
 *  heading, a blank line ends a paragraph. */
export function articleBlocks(text) {
  const blocks = [];
  let lines = [];
  const flush = () => { if (lines.length) blocks.push({ heading: false, text: lines.join('\n') }); lines = []; };
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^##\s+/.test(line)) { flush(); blocks.push({ heading: true, text: line.replace(/^##\s+/, '').trim() }); }
    else if (!line.trim()) flush();
    else lines.push(line);
  }
  flush();
  return blocks;
}
