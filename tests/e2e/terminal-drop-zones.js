const L = require("./lib");
const { assert, sleep, BASE } = L;

// Drag to split: a coder or shell tab dragged out of the terminal strip, of
// any project, shows four edge zones (left, right, top, bottom) over the open
// terminal, or over each pane of an open split. The zone the pointer is in
// covers its half with a hint naming both terminals ("Open bravo left of
// alpha"), the middle of a terminal is no zone and a drop there does nothing,
// like Escape. A drop posts /terminal-tabs/group with ids and cols, lands on
// the split with the dropped terminal focused, and works across projects. A
// terminal that stands in another split leaves it first (the phone's menu is
// where that happens, the strip hides member rows from 992px up). The strip's
// own sorting and the rest on a tab that makes a split keep working while the
// pointer is over the strip. A phone has no zones: its tab menu lists the other
// terminals under "Split with..." and the chosen one lands right of this one.
// Markup: [data-terminal-drop-target=<id>] holds four .terminal-drop-zone
// [data-zone], the active one .active with its .terminal-drop-hint. Modules
// @dc/tab-drop-zones and @dc/terminal-layout (unit tested by
// tests/unit/terminal-layout.test.mjs), RowDrag's hover and external drop.
// Gotchas: every box is measured, never the hidden attribute; the drag is the
// mouse, which a touch context also has, so the phone's check proves the zones
// stay off by the pointer media query and not by the device.

L.runFeature("TERMINAL DROP ZONES", async ({ engine, page, run, mobilePage }) => {
  const tag = `tdz-${engine}-${Date.now().toString(36)}`;
  const projects = [`zztdza-${tag}`, `zztdzb-${tag}`];
  const names = {};
  const ids = {};
  const urls = {};
  const requests = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/terminal-tabs/")) requests.push(new URL(request.url()).pathname);
  });

  const near = (x, y, d = 3) => Math.abs(x - y) <= d;
  const tabSel = (name) => `terminal-tabs .terminal-tab[data-tab-id="${ids[name]}"]`;
  const post = (p, url, body) => p.evaluate(async ([to, payload]) => {
    const token = document.querySelector('meta[name="csrf-token"]').content;
    const res = await fetch(to, { method: "POST", headers: { "X-CSRF-Token": token, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(payload) });
    return res.json().catch(() => ({}));
  }, [url, body]);
  const rename = (name, project) => page.evaluate(async ([id, value]) => {
    const token = document.querySelector('meta[name="csrf-token"]').content;
    await fetch(`/shells/${id}/rename`, { method: "POST", headers: { "X-CSRF-Token": token, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: new URLSearchParams({ name: value }).toString() });
  }, [ids[name], `${name}-${project}`]);
  const label = (name) => `${name}-${names[name]}`;
  const groupOf = (p, id) => p.evaluate((member) => {
    const row = [...document.querySelectorAll("terminal-tabs .terminal-tab-split")].find((tab) => (tab.dataset.tabMembers || "").split(" ").includes(member));
    return row ? row.dataset.tabId : "";
  }, id);

  const steadyBox = async (p, selector) => {
    for (let i = 0; i < 20; i += 1) {
      const box = await p.locator(selector).first().boundingBox().catch(() => null);
      if (box) return box;
      await sleep(200);
    }
    throw new Error(`no stable box for ${selector}`);
  };
  const stageBox = () => page.evaluate(() => {
    const host = document.querySelector("terminal-attach#terminal");
    const r = host.closest(".attach-stage").getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });
  const paneBox = (name) => page.evaluate((id) => {
    const r = document.querySelector(`.attach-split-pane[data-pane-id="${id}"]`).getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, ids[name]);
  const zones = () => page.evaluate(() => [...document.querySelectorAll("[data-terminal-drop-target]")].map((target) => ({
    id: target.dataset.terminalDropTarget,
    zones: [...target.querySelectorAll(".terminal-drop-zone")].map((zone) => {
      const r = zone.getBoundingClientRect();
      const hint = zone.querySelector(".terminal-drop-hint");
      const hr = hint.getBoundingClientRect();
      return {
        zone: zone.dataset.zone,
        active: zone.classList.contains("active"),
        shown: r.width > 0 && r.height > 0 && getComputedStyle(zone).visibility !== "hidden",
        hint: hr.width > 0 ? hint.textContent : "",
        box: { x: r.x, y: r.y, w: r.width, h: r.height },
      };
    }),
  })));
  const stripOrder = () => page.$$eval("terminal-tabs [data-tabs-strip] .terminal-tab", (rows) => rows.map((row) => row.dataset.tabId));

  // lifts a tab out of the strip and leaves the pointer where the strip is; the
  // short waits let the strip's own refresh after the last write land first, a
  // pull that ends mid drag cancels it
  const lift = async (name) => {
    await page.mouse.up();
    await sleep(500);
    const box = await steadyBox(page, tabSel(name));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 12, { steps: 3 });
  };
  const waitZones = (count) => page.waitForFunction((n) => document.querySelectorAll("[data-terminal-drop-target]").length === n, count, { timeout: 4000 });
  const dragTo = async (point) => {
    await page.mouse.move(point.x, point.y, { steps: 10 });
    await sleep(120);
  };
  const columnsOf = () => page.$$eval(".attach-split-pane", (panes) => panes.map((pane) => ({
    id: pane.dataset.paneId, col: Number(pane.dataset.paneCol), x: pane.getBoundingClientRect().x, y: pane.getBoundingClientRect().y,
    w: pane.getBoundingClientRect().width, h: pane.getBoundingClientRect().height,
  })));
  const landed = async (name) => {
    await page.waitForURL(new RegExp(`/splits/[^/?]+\\?focus=${ids[name]}`), { timeout: 10000 });
    await page.waitForSelector(".attach-split-pane .xterm-screen canvas", { timeout: 20000 });
    await sleep(400);
  };

  try {
    await L.createProject(page, projects[0]);
    await L.createProject(page, projects[1]);

    await run("setup: shells in two projects, named", async () => {
      const place = { alpha: 0, delta: 0, echo: 0, golf: 0, india: 0, bravo: 1, charlie: 1, foxtrot: 1, hotel: 1 };
      for (const [name, at] of Object.entries(place)) {
        names[name] = at ? "b" : "a";
        urls[name] = await L.createShell(page, projects[at]);
        ids[name] = new URL(urls[name]).pathname.split("/").pop();
        await rename(name, names[name]);
      }
      await page.goto(urls.alpha, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(`${tabSel("bravo")}[data-tab-name="${label("bravo")}"]`, { state: "visible", timeout: 10000 });
      await page.waitForSelector("terminal-attach#terminal .xterm-screen canvas", { timeout: 20000 });
      await sleep(600);
    });

    await run("the strip still sorts: a drop between two tabs reorders them and posts the order", async () => {
      await sleep(1000);
      const before = await stripOrder();
      assert(before.length === 9, `strip rows: ${before.length}`);
      const first = before[0];
      const last = before[before.length - 1];
      const src = await steadyBox(page, `terminal-tabs .terminal-tab[data-tab-id="${first}"]`);
      const dst = await steadyBox(page, `terminal-tabs .terminal-tab[data-tab-id="${last}"]`);
      requests.length = 0;
      await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
      await page.mouse.down();
      await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2 + 12, { steps: 3 });
      await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height - 4, { steps: 12 });
      assert(!(await page.$("[data-terminal-drop-target] .terminal-drop-zone.active")), "a zone is active over the strip");
      await page.mouse.up();
      await sleep(900);
      const after = await stripOrder();
      assert(after[after.length - 1] === first, `the dragged row is not last: ${after.map((id) => id.slice(0, 4))}`);
      assert(requests.includes("/terminal-tabs/order"), `no order was posted: ${requests}`);
    });

    await run("a tab resting on another one still makes a split, with the zones idle", async () => {
      await sleep(1500);
      const src = await steadyBox(page, tabSel("golf"));
      const dst = await steadyBox(page, tabSel("hotel"));
      await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
      await page.mouse.down();
      await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2 + 12, { steps: 3 });
      await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2 + 4, { steps: 12 });
      await sleep(600);
      assert(await page.$("terminal-tabs .terminal-tab-group-target"), "the resting row is not marked as the group target");
      assert(!(await page.$("[data-terminal-drop-target] .terminal-drop-zone.active")), "a zone is active over the strip");
      await page.mouse.up();
      await page.waitForFunction(([g, h]) => [...document.querySelectorAll("terminal-tabs .terminal-tab-split")].some((tab) => {
        const members = (tab.dataset.tabMembers || "").split(" ");
        return members.includes(g) && members.includes(h);
      }), [ids.golf, ids.hotel], { timeout: 8000 });
    });

    await run("a tab of another project over the open terminal shows four zones, the one under the pointer names both terminals", async () => {
      await lift("bravo");
      await waitZones(1);
      const stage = await stageBox();
      await dragTo({ x: stage.x + 20, y: stage.y + stage.h / 2 });
      const [target] = await zones();
      assert(target.id === ids.alpha, `the zones stand over ${target.id}, not the open terminal`);
      assert(target.zones.length === 4 && target.zones.every((z) => z.shown), `four zones, all measured: ${JSON.stringify(target.zones.map((z) => [z.zone, z.shown]))}`);
      const active = target.zones.filter((z) => z.active);
      assert(active.length === 1 && active[0].zone === "left", `the active zone is ${active.map((z) => z.zone)}`);
      assert(active[0].hint === `Open ${label("bravo")} left of ${label("alpha")}`, `the hint reads "${active[0].hint}"`);
      assert(near(active[0].box.w, stage.w / 2) && near(active[0].box.h, stage.h) && near(active[0].box.x, stage.x), `the left zone covers its half: ${JSON.stringify(active[0].box)} of ${JSON.stringify(stage)}`);
      assert(target.zones.filter((z) => !z.active).every((z) => z.hint === ""), "an idle zone shows a hint");
      for (const [zone, point, text] of [
        ["right", { x: stage.x + stage.w - 20, y: stage.y + stage.h / 2 }, "right of"],
        ["top", { x: stage.x + stage.w / 2, y: stage.y + 20 }, "above"],
        ["bottom", { x: stage.x + stage.w / 2, y: stage.y + stage.h - 20 }, "below"],
      ]) {
        await dragTo(point);
        const [now] = await zones();
        const hit = now.zones.filter((z) => z.active);
        assert(hit.length === 1 && hit[0].zone === zone, `at ${zone}: active ${hit.map((z) => z.zone)}`);
        assert(hit[0].hint === `Open ${label("bravo")} ${text} ${label("alpha")}`, `${zone} hint "${hit[0].hint}"`);
      }
    });

    await run("the middle is no zone and the strip's rows stay where they are while the pointer is over the page", async () => {
      const stage = await stageBox();
      await dragTo({ x: stage.x + stage.w / 2, y: stage.y + stage.h / 2 });
      const [target] = await zones();
      assert(target.zones.every((z) => !z.active && z.hint === ""), "the middle shows an active zone or a hint");
      const moved = await page.$$eval("terminal-tabs [data-tabs-strip] .terminal-tab", (rows) => rows.filter((row) => row.style.transform && !row.classList.contains("terminal-tab-dragging")).length);
      assert(moved === 0, `${moved} strip rows slid out of the way for a drop that is not theirs`);
      assert(!(await page.$("terminal-tabs .terminal-tab-group-target")), "a row is marked as a group target");
    });

    await run("a drop in the middle does nothing: no request, same order, still on the page", async () => {
      const before = await stripOrder();
      const splits = await page.$$eval("terminal-tabs .terminal-tab-split", (rows) => rows.length);
      requests.length = 0;
      await page.mouse.up();
      await sleep(900);
      assert(requests.length === 0, `the drop posted ${requests.join(", ")}`);
      assert(JSON.stringify(await stripOrder()) === JSON.stringify(before), "the strip order changed");
      assert(new URL(page.url()).pathname === new URL(urls.alpha).pathname, `the page moved to ${page.url()}`);
      assert(!(await page.$("[data-terminal-drop-target]")), "the zones stayed");
      assert((await page.$$eval("terminal-tabs .terminal-tab-split", (rows) => rows.length)) === splits, "a split appeared");
    });

    await run("Escape cancels the drag: the zones go, nothing is posted, the release opens no tab", async () => {
      await lift("bravo");
      await waitZones(1);
      const stage = await stageBox();
      await dragTo({ x: stage.x + stage.w - 20, y: stage.y + stage.h / 2 });
      assert((await zones())[0].zones.some((z) => z.active), "no zone active before Escape");
      const splits = await page.$$eval("terminal-tabs .terminal-tab-split", (rows) => rows.length);
      requests.length = 0;
      await page.keyboard.press("Escape");
      await sleep(200);
      assert(!(await page.$("[data-terminal-drop-target]")), "the zones stayed after Escape");
      await page.mouse.up();
      await sleep(900);
      assert(requests.length === 0, `the cancelled drag posted ${requests.join(", ")}`);
      assert(new URL(page.url()).pathname === new URL(urls.alpha).pathname, `the release followed the tab to ${page.url()}`);
      assert((await page.$$eval("terminal-tabs .terminal-tab-split", (rows) => rows.length)) === splits, "a split appeared");
    });

    await run("dropping on the right zone of the open terminal makes a split of two columns, the dropped one focused", async () => {
      await lift("bravo");
      await waitZones(1);
      const stage = await stageBox();
      await dragTo({ x: stage.x + stage.w - 20, y: stage.y + stage.h / 2 });
      await page.mouse.up();
      await landed("bravo");
      const panes = await columnsOf();
      assert(panes.length === 2, `panes: ${panes.length}`);
      const [alpha, bravo] = ["alpha", "bravo"].map((name) => panes.find((p) => p.id === ids[name]));
      assert(alpha && bravo && alpha.col === 1 && bravo.col === 2, `columns: ${JSON.stringify(panes)}`);
      assert(alpha.x < bravo.x && near(alpha.y, bravo.y) && near(alpha.h, bravo.h), "bravo does not stand right of alpha at full height");
      const active = await page.getAttribute("terminal-attach[active]", "terminal-id");
      assert(active === ids.bravo, `focused pane: ${active}`);
      const members = await page.evaluate((id) => [...document.querySelectorAll("terminal-tabs .terminal-tab-split")]
        .map((tab) => tab.dataset.tabMembers).find((list) => list.split(" ").includes(id)), ids.alpha);
      assert(members === `${ids.alpha} ${ids.bravo}`, `strip group: ${members}`);
    });

    await run("on a split the zones belong to its panes, one set each, and a bottom drop stacks in that pane's column", async () => {
      await lift("charlie");
      await waitZones(2);
      const bravo = await paneBox("bravo");
      await dragTo({ x: bravo.x + bravo.w / 2, y: bravo.y + bravo.h - 20 });
      const all = await zones();
      assert(all.map((t) => t.id).sort().join() === [ids.alpha, ids.bravo].sort().join(), `targets: ${all.map((t) => t.id)}`);
      const mine = all.find((t) => t.id === ids.bravo);
      const hit = mine.zones.filter((z) => z.active);
      assert(hit.length === 1 && hit[0].zone === "bottom" && hit[0].hint === `Open ${label("charlie")} below ${label("bravo")}`, `bravo's zones: ${JSON.stringify(hit)}`);
      assert(all.find((t) => t.id === ids.alpha).zones.every((z) => !z.active), "alpha's zones answer for a pointer over bravo");
      await page.mouse.up();
      await landed("charlie");
      const panes = await columnsOf();
      const [a, b, c] = ["alpha", "bravo", "charlie"].map((name) => panes.find((p) => p.id === ids[name]));
      assert(panes.length === 3 && a.col === 1 && b.col === 2 && c.col === 2, `columns: ${JSON.stringify(panes)}`);
      assert(near(b.x, c.x) && b.y < c.y && near(a.h, b.h + c.h, 6), "charlie does not stack under bravo");
    });

    await run("a left drop on a pane of a middle column opens a column between", async () => {
      await lift("delta");
      await waitZones(3);
      const bravo = await paneBox("bravo");
      await dragTo({ x: bravo.x + 16, y: bravo.y + bravo.h / 2 });
      assert((await zones()).find((t) => t.id === ids.bravo).zones.some((z) => z.active && z.zone === "left"), "bravo's left zone is not active");
      await page.mouse.up();
      await landed("delta");
      const panes = await columnsOf();
      const [a, d, b, c] = ["alpha", "delta", "bravo", "charlie"].map((name) => panes.find((p) => p.id === ids[name]));
      assert(panes.length === 4 && [a, d, b, c].every(Boolean), `panes: ${JSON.stringify(panes)}`);
      assert(a.col === 1 && d.col === 2 && b.col === 3 && c.col === 3 && a.x < d.x && d.x < b.x && near(b.x, c.x), `columns: ${JSON.stringify(panes)}`);
    });

    await run("the top zone of a single terminal stacks the dropped one above it in a column of its own split", async () => {
      await page.goto(urls.echo, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("terminal-attach#terminal .xterm-screen canvas", { timeout: 20000 });
      await sleep(500);
      await lift("foxtrot");
      await waitZones(1);
      const stage = await stageBox();
      await dragTo({ x: stage.x + stage.w / 2, y: stage.y + 20 });
      const hit = (await zones())[0].zones.filter((z) => z.active);
      assert(hit.length === 1 && hit[0].zone === "top" && hit[0].hint === `Open ${label("foxtrot")} above ${label("echo")}`, `the top zone: ${JSON.stringify(hit)}`);
      await page.mouse.up();
      await landed("foxtrot");
      const panes = await columnsOf();
      const [e, f] = ["echo", "foxtrot"].map((name) => panes.find((p) => p.id === ids[name]));
      assert(panes.length === 2 && e.col === 1 && f.col === 1, `columns: ${JSON.stringify(panes)}`);
      assert(near(e.x, f.x) && f.y < e.y, "foxtrot does not stand above echo");
    });

    await run("a split row in the strip is no drag source for zones", async () => {
      const group = await page.getAttribute("terminal-tabs .terminal-tab-split", "data-tab-id");
      const box = await steadyBox(page, `terminal-tabs .terminal-tab-split[data-tab-id="${group}"]`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20, { steps: 3 });
      await sleep(150);
      assert(!(await page.$("[data-terminal-drop-target]")), "a split row lifted zones");
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await sleep(400);
    });

    await run("a phone shows no zones for a mouse drag", async () => {
      const mp = await mobilePage();
      await mp.goto(`${BASE}/shells/${ids.india}`, { waitUntil: "domcontentloaded" });
      await L.dismissUpdate(mp);
      await mp.waitForSelector("terminal-attach .xterm-screen canvas", { timeout: 20000 });
      await mp.tap('.dc-tabbar button[data-ctx-area="terminals"]');
      await mp.waitForSelector(`dc-ctx-sheet:not([hidden]) .terminal-tab[data-tab-id="${ids.india}"]`, { state: "visible", timeout: 8000 });
      await sleep(600);
      const box = await steadyBox(mp, `dc-ctx-sheet .terminal-tab[data-tab-id="${ids.india}"]`);
      await mp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await mp.mouse.down();
      await mp.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 14, { steps: 4 });
      const lifted = await mp.$("dc-ctx-sheet .terminal-tab-dragging");
      assert(lifted, "the drag did not start, the check proves nothing");
      assert(!(await mp.$("[data-terminal-drop-target]")), "a coarse pointer shows drop zones");
      await mp.keyboard.press("Escape");
      await mp.mouse.up();
      await sleep(300);
    });

    await run("phone: Split with... lists the other terminals of every project, a pick leaves the member's split and joins the target's", async () => {
      const mp = await mobilePage();
      const small = await groupOf(page, ids.golf);
      const big = await groupOf(page, ids.bravo);
      assert(small && big && small !== big, `groups: ${small} / ${big}`);
      await mp.goto(`${BASE}/splits/${small}?focus=${ids.hotel}`, { waitUntil: "domcontentloaded" });
      await L.dismissUpdate(mp);
      await mp.waitForSelector(".attach-split-pane .xterm-screen canvas", { timeout: 20000 });
      await mp.tap('.dc-tabbar button[data-ctx-area="terminals"]');
      await mp.waitForSelector(`dc-ctx-sheet .terminal-tab-member[data-tab-id="${ids.hotel}"]`, { state: "visible", timeout: 8000 });
      await sleep(600);
      await mp.tap(`dc-ctx-sheet .terminal-tab-member[data-tab-id="${ids.hotel}"] [data-tab-menu]`);
      await mp.waitForSelector(".dc-context-menu", { state: "visible", timeout: 4000 });
      const items = await mp.$$eval(".dc-context-menu .dropdown-item", (els) => els.map((e) => e.textContent.trim()));
      assert(items.includes("Split with…"), `the member menu reads ${items.join(", ")}`);
      await mp.locator(".dc-context-menu .dropdown-item", { hasText: "Split with…" }).click();
      await mp.waitForFunction(() => {
        const rows = [...document.querySelectorAll(".dc-context-menu .dropdown-item")].map((e) => e.textContent);
        return rows.length > 0 && !rows.some((text) => text.includes("Split with"));
      }, null, { timeout: 4000 });
      const picks = await mp.$$eval(".dc-context-menu .dropdown-item", (els) => els.map((e) => e.textContent.trim()));
      assert(picks.some((p) => p.includes(label("india"))) && picks.some((p) => p.includes(label("bravo"))), `the list reads ${picks.join(" | ")}`);
      assert(!picks.some((p) => p.startsWith(label("hotel"))), "the list offers the terminal itself");
      assert(picks.some((p) => p.includes(projects[0])) && picks.some((p) => p.includes(projects[1])), `the list does not name both projects: ${picks.join(" | ")}`);
      await mp.locator(".dc-context-menu .dropdown-item", { hasText: label("bravo") }).first().click();
      await mp.waitForURL(new RegExp(`/splits/${big}\\?focus=${ids.hotel}`), { timeout: 10000 });
      await mp.waitForSelector(".attach-split-pane .xterm-screen canvas", { timeout: 20000 });
      const panes = await mp.$$eval(".attach-split-pane", (nodes) => nodes.map((n) => ({ id: n.dataset.paneId, col: Number(n.dataset.paneCol) })));
      const [b, h] = [ids.bravo, ids.hotel].map((id) => panes.find((p) => p.id === id));
      assert(b && h && h.col === b.col + 1, `hotel does not stand in the column right of bravo: ${JSON.stringify(panes)}`);
      assert(!panes.some((p) => p.id === ids.golf), "golf is still in the split");
      assert(await groupOf(mp, ids.golf) === "", "golf still has a split");
      assert(await mp.$(`dc-ctx-sheet .terminal-tab[data-tab-id="${ids.golf}"]:not(.terminal-tab-split), terminal-tabs .terminal-tab[data-tab-id="${ids.golf}"]`), "golf has no tab of its own");
    });

    await run("the desktop's tab menu offers no Split with...", async () => {
      await page.goto(urls.alpha, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(tabSel("charlie"), { state: "visible", timeout: 10000 }).catch(() => {});
      const sel = await page.$(`terminal-tabs .terminal-tab:not(.terminal-tab-split)`);
      assert(sel, "no solo tab to open a menu on");
      await sel.click({ button: "right" });
      await page.waitForSelector(".dc-context-menu", { state: "visible", timeout: 4000 });
      const items = await page.$$eval(".dc-context-menu .dropdown-item", (els) => els.map((e) => e.textContent.trim()));
      assert(!items.includes("Split with…"), `the desktop menu reads ${items.join(", ")}`);
      await page.keyboard.press("Escape");
    });
  } finally {
    for (const name of Object.keys(ids)) {
      await page.evaluate(async (id) => {
        const token = document.querySelector('meta[name="csrf-token"]')?.content || "";
        await fetch(`/shells/${id}/delete`, { method: "POST", headers: { "X-CSRF-Token": token, Accept: "application/json" } });
      }, ids[name]).catch(() => {});
    }
    await sleep(800);
    for (const project of projects) await L.deleteProject(page, project).catch(() => {});
  }
});
