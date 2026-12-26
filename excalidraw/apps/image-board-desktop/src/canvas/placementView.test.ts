import { expect, it } from "vitest";
import { PlacementViews } from "./placementView";

const view = { width: 920, height: 800, scrollX: 0, scrollY: 0, zoom: { value: 1 } };
const p1 = { id: "a", x: 100, y: 160, width: 720, height: 480 };
const p2 = { ...p1, id: "b", x: 852 };
const p3 = { ...p1, id: "c", x: 1604 };
const after = { ...view, scrollX: -752 };
const last = { ...view, scrollX: -1504 };

it("连续撤销放置，逐次恢复自动定位前的视野", () => {
  const views = new PlacementViews();
  views.remember([p2], view);
  views.remember([p3], after);
  expect(views.restore([p1, p2, p3], last)).toBeUndefined();
  expect(views.restore([p1, p2, { ...p3, isDeleted: true }], last)).toMatchObject({ scrollX: -752 });
  expect(views.restore([p1], after)).toMatchObject({ scrollX: 0 });
});

it("手动平移、只删除一部分时不抢用户的镜头", () => {
  const views = new PlacementViews();
  views.remember([p2, p3], view);
  expect(views.restore([p1, p2], { ...view, scrollX: -1128 })).toBeUndefined();
  expect(views.restore([p1], { ...view, scrollX: -800 })).toBeUndefined();
  expect(views.restore([p1], { ...view, scrollX: -1128 })).toBeUndefined();
});

it("撤销整理回到原视野，重做回到整理结果，普通拖动不误判", () => {
  const views = new PlacementViews();
  const vertical = [p1, { ...p2, x: p1.x, y: 672 }];
  const fit = { ...view, scrollX: 460, scrollY: 144, zoom: { value: 0.5 } };
  views.remember(vertical, after, [p1, p2]);
  views.observe(fit);
  expect(views.restore([p1, { ...p2, y: 161 }], fit)).toBeUndefined();
  expect(views.restore([p1, p2], fit)).toMatchObject({ scrollX: -752 });
  expect(views.restore(vertical, after)).toMatchObject({ zoom: { value: 0.5 } });
  expect(views.restore([p1, p2], fit)).toMatchObject({ scrollX: -752 });
});

it("手动在中心缩放后撤销不调整视野", () => {
  const views = new PlacementViews();
  views.remember([p1], after);
  views.observe(view);
  const zoomed = { ...view, scrollX: 460, scrollY: 400, zoom: { value: 0.5 } };
  views.observe(zoomed);
  expect(views.restore([], zoomed)).toBeUndefined();
});
