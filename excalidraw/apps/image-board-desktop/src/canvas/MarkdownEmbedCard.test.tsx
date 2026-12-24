import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { MarkdownEmbedCard } from "./CanvasAdapter";

function editor() {
  const onChange = vi.fn(), finish = vi.fn(), canvasKey = vi.fn();
  const client = new KernelHttpClient("http://localhost", "test");
  const card = (markdown: string) => <div onKeyDown={canvasKey}>
    <MarkdownEmbedCard markdown={markdown} projectId="project" plainText={false} client={client}
      editing onStartEdit={vi.fn()} onChange={onChange} onFinishEdit={finish} />
  </div>;
  const view = render(card("原文"));
  const input = view.getByRole("textbox");
  const receive = (text: string) => view.rerender(card(text));
  const type = (value: string) => {
    fireEvent.change(input, { target: { value } });
    receive(value);
  };
  return { input, type, receive, onChange, finish, canvasKey };
}

describe("canvas document editing", () => {
  it("keeps the previous value when a paste exceeds the UTF-8 byte limit", () => {
    const { input, onChange } = editor();
    fireEvent.change(input, { target: { value: "汉".repeat(6 * 1024 * 1024) } });
    expect(onChange.mock.calls.length).toBe(0);
    expect((input as HTMLTextAreaElement).value.length).toBe(2);
  });

  it("leaves Escape to the IME, then cancels the session on a separate Escape", () => {
    const { input, type, onChange, finish, canvasKey } = editor();
    type("原文修改");
    fireEvent.compositionStart(input);
    type("原文修改pin");
    expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(true);
    expect(finish).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith("原文修改pin");
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
    expect(finish).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).toHaveBeenLastCalledWith("原文");
    expect(finish).toHaveBeenCalledTimes(1);
    expect(canvasKey).not.toHaveBeenCalled();
  });

  it("does not overwrite an incoming revision when cancelling local edits", () => {
    const { input, type, receive, onChange, finish } = editor();
    type("修改");
    receive("外部已更新");
    type("外部已更新，再编辑");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).toHaveBeenLastCalledWith("外部已更新");
    expect(finish).toHaveBeenCalledOnce();
  });

  it("keeps an incoming revision if Escape immediately follows it", () => {
    const { input, type, receive, onChange, finish } = editor();
    type("本地");
    receive("新版");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledOnce();
  });

  it("finishes on blur without reverting the document", () => {
    const { input, type, onChange, finish } = editor();
    type("修改后");
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith("修改后");
    expect(finish).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledWith("修改后");
  });

  it("requests one history commit for the complete edit, including an empty final value", () => {
    const { input, type, finish } = editor();
    type("初稿");
    type("修改稿");
    type("");
    expect(finish).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(finish.mock.calls).toEqual([[""]]);
  });

  it("skips the history commit when an incoming revision supersedes the edit", () => {
    const { input, type, receive, finish } = editor();
    type("初稿");
    receive("外部更新");
    fireEvent.blur(input);
    expect(finish).toHaveBeenCalledWith(undefined);
  });

  it("leaves undo to the textarea and avoids a redundant rollback", () => {
    const { input, type, onChange, finish, canvasKey } = editor();
    type("修改");
    expect(fireEvent.keyDown(input, { key: "z", metaKey: true })).toBe(true);
    expect(canvasKey).not.toHaveBeenCalled();
    type("原文");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(finish).toHaveBeenCalledOnce();
  });
});
