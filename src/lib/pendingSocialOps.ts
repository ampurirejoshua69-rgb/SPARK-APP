import { CommentItem } from '../types';

const PENDING_SOCIAL_OPS_STORAGE_KEY = 'spark_pending_social_ops_v1';

export interface PendingLikeOp {
  videoId: string;
  liked: boolean;
  likesCount: number;
  updatedAt: number;
  creatorId?: string;
  category?: string;
  hashtags?: string[];
  soundId?: string;
}

export interface PendingFollowOp {
  targetUserId: string;
  following: boolean;
  updatedAt: number;
}

export interface PendingCommentOp {
  id: string;
  videoId: string;
  userId: string;
  userName: string;
  userHandle: string;
  userAvatar?: string;
  text: string;
  parentId?: string | null;
  replyToUserId?: string | null;
  replyToUsername?: string | null;
  updatedAt: number;
  optimisticComment: CommentItem;
}

export interface PendingSocialOpsState {
  likes: Record<string, PendingLikeOp>;
  follows: Record<string, PendingFollowOp>;
  comments: PendingCommentOp[];
}

function emptyPendingSocialOps(): PendingSocialOpsState {
  return {
    likes: {},
    follows: {},
    comments: [],
  };
}

export function readPendingSocialOps(): PendingSocialOpsState {
  if (typeof window === 'undefined') return emptyPendingSocialOps();
  try {
    const raw = window.localStorage.getItem(PENDING_SOCIAL_OPS_STORAGE_KEY);
    if (!raw) return emptyPendingSocialOps();
    const parsed = JSON.parse(raw) as Partial<PendingSocialOpsState> | null;
    if (!parsed || typeof parsed !== 'object') return emptyPendingSocialOps();
    return {
      likes:
        parsed.likes && typeof parsed.likes === 'object' && !Array.isArray(parsed.likes)
          ? parsed.likes
          : {},
      follows:
        parsed.follows && typeof parsed.follows === 'object' && !Array.isArray(parsed.follows)
          ? parsed.follows
          : {},
      comments: Array.isArray(parsed.comments) ? parsed.comments.filter((c) => Boolean(c?.id && c?.videoId)) : [],
    };
  } catch {
    return emptyPendingSocialOps();
  }
}

export function writePendingSocialOps(next: PendingSocialOpsState): void {
  if (typeof window === 'undefined') return;
  try {
    const hasData =
      Object.keys(next.likes).length > 0 ||
      Object.keys(next.follows).length > 0 ||
      next.comments.length > 0;
    if (!hasData) {
      window.localStorage.removeItem(PENDING_SOCIAL_OPS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(PENDING_SOCIAL_OPS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors on background queue
  }
}

export function upsertPendingLikeOp(op: PendingLikeOp): void {
  const cur = readPendingSocialOps();
  cur.likes[op.videoId] = op;
  writePendingSocialOps(cur);
}

export function clearPendingLikeOp(videoId: string): void {
  const cur = readPendingSocialOps();
  if (videoId in cur.likes) {
    delete cur.likes[videoId];
    writePendingSocialOps(cur);
  }
}

export function upsertPendingFollowOp(op: PendingFollowOp): void {
  const cur = readPendingSocialOps();
  cur.follows[op.targetUserId] = op;
  writePendingSocialOps(cur);
}

export function clearPendingFollowOp(targetUserId: string): void {
  const cur = readPendingSocialOps();
  if (targetUserId in cur.follows) {
    delete cur.follows[targetUserId];
    writePendingSocialOps(cur);
  }
}

export function upsertPendingCommentOp(op: PendingCommentOp): void {
  const cur = readPendingSocialOps();
  const nextComments = cur.comments.filter((c) => c.id !== op.id);
  nextComments.push(op);
  // Keep queue bounded so localStorage stays lean
  cur.comments = nextComments.slice(-50);
  writePendingSocialOps(cur);
}

export function clearPendingCommentOp(commentId: string): void {
  const cur = readPendingSocialOps();
  const filtered = cur.comments.filter((c) => c.id !== commentId);
  if (filtered.length !== cur.comments.length) {
    cur.comments = filtered;
    writePendingSocialOps(cur);
  }
}

export function clearAllPendingSocialOps(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_SOCIAL_OPS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
