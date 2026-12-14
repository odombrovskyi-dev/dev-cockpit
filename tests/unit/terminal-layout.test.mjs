import assert from "node:assert/strict";
import { test } from "node:test";
import { groupColumns, layoutForDrop, zoneAt } from "../../internal/web/static/js/dc/terminal-layout.js";

const solo = (id) => ({ members: [id], cols: [0] });

test("a solo terminal takes the dragged one on each of the four sides", () => {
  assert.deepEqual(layoutForDrop(solo("t"), "d", "t", "left"), { ids: ["d", "t"], cols: [1, 2] });
  assert.deepEqual(layoutForDrop(solo("t"), "d", "t", "right"), { ids: ["t", "d"], cols: [1, 2] });
  assert.deepEqual(layoutForDrop(solo("t"), "d", "t", "top"), { ids: ["d", "t"], cols: [1, 1] });
  assert.deepEqual(layoutForDrop(solo("t"), "d", "t", "bottom"), { ids: ["t", "d"], cols: [1, 1] });
});

test("the middle and a drop on itself make no layout", () => {
  assert.equal(layoutForDrop(solo("t"), "d", "t", null), null);
  assert.equal(layoutForDrop(solo("t"), "t", "t", "left"), null);
  assert.equal(layoutForDrop(solo("t"), "d", "other", "left"), null);
});

test("two columns: a new column lands next to the pane's own column", () => {
  const split = { members: ["a", "b"], cols: [1, 2] };
  assert.deepEqual(layoutForDrop(split, "d", "b", "left"), { ids: ["a", "d", "b"], cols: [1, 2, 3] });
  assert.deepEqual(layoutForDrop(split, "d", "a", "right"), { ids: ["a", "d", "b"], cols: [1, 2, 3] });
  assert.deepEqual(layoutForDrop(split, "d", "a", "left"), { ids: ["d", "a", "b"], cols: [1, 2, 3] });
  assert.deepEqual(layoutForDrop(split, "d", "b", "right"), { ids: ["a", "b", "d"], cols: [1, 2, 3] });
});

test("two columns: top and bottom stack inside the pane's column", () => {
  const split = { members: ["a", "b"], cols: [1, 2] };
  assert.deepEqual(layoutForDrop(split, "d", "b", "top"), { ids: ["a", "d", "b"], cols: [1, 2, 2] });
  assert.deepEqual(layoutForDrop(split, "d", "a", "bottom"), { ids: ["a", "d", "b"], cols: [1, 1, 2] });
});

test("a stacked column keeps its order and a middle row takes both neighbours", () => {
  const split = { members: ["a", "b", "c"], cols: [1, 2, 2] };
  assert.deepEqual(layoutForDrop(split, "d", "c", "top"), { ids: ["a", "b", "d", "c"], cols: [1, 2, 2, 2] });
  assert.deepEqual(layoutForDrop(split, "d", "b", "bottom"), { ids: ["a", "b", "d", "c"], cols: [1, 2, 2, 2] });
  assert.deepEqual(layoutForDrop(split, "d", "c", "left"), { ids: ["a", "d", "b", "c"], cols: [1, 2, 3, 3] });
});

test("a column in the middle gets the new column before or after all its panes", () => {
  const split = { members: ["a", "b", "c", "e"], cols: [1, 2, 2, 3] };
  assert.deepEqual(layoutForDrop(split, "d", "c", "right"), { ids: ["a", "b", "c", "d", "e"], cols: [1, 2, 2, 3, 4] });
  assert.deepEqual(layoutForDrop(split, "d", "c", "left"), { ids: ["a", "d", "b", "c", "e"], cols: [1, 2, 3, 3, 4] });
});

test("members without a column index each stand in a column of their own", () => {
  const split = { members: ["a", "b"], cols: [0, 0] };
  assert.deepEqual(layoutForDrop(split, "d", "b", "right"), { ids: ["a", "b", "d"], cols: [1, 2, 3] });
});

test("a dragged member that is already in the group leaves its old place first", () => {
  const split = { members: ["a", "b", "c"], cols: [1, 2, 2] };
  assert.deepEqual(layoutForDrop(split, "c", "a", "left"), { ids: ["c", "a", "b"], cols: [1, 2, 3] });
  assert.deepEqual(layoutForDrop(split, "b", "a", "bottom"), { ids: ["a", "b", "c"], cols: [1, 1, 2] });
  assert.deepEqual(layoutForDrop({ members: ["a", "b"], cols: [1, 2] }, "b", "a", "bottom"), { ids: ["a", "b"], cols: [1, 1] });
});

test("the input stays as it was", () => {
  const split = { members: ["a", "b"], cols: [1, 2] };
  layoutForDrop(split, "d", "a", "top");
  assert.deepEqual(split, { members: ["a", "b"], cols: [1, 2] });
});

test("groupColumns follows the server rule", () => {
  assert.deepEqual(groupColumns(["a", "b", "c"], [2, 0, 2]), [["a", "c"], ["b"]]);
});

test("zoneAt names the nearest edge inside a quarter and nothing in the middle", () => {
  const rect = { left: 100, top: 100, width: 400, height: 200 };
  assert.equal(zoneAt(rect, 110, 200), "left");
  assert.equal(zoneAt(rect, 490, 200), "right");
  assert.equal(zoneAt(rect, 300, 110), "top");
  assert.equal(zoneAt(rect, 300, 290), "bottom");
  assert.equal(zoneAt(rect, 300, 200), null);
  assert.equal(zoneAt(rect, 150, 105), "top");
  assert.equal(zoneAt({ left: 0, top: 0, width: 0, height: 0 }, 0, 0), null);
});
