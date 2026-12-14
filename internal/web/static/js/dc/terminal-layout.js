// The layout rules of a split view, without a page: which columns a member
// order and its column indices make, where the pointer sits over a terminal,
// and what a dropped terminal makes of a layout. No imports, so a test can run
// it under node.
export const EDGE = 0.25;

// groupColumns folds items and their column indices into the columns they
// render as: items sharing an index share a column, an item without one stands
// alone, and a column stands where its first member stands in the flat order.
// That is the rule the server renders by (splitLayout), and it is what makes a
// group written by an older client render something defined.
export const groupColumns = (items, indices) => {
  const cols = [];
  const byIndex = new Map();
  items.forEach((item, i) => {
    const index = Number(indices[i]) || 0;
    let column = index > 0 ? byIndex.get(index) : null;
    if (!column) {
      column = [];
      cols.push(column);
      if (index > 0) byIndex.set(index, column);
    }
    column.push(item);
  });
  return cols;
};

// zoneAt names the edge a point is near, or null in the middle, where a drop
// does nothing.
export function zoneAt(rect, x, y) {
  if (!rect.width || !rect.height) return null;
  const fx = (x - rect.left) / rect.width;
  const fy = (y - rect.top) / rect.height;
  const [zone, distance] = [["left", fx], ["right", 1 - fx], ["top", fy], ["bottom", 1 - fy]]
    .sort((a, b) => a[1] - b[1])[0];
  return distance < EDGE ? zone : null;
}

// layoutForDrop puts the dragged terminal beside (left, right) or above and
// below (top, bottom) the target. `members` is the target's group in order, or
// the target alone, `cols` their column indices (0 for a column of its own).
// The dragged terminal may already be a member. The answer is what
// /terminal-tabs/group takes: every member in the order the columns read, left
// to right and top to bottom, and its column.
export function layoutForDrop({ members, cols }, draggedId, targetId, zone) {
  if (draggedId === targetId || !members.includes(targetId)) return null;
  const columns = groupColumns(members, cols)
    .map((column) => column.filter((id) => id !== draggedId))
    .filter((column) => column.length > 0);
  const c = columns.findIndex((column) => column.includes(targetId));
  const r = columns[c].indexOf(targetId);
  if (zone === "left") columns.splice(c, 0, [draggedId]);
  else if (zone === "right") columns.splice(c + 1, 0, [draggedId]);
  else if (zone === "top") columns[c].splice(r, 0, draggedId);
  else if (zone === "bottom") columns[c].splice(r + 1, 0, draggedId);
  else return null;
  return {
    ids: columns.flat(),
    cols: columns.flatMap((column, i) => column.map(() => i + 1)),
  };
}
