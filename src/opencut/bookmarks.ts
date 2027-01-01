// Adapted from OpenCut lib/timeline/bookmarks.ts (MIT, OPENCUT-LICENSE.txt).
export type Bookmark = { time: number };
export const BOOKMARK_TIME_EPSILON = 0.001;

function bookmarkTimeEqual({
  bookmarkTime,
  frameTime,
}: {
  bookmarkTime: number;
  frameTime: number;
}): boolean {
  return Math.abs(bookmarkTime - frameTime) < BOOKMARK_TIME_EPSILON;
}

export function findBookmarkIndex({
  bookmarks,
  frameTime,
}: {
  bookmarks: Bookmark[];
  frameTime: number;
}): number {
  return bookmarks.findIndex((bookmark) =>
    bookmarkTimeEqual({ bookmarkTime: bookmark.time, frameTime }),
  );
}

export function isBookmarkAtTime({
  bookmarks,
  frameTime,
}: {
  bookmarks: Bookmark[];
  frameTime: number;
}): boolean {
  return bookmarks.some((bookmark) =>
    bookmarkTimeEqual({ bookmarkTime: bookmark.time, frameTime }),
  );
}

export function toggleBookmarkInArray({
  bookmarks,
  frameTime,
}: {
  bookmarks: Bookmark[];
  frameTime: number;
}): Bookmark[] {
  const bookmarkIndex = findBookmarkIndex({ bookmarks, frameTime });

  if (bookmarkIndex !== -1) {
    return bookmarks.filter((_, index) => index !== bookmarkIndex);
  }

  const newBookmarks = [...bookmarks, { time: frameTime }];
  return newBookmarks.slice().sort((a, b) => a.time - b.time);
}
