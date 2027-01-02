// Adapted from OpenCut lib/commands/timeline/element/split-elements.ts.
// Pantools stores in/out source times and one clip per layer. See OPENCUT-LICENSE.txt.
import { CommandManager } from "./commands";
import { type Track, type Mix, clipId, endOf } from "../tracks";
export function splitElement(element: Track, splitTime: number) {
  const effectiveStart = element.start,
    effectiveEnd = endOf(element);
  if (splitTime - effectiveStart < 0.01 || effectiveEnd - splitTime < 0.01)
    return;
  const relativeTime = splitTime - element.start;
  const cut = element.trim[0] + relativeTime * (element.speed ?? 1);
  return [
    { ...element, fadeOut: 0, audioOut: 0, trim: [element.trim[0], cut] },
    {
      ...element,
      id: clipId(),
      fadeIn: 0,
      audioIn: 0,
      start: splitTime,
      trim: [cut, element.trim[1]],
    },
  ];
}

type Snapshot = { mix: Mix; id: number };
export class EditSession {
  commands = new CommandManager();
  selected?: number;
  time = 0;
  private active?: { after: Snapshot };
  private pointers = new Set<number>();
  down(id: number) {
    this.pointers.add(id);
  }
  up(id: number) {
    this.pointers.delete(id);
    if (!this.pointers.size) this.active = undefined;
  }
  finish() {
    this.pointers.clear();
    this.active = undefined;
  }
  // Keep a single undo entry for all intermediate updates in one gesture.
  commit(before: Snapshot, after: Snapshot, apply: (s: Snapshot) => void) {
    if (this.active) {
      this.active.after = after;
      apply(after);
      return;
    }
    const edit = { after };
    if (this.pointers.size) this.active = edit;
    this.commands.execute({
      command: {
        execute: () => apply(edit.after),
        undo: () => apply(before),
        redo: () => apply(edit.after),
      },
    });
  }
}
